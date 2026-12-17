import { UnauthorizedException } from '@nestjs/common';
import * as bcrypt from 'bcrypt';
import { AuthService } from './auth.service';
import type { ClientInfo } from '../utils/client-info';

const DAY = 24 * 60 * 60 * 1000;
const web: ClientInfo = { platform: 'web', isMobile: false, deviceName: null };
const ios: ClientInfo = {
  platform: 'ios',
  isMobile: true,
  deviceName: 'iPhone de Ana',
};

/** Banco falso: guarda os inserts e devolve `selectRows` nas consultas. */
function fakeDb() {
  const inserts: Record<string, unknown>[] = [];
  const state = {
    selectRows: [] as unknown[],
    updateRows: [{ id: 'x' }] as unknown[],
  };
  const db = {
    inserts,
    state,
    insert: () => ({
      values: (v: Record<string, unknown>) => {
        inserts.push(v);
        return Promise.resolve();
      },
    }),
    select: () => ({
      from: () => ({
        where: () => ({ limit: () => Promise.resolve(state.selectRows) }),
      }),
    }),
    update: () => ({
      set: () => ({
        where: () => ({ returning: () => Promise.resolve(state.updateRows) }),
      }),
    }),
  };
  return db;
}

describe('AuthService — sessões', () => {
  let db: ReturnType<typeof fakeDb>;
  let service: AuthService;
  let jwt: { sign: jest.Mock };
  const user = {
    id: 'u1',
    email: 'ana@a.com',
    name: 'Ana',
    password: '',
    emailVerified: null,
  };

  beforeAll(async () => {
    user.password = await bcrypt.hash('certa123', 4);
  });

  beforeEach(() => {
    db = fakeDb();
    jwt = { sign: jest.fn().mockReturnValue('jwt') };
    const users = {
      findByEmail: jest.fn().mockResolvedValue(user),
      findById: jest.fn().mockResolvedValue(user),
    };
    service = new AuthService(
      users as any,
      {} as any,
      {} as any,
      {} as any,
      {} as any,
      db as any,
      jwt as any,
      {} as any,
    );
  });

  it('login abre sessão nova, com sid no access token', async () => {
    const result = await service.login(
      { email: 'ana@a.com', password: 'certa123' },
      web,
    );
    const row = db.inserts[0];
    expect(row.sessionId).toBe(result.session_id);
    expect(row.platform).toBe('web');
    expect(jwt.sign).toHaveBeenCalledWith(
      expect.objectContaining({ sub: 'u1', sid: result.session_id }),
    );
    // Guarda só o hash do token.
    expect(row.tokenHash).not.toBe(result.refresh_token);
  });

  it('web expira em 7 dias; app em 30', async () => {
    const before = Date.now();
    await service.login({ email: 'ana@a.com', password: 'certa123' }, web);
    await service.login({ email: 'ana@a.com', password: 'certa123' }, ios);
    const [webRow, iosRow] = db.inserts as { expiresAt: Date }[];
    expect(Math.round((webRow.expiresAt.getTime() - before) / DAY)).toBe(7);
    expect(Math.round((iosRow.expiresAt.getTime() - before) / DAY)).toBe(30);
    expect(db.inserts[1]).toEqual(
      expect.objectContaining({ platform: 'ios', deviceName: 'iPhone de Ana' }),
    );
  });

  it('refresh mantém a sessão, o início dela e a plataforma original', async () => {
    const started = new Date('2026-12-01T10:00:00Z');
    db.state.selectRows = [
      {
        id: 't1',
        userId: 'u1',
        revoked: false,
        revokedAt: null,
        expiresAt: new Date(Date.now() + DAY),
        sessionId: 'sess-1',
        sessionCreatedAt: started,
        platform: 'ios',
        deviceName: 'iPhone de Ana',
        createdAt: started,
      },
    ];
    // Mesmo que o pedido chegue sem o header de app, a sessão continua sendo do app.
    const result = await service.refresh('token', web);
    expect(result.session_id).toBe('sess-1');
    expect(db.inserts[0]).toEqual(
      expect.objectContaining({
        sessionId: 'sess-1',
        sessionCreatedAt: started,
        platform: 'ios',
        deviceName: 'iPhone de Ana',
      }),
    );
    const ttl = (db.inserts[0].expiresAt as Date).getTime() - Date.now();
    expect(Math.round(ttl / DAY)).toBe(30);
  });

  it('refresh de token antigo, sem sessão, cria uma sessão a partir dele', async () => {
    const created = new Date('2026-11-01T10:00:00Z');
    db.state.selectRows = [
      {
        id: 't1',
        userId: 'u1',
        revoked: false,
        revokedAt: null,
        expiresAt: new Date(Date.now() + DAY),
        sessionId: null,
        sessionCreatedAt: null,
        platform: null,
        deviceName: null,
        createdAt: created,
      },
    ];
    const result = await service.refresh('token', web);
    expect(result.session_id).toEqual(expect.any(String));
    expect(db.inserts[0]).toEqual(
      expect.objectContaining({ sessionCreatedAt: created, platform: 'web' }),
    );
  });

  it('refresh perde a corrida quando outra requisição já rotacionou', async () => {
    db.state.selectRows = [
      {
        id: 't1',
        userId: 'u1',
        revoked: false,
        revokedAt: null,
        expiresAt: new Date(Date.now() + DAY),
        sessionId: 'sess-1',
        sessionCreatedAt: new Date(),
        platform: 'web',
        deviceName: null,
        createdAt: new Date(),
      },
    ];
    db.state.updateRows = [];
    await expect(service.refresh('token', web)).rejects.toThrow(
      UnauthorizedException,
    );
    expect(db.inserts).toHaveLength(0);
  });
});
