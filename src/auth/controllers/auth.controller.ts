import {
  Controller,
  Post,
  Body,
  HttpCode,
  HttpStatus,
  Get,
  Delete,
  Param,
  ParseUUIDPipe,
  NotFoundException,
  UseGuards,
  Res,
  Req,
  UnauthorizedException,
} from '@nestjs/common';
import type { Request, Response } from 'express';
import {
  ApiTags,
  ApiOperation,
  ApiResponse,
  ApiBearerAuth,
  ApiCookieAuth,
  ApiHeader,
  ApiParam,
} from '@nestjs/swagger';
import {
  AuthService,
  AuthResult,
  AuthResponse,
} from '../services/auth.service';
import {
  RegisterDto,
  LoginDto,
  ForgotPasswordDto,
  ResetPasswordDto,
  VerifyEmailDto,
  RefreshTokenDto,
} from '../dto/auth.dto';
import { JwtAuthGuard } from '../guards/jwt-auth.guard';
import { GetUser } from '../decorators/get-user.decorator';
import { RateLimit, RateLimitGuard } from '../../core/guards/rate-limit.guard';
import { parseClientInfo } from '../utils/client-info';

const PLATFORM_HEADER = {
  name: 'x-client-platform',
  required: false,
  description:
    'ios | android: app nativo. O refresh token vai e volta no corpo (campo refresh_token) ' +
    'em vez de cookie. Ausente: web (cookie httpOnly).',
};
const DEVICE_HEADER = {
  name: 'x-device-name',
  required: false,
  description:
    'Nome do aparelho, mostrado na lista de sessões (ex.: "iPhone de Maria").',
};

/**
 * Web: refresh token só em cookie httpOnly, nunca no corpo (um script injetado
 * não consegue lê-lo). App nativo (x-client-platform: ios|android): refresh
 * token só no corpo, e o cookie é ignorado — assim um script na web não
 * consegue trocar o cookie por um token legível mandando o header de app.
 */
@ApiTags('Auth')
@Controller('auth')
export class AuthController {
  constructor(private readonly authService: AuthService) {}

  @Post('register')
  @UseGuards(RateLimitGuard)
  @RateLimit({ limit: 5, windowMs: 60 * 60_000 })
  @ApiHeader(PLATFORM_HEADER)
  @ApiHeader(DEVICE_HEADER)
  @ApiOperation({ summary: 'Register a new user' })
  @ApiResponse({ status: 201, description: 'User registered successfully' })
  @ApiResponse({ status: 409, description: 'Email already in use' })
  async register(
    @Body() registerDto: RegisterDto,
    @Req() req: Request,
    @Res({ passthrough: true }) res: Response,
  ) {
    const client = parseClientInfo(req.headers);
    return this.respond(
      res,
      client.isMobile,
      await this.authService.register(registerDto, client),
    );
  }

  @Post('login')
  @UseGuards(RateLimitGuard)
  @RateLimit({ limit: 10, windowMs: 15 * 60_000, perEmail: true })
  @HttpCode(HttpStatus.OK)
  @ApiHeader(PLATFORM_HEADER)
  @ApiHeader(DEVICE_HEADER)
  @ApiOperation({ summary: 'Login with email and password' })
  @ApiResponse({
    status: 200,
    description: 'Login successful, returns access token',
  })
  @ApiResponse({ status: 401, description: 'Invalid credentials' })
  async login(
    @Body() loginDto: LoginDto,
    @Req() req: Request,
    @Res({ passthrough: true }) res: Response,
  ) {
    const client = parseClientInfo(req.headers);
    return this.respond(
      res,
      client.isMobile,
      await this.authService.login(loginDto, client),
    );
  }

  @Post('refresh')
  @UseGuards(RateLimitGuard)
  // Por IP: alto o bastante para muitos celulares atrás do mesmo IP da operadora.
  @RateLimit({ limit: 300, windowMs: 15 * 60_000 })
  @HttpCode(HttpStatus.OK)
  @ApiHeader(PLATFORM_HEADER)
  @ApiOperation({
    summary: 'Rotate the refresh token and get a new access token',
  })
  @ApiCookieAuth('refresh_token')
  @ApiResponse({ status: 200, description: 'New access token returned' })
  @ApiResponse({ status: 401, description: 'Refresh token missing or invalid' })
  async refresh(
    @Body() dto: RefreshTokenDto,
    @Req() req: Request,
    @Res({ passthrough: true }) res: Response,
  ) {
    const client = parseClientInfo(req.headers);
    const token = this.presentedRefreshToken(req, dto, client.isMobile);
    if (!token) {
      throw new UnauthorizedException('Refresh token não encontrado');
    }
    return this.respond(
      res,
      client.isMobile,
      await this.authService.refresh(token, client),
    );
  }

  @Post('logout')
  @HttpCode(HttpStatus.NO_CONTENT)
  @ApiHeader(PLATFORM_HEADER)
  @ApiOperation({ summary: 'Logout and revoke refresh token' })
  @ApiCookieAuth('refresh_token')
  @ApiResponse({ status: 204, description: 'Logged out successfully' })
  async logout(
    @Body() dto: RefreshTokenDto,
    @Req() req: Request,
    @Res({ passthrough: true }) res: Response,
  ) {
    const { isMobile } = parseClientInfo(req.headers);
    const token = this.presentedRefreshToken(req, dto, isMobile);
    if (token) {
      await this.authService.revokeRefreshToken(token);
    }
    if (!isMobile) {
      res.clearCookie(
        this.authService.refreshTokenCookieName,
        this.authService.getClearCookieOptions(),
      );
    }
  }

  // ── Sessões (dispositivos) ───────────────────────────────────────────────

