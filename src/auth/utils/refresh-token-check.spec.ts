import { checkRefreshToken, REFRESH_REUSE_GRACE_MS } from './refresh-token-check';

const now = new Date('2026-12-17T12:00:00Z');
const later = new Date(now.getTime() + 60 * 60_000);
const ago = (ms: number) => new Date(now.getTime() - ms);

describe('checkRefreshToken', () => {
  it('token inexistente', () => {
    expect(checkRefreshToken(null, now)).toBe('unknown');
  });

  it('token ativo e dentro da validade', () => {
    expect(checkRefreshToken({ expiresAt: later, revoked: false, revokedAt: null }, now)).toBe(
      'valid',
    );
  });

  it('token expirado', () => {
    expect(checkRefreshToken({ expiresAt: ago(1), revoked: false, revokedAt: null }, now)).toBe(
      'expired',
    );
  });

  it('revogado há poucos segundos: corrida entre abas, não roubo', () => {
    expect(
      checkRefreshToken({ expiresAt: later, revoked: true, revokedAt: ago(5_000) }, now),
    ).toBe('recently-rotated');
  });

  it('revogado há mais tempo que a janela: reuso', () => {
    expect(
      checkRefreshToken(
        { expiresAt: later, revoked: true, revokedAt: ago(REFRESH_REUSE_GRACE_MS + 1) },
        now,
      ),
    ).toBe('reused');
  });

  it('revogado antes da coluna revokedAt existir conta como reuso', () => {
    expect(checkRefreshToken({ expiresAt: later, revoked: true, revokedAt: null }, now)).toBe(
      'reused',
    );
  });
});
