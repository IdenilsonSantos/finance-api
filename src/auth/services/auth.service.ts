import {
  Injectable,
  Inject,
  UnauthorizedException,
  ConflictException,
  ForbiddenException,
  BadRequestException,
  NotFoundException,
  Logger,
} from '@nestjs/common';
import { JwtService } from '@nestjs/jwt';
import { NodePgDatabase } from 'drizzle-orm/node-postgres';
import * as bcrypt from 'bcrypt';
import { randomBytes, createHash, randomUUID } from 'crypto';
import { eq, and, ne, or, isNull, gt, desc } from 'drizzle-orm';
import { RegisterDto, LoginDto } from '../dto/auth.dto';
import { IUserRepository } from '../../core/repositories/user.repository.interface';
import { IWorkspaceRepository } from '../../core/repositories/workspace.repository.interface';
import { IWorkspaceMemberRepository } from '../../core/repositories/workspace-member.repository.interface';
import { IAuthTokenRepository } from '../../core/repositories/auth-token.repository.interface';
import { IWorkspaceInviteRepository } from '../../core/repositories/workspace-invite.repository.interface';
import { NotificationsService } from '../../notifications/services/notifications.service';
import { UserEntity } from '../../core/entities/user.entity';
import { DRIZZLE } from '../../db/database.module';
import * as schema from '../../db/schema';
import { checkRefreshToken } from '../utils/refresh-token-check';
import type { ClientInfo } from '../utils/client-info';

const FRONTEND_URL = process.env.FRONTEND_URL ?? 'http://localhost:3000';

export interface AuthResponse {
  access_token: string;
  user: {
    id: string;
    name: string | null;
    email: string;
    emailVerified: boolean;
  };
}

/** Login, cadastro e refresh: o controller decide se o refresh vai em cookie ou no corpo. */
export interface AuthResult extends AuthResponse {
  refresh_token: string;
  session_id: string;
}

export interface SessionInfo {
  id: string;
  platform: string;
  deviceName: string | null;
  createdAt: Date;
  lastUsedAt: Date | null;
  expiresAt: Date;
  current: boolean;
}

const REFRESH_TOKEN_COOKIE = 'refresh_token';
const REFRESH_TOKEN_TTL_DAYS = 7;
/** No app a validade renova a cada uso; 30 dias parado exige login de novo. */
const MOBILE_REFRESH_TOKEN_TTL_DAYS = 30;

const hashToken = (token: string) => createHash('sha256').update(token).digest('hex');

@Injectable()
export class AuthService {
  private readonly logger = new Logger(AuthService.name);

  constructor(
    @Inject(IUserRepository) private readonly userRepository: IUserRepository,
    @Inject(IWorkspaceRepository)
    private readonly workspaceRepository: IWorkspaceRepository,
    @Inject(IWorkspaceMemberRepository)
    private readonly workspaceMemberRepository: IWorkspaceMemberRepository,
    @Inject(IAuthTokenRepository)
    private readonly authTokenRepository: IAuthTokenRepository,
    private readonly notificationsService: NotificationsService,
    @Inject(DRIZZLE) private readonly db: NodePgDatabase<typeof schema>,
    private readonly jwtService: JwtService,
    @Inject(IWorkspaceInviteRepository)
    private readonly inviteRepository: IWorkspaceInviteRepository,
  ) {}

  async register(registerDto: RegisterDto, client: ClientInfo): Promise<AuthResult> {
    const { email, password, name } = registerDto;

    // Self-host aberto na internet: SIGNUP_ENABLED=false deixa entrar só quem foi convidado.
    if (
      process.env.SIGNUP_ENABLED === 'false' &&
      !(await this.inviteRepository.hasPendingForEmail(email))
    ) {
      throw new ForbiddenException('O cadastro está fechado nesta instalação. Peça um convite.');
    }

    const existingUser = await this.userRepository.findByEmail(email);
    if (existingUser) {
      throw new ConflictException('Usuário com este e-mail já existe');
    }

    const hashedPassword = await bcrypt.hash(password, 10);

    const newUser = await this.db.transaction(async (trx) => {
      const user = await this.userRepository.create(
        { email, name, password: hashedPassword },
        trx,
      );

      const slug = `${(name ?? email.split('@')[0]).toLowerCase().replace(/\s+/g, '-')}-${Date.now()}`;
      const workspace = await this.workspaceRepository.create(
        { name: 'Meu Workspace', slug, ownerId: user.id },
        trx,
      );

      await this.workspaceMemberRepository.create(
        { workspaceId: workspace.id, userId: user.id, role: 'owner' },
        trx,
      );

      return user;
    });

    this.sendVerificationEmail(newUser.id, newUser.email).catch(() => {});

    return this.issueSession(newUser, client);
  }

  async login(loginDto: LoginDto, client: ClientInfo): Promise<AuthResult> {
    const { email, password } = loginDto;

    const user = await this.userRepository.findByEmail(email);
    if (!user) {
      throw new UnauthorizedException('Credenciais inválidas');
    }

    const isPasswordValid = await bcrypt.compare(password, user.password);
    if (!isPasswordValid) {
      throw new UnauthorizedException('Credenciais inválidas');
    }

    return this.issueSession(user, client);
  }