  @UseGuards(JwtAuthGuard)
  @Get('sessions')
  @ApiBearerAuth('access-token')
  @ApiOperation({
    summary: 'List active sessions (devices) of the current user',
  })
  @ApiResponse({
    status: 200,
    description: 'Sessions returned; `current` marks this device',
  })
  listSessions(
    @GetUser('userId') userId: string,
    @GetUser('sessionId') sessionId: string | undefined,
  ) {
    return this.authService.listSessions(userId, sessionId);
  }

  @UseGuards(JwtAuthGuard)
  @Post('sessions/revoke-others')
  @HttpCode(HttpStatus.NO_CONTENT)
  @ApiBearerAuth('access-token')
  @ApiOperation({ summary: 'End every session except the current one' })
  @ApiResponse({ status: 204, description: 'Other sessions ended' })
  async revokeOtherSessions(
    @GetUser('userId') userId: string,
    @GetUser('sessionId') sessionId: string | undefined,
  ) {
    if (!sessionId) {
      // Token anterior às sessões: sem saber qual é a atual, não dá para preservá-la.
      throw new UnauthorizedException('Entre novamente para gerenciar sessões');
    }
    await this.authService.revokeAllRefreshTokens(userId, sessionId);
  }

  @UseGuards(JwtAuthGuard)
  @Delete('sessions/:id')
  @HttpCode(HttpStatus.NO_CONTENT)
  @ApiBearerAuth('access-token')
  @ApiParam({ name: 'id', type: 'string', format: 'uuid' })
  @ApiOperation({ summary: 'End one session (e.g. a lost phone)' })
  @ApiResponse({ status: 204, description: 'Session ended' })
  @ApiResponse({ status: 404, description: 'Session not found' })
  async revokeSession(
    @GetUser('userId') userId: string,
    @Param('id', ParseUUIDPipe) id: string,
  ) {
    const revoked = await this.authService.revokeSession(userId, id);
    if (!revoked) throw new NotFoundException('Sessão não encontrada');
  }

  // ── Helpers ──────────────────────────────────────────────────────────────

  /** Mobile lê só o corpo; web lê só o cookie. Nunca os dois. */
  private presentedRefreshToken(
    req: Request,
    dto: RefreshTokenDto,
    isMobile: boolean,
  ): string | undefined {
    if (isMobile) return dto?.refresh_token;
    return (req.cookies as Record<string, string> | undefined)?.[
      this.authService.refreshTokenCookieName
    ];
  }

  /** Mobile recebe o refresh token no corpo; web, em cookie httpOnly. */
  private respond(
    res: Response,
    isMobile: boolean,
    result: AuthResult,
  ):
    | AuthResponse
    | (AuthResponse & { refresh_token: string; session_id: string }) {
    if (isMobile) return result;
    res.cookie(
      this.authService.refreshTokenCookieName,
      result.refresh_token,
      this.authService.getCookieOptions(),
    );
    // eslint-disable-next-line @typescript-eslint/no-unused-vars
    const { refresh_token, session_id, ...body } = result;
    return body;
  }

  @UseGuards(JwtAuthGuard)
  @Get('me')
  @ApiBearerAuth('access-token')
  @ApiOperation({ summary: 'Get current authenticated user info' })
  @ApiResponse({ status: 200, description: 'User info returned' })
  @ApiResponse({ status: 401, description: 'Unauthorized' })
  getMe(@GetUser() user: { userId: string; email: string }) {
    return user;
  }

  @Post('forgot-password')
  @UseGuards(RateLimitGuard)
  @RateLimit({ limit: 5, windowMs: 15 * 60_000, perEmail: true })
  @HttpCode(HttpStatus.NO_CONTENT)
  @ApiOperation({ summary: 'Request a password reset email' })
  @ApiResponse({
    status: 204,
    description: 'If the email exists, a reset link was sent',
  })
  forgotPassword(@Body() dto: ForgotPasswordDto) {
    return this.authService.forgotPassword(dto.email);
  }

  @Post('reset-password')
  @UseGuards(RateLimitGuard)
  @RateLimit({ limit: 10, windowMs: 15 * 60_000 })
  @HttpCode(HttpStatus.NO_CONTENT)
  @ApiOperation({ summary: 'Reset password using token from email' })
  @ApiResponse({ status: 204, description: 'Password reset successfully' })
  @ApiResponse({ status: 400, description: 'Token expired or already used' })
  @ApiResponse({ status: 404, description: 'Invalid token' })
  resetPassword(@Body() dto: ResetPasswordDto) {
    return this.authService.resetPassword(dto.token, dto.password);
  }

  @Post('verify-email')
  @UseGuards(RateLimitGuard)
  @RateLimit({ limit: 10, windowMs: 15 * 60_000 })
  @HttpCode(HttpStatus.NO_CONTENT)
  @ApiOperation({ summary: 'Verify email address using token from email' })
  @ApiResponse({ status: 204, description: 'Email verified successfully' })
  @ApiResponse({ status: 400, description: 'Token expired or already used' })
  @ApiResponse({ status: 404, description: 'Invalid token' })
  verifyEmail(@Body() dto: VerifyEmailDto) {
    return this.authService.verifyEmail(dto.token);
  }

  @UseGuards(JwtAuthGuard, RateLimitGuard)
  @RateLimit({ limit: 3, windowMs: 15 * 60_000 })
  @Post('resend-verification')
  @HttpCode(HttpStatus.NO_CONTENT)
  @ApiBearerAuth('access-token')
  @ApiOperation({ summary: 'Resend email verification link' })
  @ApiResponse({ status: 204, description: 'Verification email sent' })
  @ApiResponse({ status: 401, description: 'Unauthorized' })
  async resendVerification(@GetUser() user: { userId: string; email: string }) {
    return this.authService.sendVerificationEmail(user.userId, user.email);
  }
}
