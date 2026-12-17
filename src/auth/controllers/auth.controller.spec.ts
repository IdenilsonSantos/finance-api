import { NotFoundException, UnauthorizedException } from '@nestjs/common';
import type { Request, Response } from 'express';
import { AuthController } from './auth.controller';
import type { AuthService } from '../services/auth.service';

const RESULT = {
  access_token: 'access',
  refresh_token: 'refresh-novo',
  session_id: 'sess-1',
  user: { id: 'u1', name: 'Ana', email: 'ana@a.com', emailVerified: true },
};

function makeReq(
  headers: Record<string, string> = {},
  cookies: Record<string, string> = {},
): Request {
  return { headers, cookies } as unknown as Request;
}

type FakeResponse = Response & { cookie: jest.Mock; clearCookie: jest.Mock };

function makeRes(): FakeResponse {
  return {
    cookie: jest.fn(),
    clearCookie: jest.fn(),
  } as unknown as FakeResponse;
}

describe('AuthController', () => {
  let authService: Record<string, unknown>;
  let controller: AuthController;
  const mobile = {
    'x-client-platform': 'ios',
    'x-device-name': 'iPhone de Ana',
  };

  beforeEach(() => {
    authService = {
      login: jest.fn().mockResolvedValue(RESULT),
      register: jest.fn().mockResolvedValue(RESULT),
      refresh: jest.fn().mockResolvedValue(RESULT),
      revokeRefreshToken: jest.fn().mockResolvedValue(undefined),
      revokeAllRefreshTokens: jest.fn().mockResolvedValue(undefined),
      revokeSession: jest.fn().mockResolvedValue(true),
      listSessions: jest.fn().mockResolvedValue([]),
      refreshTokenCookieName: 'refresh_token',
      getCookieOptions: () => ({ httpOnly: true }),
      getClearCookieOptions: () => ({ httpOnly: true }),
    };
    controller = new AuthController(authService as unknown as AuthService);
  });

  describe('login', () => {
    it('web: refresh token só no cookie httpOnly, nunca no corpo', async () => {
      const res = makeRes();
      const body = await controller.login(
        { email: 'a', password: 'b' },
        makeReq(),
        res,
      );
      expect(res.cookie).toHaveBeenCalledWith('refresh_token', 'refresh-novo', {
        httpOnly: true,
      });
      expect(body).not.toHaveProperty('refresh_token');
      expect(body).not.toHaveProperty('session_id');
      expect(authService.login).toHaveBeenCalledWith(
        { email: 'a', password: 'b' },
        { platform: 'web', isMobile: false, deviceName: null },
      );
    });

    it('app: refresh token no corpo e nenhum cookie', async () => {
      const res = makeRes();
      const body = await controller.login(
        { email: 'a', password: 'b' },
        makeReq(mobile),
        res,
      );
      expect(res.cookie).not.toHaveBeenCalled();
      expect(body).toEqual(RESULT);
      expect(authService.login).toHaveBeenCalledWith(expect.anything(), {
        platform: 'ios',
        isMobile: true,
        deviceName: 'iPhone de Ana',
      });
    });
  });

  describe('refresh', () => {
    it('web usa o cookie e ignora o corpo', async () => {
      await controller.refresh(
        { refresh_token: 'do-corpo' },
        makeReq({}, { refresh_token: 'do-cookie' }),
        makeRes(),
      );
      expect(authService.refresh).toHaveBeenCalledWith(
        'do-cookie',
        expect.anything(),
      );
    });

    it('app usa o corpo e ignora o cookie', async () => {
      const body = await controller.refresh(
        { refresh_token: 'do-corpo' },
        makeReq(mobile, { refresh_token: 'do-cookie' }),
        makeRes(),
      );
      expect(authService.refresh).toHaveBeenCalledWith(
        'do-corpo',
        expect.anything(),
      );
      expect(body).toHaveProperty('refresh_token', 'refresh-novo');
    });

    it('script na web não troca o cookie por token legível mandando o header de app', async () => {
      await expect(
        controller.refresh(
          {},
          makeReq(mobile, { refresh_token: 'do-cookie' }),
          makeRes(),
        ),
      ).rejects.toThrow(UnauthorizedException);
      expect(authService.refresh).not.toHaveBeenCalled();
    });
  });

  describe('logout', () => {
    it('app revoga o token do corpo e não mexe em cookie', async () => {
      const res = makeRes();
      await controller.logout(
        { refresh_token: 'do-corpo' },
        makeReq(mobile),
        res,
      );
      expect(authService.revokeRefreshToken).toHaveBeenCalledWith('do-corpo');
      expect(res.clearCookie).not.toHaveBeenCalled();
    });

    it('web revoga o cookie e o limpa', async () => {
      const res = makeRes();
      await controller.logout(
        {},
        makeReq({}, { refresh_token: 'do-cookie' }),
        res,
      );
      expect(authService.revokeRefreshToken).toHaveBeenCalledWith('do-cookie');
      expect(res.clearCookie).toHaveBeenCalled();
    });
  });

  describe('sessões', () => {
    it('encerrar as outras preserva a sessão atual', async () => {
      await controller.revokeOtherSessions('u1', 'sess-1');
      expect(authService.revokeAllRefreshTokens).toHaveBeenCalledWith(
        'u1',
        'sess-1',
      );
    });

    it('sem sessão no token, pede novo login em vez de encerrar tudo', async () => {
      await expect(
        controller.revokeOtherSessions('u1', undefined),
      ).rejects.toThrow(UnauthorizedException);
      expect(authService.revokeAllRefreshTokens).not.toHaveBeenCalled();
    });

    it('encerrar sessão inexistente (ou de outro usuário) é 404', async () => {
      (authService.revokeSession as jest.Mock).mockResolvedValue(false);
      await expect(controller.revokeSession('u1', 'sess-x')).rejects.toThrow(
        NotFoundException,
      );
      expect(authService.revokeSession).toHaveBeenCalledWith('u1', 'sess-x');
    });
  });
});
