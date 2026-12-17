import {
  Injectable,
  Inject,
  NotFoundException,
  UnauthorizedException,
  BadRequestException,
  ConflictException,
  Logger,
} from '@nestjs/common';
import * as bcrypt from 'bcrypt';
import { UpdateUserDto } from '../dto/update-user.dto';
import { IUserRepository } from '../../core/repositories/user.repository.interface';
import { UserEntity } from '../../core/entities/user.entity';
import { AuthService } from '../../auth/services/auth.service';

export type UserWithoutPassword = Omit<UserEntity, 'password'>;

@Injectable()
export class UsersService {
  private readonly logger = new Logger(UsersService.name);

  constructor(
    @Inject(IUserRepository) private readonly userRepository: IUserRepository,
    private readonly authService: AuthService,
  ) {}

  async findById(id: string): Promise<UserEntity> {
    const user = await this.userRepository.findById(id);

    if (!user) {
      throw new NotFoundException('Usuário não encontrado');
    }

    return user;
  }

  /**
   * Atualiza o perfil. Trocar e-mail ou senha exige a senha atual: com só um
   * access token roubado não dá para mudar o e-mail e depois pedir reset de
   * senha para o endereço novo. O e-mail novo volta a ficar não verificado.
   * Trocar a senha encerra as outras sessões (exceto `currentRefreshToken`).
   */
  async update(
    id: string,
    updateUserDto: UpdateUserDto,
    currentRefreshToken?: string,
  ): Promise<UserWithoutPassword> {
    const { currentPassword, newPassword, email, ...fields } = updateUserDto;
    const payload: Partial<UserEntity> = { ...fields };

    const user = await this.findById(id);
    const newEmail =
      email && email.trim().toLowerCase() !== user.email.trim().toLowerCase()
        ? email.trim()
        : undefined;

    if (newEmail || newPassword) {
      if (!currentPassword) {
        throw new BadRequestException(
          newEmail
            ? 'Informe a senha atual para alterar o e-mail'
            : 'Informe a senha atual para alterá-la',
        );
      }
      const valid = await bcrypt.compare(currentPassword, user.password);
      if (!valid) {
        throw new UnauthorizedException('Senha atual incorreta');
      }
    }

    if (newEmail) {
      const owner = await this.userRepository.findByEmail(newEmail);
      if (owner && owner.id !== id) {
        throw new ConflictException('Este e-mail já está em uso');
      }
      payload.email = newEmail;
      payload.emailVerified = null;
    }

    if (newPassword) {
      payload.password = await bcrypt.hash(newPassword, 10);
    }

    const updatedUser = await this.userRepository.update(id, payload);

    if (!updatedUser) {
      throw new NotFoundException('Usuário não encontrado');
    }

    if (newPassword) {
      await this.authService.revokeAllRefreshTokens(id, currentRefreshToken);
    }

    if (newEmail) {
      this.authService.sendVerificationEmail(id, newEmail).catch((err: unknown) => {
        this.logger.error(`Falha ao enviar verificação do novo e-mail: ${String(err)}`);
      });
    }

    // eslint-disable-next-line @typescript-eslint/no-unused-vars
    const { password, ...result } = updatedUser;
    return result as UserWithoutPassword;
  }
}
