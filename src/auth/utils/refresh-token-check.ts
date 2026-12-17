/** Janela em que reapresentar um token recém-rotacionado é tratado como corrida, não roubo. */
export const REFRESH_REUSE_GRACE_MS = 30_000;

export type RefreshCheck = 'valid' | 'unknown' | 'expired' | 'recently-rotated' | 'reused';

export interface RefreshTokenRecord {
  expiresAt: Date;
  revoked: boolean;
  revokedAt: Date | null;
}

/**
 * Classifica um refresh token apresentado.
 *
 * - `recently-rotated`: revogado há menos de REFRESH_REUSE_GRACE_MS. Acontece
 *   quando duas abas fazem refresh ao mesmo tempo com o mesmo cookie; só recusa.
 * - `reused`: revogado há mais tempo. Um token rotacionado só volta se alguém
 *   guardou uma cópia: encerra todas as sessões do usuário.
 */
export function checkRefreshToken(
  record: RefreshTokenRecord | null | undefined,
  now: Date,
): RefreshCheck {
  if (!record) return 'unknown';
  if (record.revoked) {
    const revokedAt = record.revokedAt?.getTime();
    if (revokedAt !== undefined && now.getTime() - revokedAt < REFRESH_REUSE_GRACE_MS) {
      return 'recently-rotated';
    }
    return 'reused';
  }
  if (record.expiresAt <= now) return 'expired';
  return 'valid';
}
