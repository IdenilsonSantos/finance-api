import { BadRequestException, ConflictException, UnauthorizedException } from '@nestjs/common';
import * as bcrypt from 'bcrypt';
import { UsersService } from './users.service';

const USER_ID = '11111111-1111-4111-8111-111111111111';

describe('UsersService.update', () => {
  let user: Record<string, unknown>;
  let userRepository: {
    findById: jest.Mock;
    findByEmail: jest.Mock;
    update: jest.Mock;
  };
  let authService: { sendVerificationEmail: jest.Mock; revokeAllRefreshTokens: jest.Mock };
  let service: UsersService;

  beforeAll(async () => {
    user = {
      id: USER_ID,
      email: 'old@a.com',
      name: 'Old',
      password: await bcrypt.hash('certa123', 4),
      emailVerified: new Date(),
    };
  });

  beforeEach(() => {
    userRepository = {
      findById: jest.fn().mockResolvedValue(user),
      findByEmail: jest.fn().mockResolvedValue(null),
      update: jest.fn().mockImplementation((_id, data) => Promise.resolve({ ...user, ...data })),
    };
    authService = {
      sendVerificationEmail: jest.fn().mockResolvedValue(undefined),
      revokeAllRefreshTokens: jest.fn().mockResolvedValue(undefined),
    };
    service = new UsersService(userRepository as any, authService as any);
  });

  describe('troca de e-mail', () => {
    it('exige a senha atual', async () => {
      await expect(service.update(USER_ID, { email: 'new@a.com' })).rejects.toThrow(
        BadRequestException,
      );
      expect(userRepository.update).not.toHaveBeenCalled();
    });

    it('recusa senha errada', async () => {
      await expect(
        service.update(USER_ID, { email: 'new@a.com', currentPassword: 'errada' }),
      ).rejects.toThrow(UnauthorizedException);
      expect(userRepository.update).not.toHaveBeenCalled();
    });

    it('recusa e-mail de outra conta', async () => {
      userRepository.findByEmail.mockResolvedValue({ id: 'outro' });
      await expect(
        service.update(USER_ID, { email: 'new@a.com', currentPassword: 'certa123' }),
      ).rejects.toThrow(ConflictException);
    });

    it('desmarca a verificação e envia link para o novo e-mail', async () => {
      const result = await service.update(USER_ID, {
        email: 'new@a.com',
        currentPassword: 'certa123',
      });
      expect(userRepository.update).toHaveBeenCalledWith(
        USER_ID,
        expect.objectContaining({ email: 'new@a.com', emailVerified: null }),
      );
      expect(authService.sendVerificationEmail).toHaveBeenCalledWith(USER_ID, 'new@a.com');
      expect(result).not.toHaveProperty('password');
    });

    it('mesmo e-mail (com outra caixa) não conta como troca', async () => {
      await service.update(USER_ID, { email: 'OLD@a.com', name: 'Novo' });
      expect(authService.sendVerificationEmail).not.toHaveBeenCalled();
      expect(userRepository.update).toHaveBeenCalledWith(USER_ID, { name: 'Novo' });
    });
  });

  describe('troca de senha', () => {
    it('exige a senha atual', async () => {
      await expect(service.update(USER_ID, { newPassword: 'novaSenha1' })).rejects.toThrow(
        BadRequestException,
      );
    });

    it('encerra as outras sessões, mantendo a atual', async () => {
      await service.update(
        USER_ID,
        { currentPassword: 'certa123', newPassword: 'novaSenha1' },
        'refresh-atual',
      );
      expect(authService.revokeAllRefreshTokens).toHaveBeenCalledWith(USER_ID, 'refresh-atual');
    });

    it('só trocar o nome não encerra sessões', async () => {
      await service.update(USER_ID, { name: 'Novo' });
      expect(authService.revokeAllRefreshTokens).not.toHaveBeenCalled();
    });
  });
});