  /**
   * Cria o refresh token de uma sessão e assina o access token com o id dela
   * (`sid`). Sem `session`, abre uma sessão nova (login/cadastro); com ela,
   * continua a mesma sessão (rotação no refresh).
   */
  private async issueSession(
    user: UserEntity,
    client: ClientInfo,
    session?: { id: string; createdAt: Date },
  ): Promise<AuthResult> {
    const sessionId = session?.id ?? randomUUID();
    const now = new Date();
    const ttlDays = client.isMobile ? MOBILE_REFRESH_TOKEN_TTL_DAYS : REFRESH_TOKEN_TTL_DAYS;
    const expiresAt = new Date(now.getTime() + ttlDays * 24 * 60 * 60 * 1000);
    const token = randomBytes(32).toString('hex');

    await this.db.insert(schema.refreshToken).values({
      userId: user.id,
      tokenHash: hashToken(token),
      expiresAt,
      sessionId,
      sessionCreatedAt: session?.createdAt ?? now,
      platform: client.platform,
      deviceName: client.deviceName,
      lastUsedAt: now,
    });

    return {
      ...this.generateAccessToken(user, sessionId),
      refresh_token: token,
      session_id: sessionId,
    };
  }

  async refresh(token: string, client: ClientInfo): Promise<AuthResult> {
    const [record] = await this.db
      .select()
      .from(schema.refreshToken)
      .where(eq(schema.refreshToken.tokenHash, hashToken(token)))
      .limit(1);

    const check = checkRefreshToken(record, new Date());
    if (check === 'reused') {
      // Token já rotacionado voltou: alguém tem uma cópia. Encerra tudo.
      this.logger.warn(`Reuso de refresh token detectado; sessões do usuário ${record.userId} encerradas`);
      await this.revokeAllRefreshTokens(record.userId);
    }
    if (check !== 'valid') {
      throw new UnauthorizedException('Refresh token inválido ou expirado');
    }

    // Rotação: revoga o atual só se ainda estiver ativo. Se outra requisição
    // rotacionou no meio do caminho, esta perde a corrida.
    const rotated = await this.db
      .update(schema.refreshToken)
      .set({ revoked: true, revokedAt: new Date() })
      .where(and(eq(schema.refreshToken.id, record.id), eq(schema.refreshToken.revoked, false)))
      .returning({ id: schema.refreshToken.id });
    if (rotated.length === 0) {
      throw new UnauthorizedException('Refresh token inválido ou expirado');
    }

    const user = await this.userRepository.findById(record.userId);
    if (!user) {
      throw new UnauthorizedException('Usuário não encontrado');
    }

    // A plataforma é a da sessão original: um token emitido para a web não
    // vira token de app (nem o contrário) só trocando o header.
    const sessionClient: ClientInfo = {
      platform: (record.platform as ClientInfo['platform'] | null) ?? client.platform,
      isMobile: record.platform ? record.platform !== 'web' : client.isMobile,
      deviceName: client.deviceName ?? record.deviceName,
    };
    return this.issueSession(user, sessionClient, {
      // Tokens anteriores às sessões viram uma sessão nova a partir daqui.
      id: record.sessionId ?? randomUUID(),
      createdAt: record.sessionCreatedAt ?? record.createdAt,
    });
  }

  /** Sessões ativas do usuário, uma por dispositivo, a mais recente primeiro. */
  async listSessions(userId: string, currentSessionId?: string): Promise<SessionInfo[]> {
    const rows = await this.db
      .select()
      .from(schema.refreshToken)
      .where(
        and(
          eq(schema.refreshToken.userId, userId),
          eq(schema.refreshToken.revoked, false),
          gt(schema.refreshToken.expiresAt, new Date()),
        ),
      )
      .orderBy(desc(schema.refreshToken.createdAt));

    return rows.map((r) => {
      const id = r.sessionId ?? r.id;
      return {
        id,
        platform: r.platform ?? 'web',
        deviceName: r.deviceName,
        createdAt: r.sessionCreatedAt ?? r.createdAt,
        lastUsedAt: r.lastUsedAt,
        expiresAt: r.expiresAt,
        current: !!currentSessionId && id === currentSessionId,
      };
    });
  }

  /** Encerra uma sessão do próprio usuário. Retorna false se ela não existe. */
  async revokeSession(userId: string, sessionId: string): Promise<boolean> {
    const rows = await this.db
      .update(schema.refreshToken)
      .set({ revoked: true, revokedAt: new Date() })
      .where(
        and(
          eq(schema.refreshToken.userId, userId),
          eq(schema.refreshToken.revoked, false),
          // Tokens sem sessão aparecem na lista com o próprio id.
          or(eq(schema.refreshToken.sessionId, sessionId), eq(schema.refreshToken.id, sessionId)),
        ),
      )
      .returning({ id: schema.refreshToken.id });
    return rows.length > 0;
  }

  async revokeRefreshToken(token: string): Promise<void> {
    const tokenHash = hashToken(token);

    await this.db
      .update(schema.refreshToken)
      .set({ revoked: true, revokedAt: new Date() })
      .where(
        and(eq(schema.refreshToken.tokenHash, tokenHash), eq(schema.refreshToken.revoked, false)),
      );
  }

