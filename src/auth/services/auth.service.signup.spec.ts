import { ConflictException, ForbiddenException } from '@nestjs/common';
import { AuthService } from './auth.service';
import type { ClientInfo } from '../utils/client-info';

const web: ClientInfo = { platform: 'web', isMobile: false, deviceName: null };
const dto = { email: 'bia@b.com', password: 'segura123', name: 'Bia' };

describe('AuthService — cadastro aberto ou fechado', () => {
  const original = process.env.SIGNUP_ENABLED;
  let users: { findByEmail: jest.Mock; create: jest.Mock };
  let invites: { hasPendingForEmail: jest.Mock };
  let service: AuthService;

  beforeEach(() => {
    // findByEmail devolvendo alguém faz o register parar no ConflictException:
    // chegar lá prova que o portão do cadastro deixou passar.
    users = {
      findByEmail: jest.fn().mockResolvedValue({ id: 'x' }),
      create: jest.fn(),
    };
    invites = { hasPendingForEmail: jest.fn().mockResolvedValue(false) };
    service = new AuthService(
      users as any,
      {} as any,
      {} as any,
      {} as any,
      {} as any,
      {} as any,
      {} as any,
      invites as any,
    );
  });

  afterEach(() => {
    if (original === undefined) delete process.env.SIGNUP_ENABLED;
    else process.env.SIGNUP_ENABLED = original;
  });

  it('sem SIGNUP_ENABLED o cadastro continua aberto', async () => {
    delete process.env.SIGNUP_ENABLED;
    await expect(service.register(dto, web)).rejects.toBeInstanceOf(ConflictException);
    expect(invites.hasPendingForEmail).not.toHaveBeenCalled();
  });

  it('com SIGNUP_ENABLED=false recusa quem não tem convite', async () => {
    process.env.SIGNUP_ENABLED = 'false';
    await expect(service.register(dto, web)).rejects.toThrow(
      new ForbiddenException('O cadastro está fechado nesta instalação. Peça um convite.'),
    );
    expect(invites.hasPendingForEmail).toHaveBeenCalledWith('bia@b.com');
    expect(users.findByEmail).not.toHaveBeenCalled();
    expect(users.create).not.toHaveBeenCalled();
  });

  it('com SIGNUP_ENABLED=false deixa cadastrar quem tem convite pendente', async () => {
    process.env.SIGNUP_ENABLED = 'false';
    invites.hasPendingForEmail.mockResolvedValue(true);
    await expect(service.register(dto, web)).rejects.toBeInstanceOf(ConflictException);
    expect(users.findByEmail).toHaveBeenCalledWith('bia@b.com');
  });
});