  /**
   * Encerra todas as sessões do usuário (ex.: após trocar a senha). Se
   * `keepSessionId` for informado, essa sessão continua ativa.
   */
  async revokeAllRefreshTokens(userId: string, keepSessionId?: string): Promise<void> {
    const conditions = [
      eq(schema.refreshToken.userId, userId),
      eq(schema.refreshToken.revoked, false),
    ];
    if (keepSessionId) {
      // `ne` com NULL não casa: tokens sem sessão precisam entrar explicitamente.
      conditions.push(
        or(isNull(schema.refreshToken.sessionId), ne(schema.refreshToken.sessionId, keepSessionId))!,
      );
    }
    await this.db
      .update(schema.refreshToken)
      .set({ revoked: true, revokedAt: new Date() })
      .where(and(...conditions));
  }

  getCookieOptions() {
    const isProduction = process.env.NODE_ENV === 'production';
    return {
      httpOnly: true,
      secure: isProduction,
      sameSite: (isProduction ? 'none' : 'lax') as 'none' | 'lax',
      maxAge: REFRESH_TOKEN_TTL_DAYS * 24 * 60 * 60 * 1000,
      path: '/',
    };
  }

  getClearCookieOptions() {
    const isProduction = process.env.NODE_ENV === 'production';
    return {
      httpOnly: true,
      secure: isProduction,
      sameSite: (isProduction ? 'none' : 'lax') as 'none' | 'lax',
      path: '/',
    };
  }

  get refreshTokenCookieName() {
    return REFRESH_TOKEN_COOKIE;
  }

  async forgotPassword(email: string): Promise<void> {
    const user = await this.userRepository.findByEmail(email);
    if (!user) return; // silencioso — não revelar existência

    await this.authTokenRepository.deleteByUserAndType(user.id, 'password_reset');

    const token = randomBytes(32).toString('hex');
    const tokenHash = createHash('sha256').update(token).digest('hex');
    const expiresAt = new Date(Date.now() + 60 * 60 * 1000); // 1h

    await this.authTokenRepository.create({ userId: user.id, tokenHash, type: 'password_reset', expiresAt });

    const resetUrl = `${FRONTEND_URL}/auth/reset-password?token=${token}`;
    this.notificationsService.sendPasswordReset({ to: email, resetUrl }).catch((err: unknown) => {
      console.error('[AuthService] Failed to send password reset email:', err);
    });
  }

  async resetPassword(token: string, newPassword: string): Promise<void> {
    const tokenHash = createHash('sha256').update(token).digest('hex');
    const record = await this.authTokenRepository.findByHash(tokenHash, 'password_reset');

    if (!record) throw new NotFoundException('Token inválido');
    if (record.expiresAt < new Date()) throw new BadRequestException('Token expirado');
    if (record.usedAt) throw new BadRequestException('Token já foi utilizado');

    const hashedPassword = await bcrypt.hash(newPassword, 10);

    await this.db.transaction(async (trx) => {
      await trx.update(schema.user).set({ password: hashedPassword }).where(eq(schema.user.id, record.userId));
      await trx
        .update(schema.refreshToken)
        .set({ revoked: true, revokedAt: new Date() })
        .where(and(eq(schema.refreshToken.userId, record.userId), eq(schema.refreshToken.revoked, false)));
    });

    await this.authTokenRepository.markUsed(record.id);
  }

  async sendVerificationEmail(userId: string, email: string): Promise<void> {
    await this.authTokenRepository.deleteByUserAndType(userId, 'email_verification');

    const token = randomBytes(32).toString('hex');
    const tokenHash = createHash('sha256').update(token).digest('hex');
    const expiresAt = new Date(Date.now() + 24 * 60 * 60 * 1000); // 24h

    await this.authTokenRepository.create({ userId, tokenHash, type: 'email_verification', expiresAt });

    const verifyUrl = `${FRONTEND_URL}/auth/verify-email?token=${token}`;
    await this.notificationsService.sendEmailVerification({ to: email, verifyUrl });
  }

  async verifyEmail(token: string): Promise<void> {
    const tokenHash = createHash('sha256').update(token).digest('hex');
    const record = await this.authTokenRepository.findByHash(tokenHash, 'email_verification');

    if (!record) throw new NotFoundException('Token inválido');
    if (record.expiresAt < new Date()) throw new BadRequestException('Token expirado');
    if (record.usedAt) throw new BadRequestException('Token já foi utilizado');

    await this.db.update(schema.user).set({ emailVerified: new Date() }).where(eq(schema.user.id, record.userId));
    await this.authTokenRepository.markUsed(record.id);
  }

  private generateAccessToken(user: UserEntity, sessionId: string): AuthResponse {
    const payload = { sub: user.id, email: user.email, sid: sessionId };
    return {
      access_token: this.jwtService.sign(payload),
      user: {
        id: user.id,
        name: user.name ?? null,
        email: user.email,
        emailVerified: !!user.emailVerified,
      },
    };
  }
}
