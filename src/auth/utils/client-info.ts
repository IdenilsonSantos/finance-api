import type { IncomingHttpHeaders } from 'http';

export type ClientPlatform = 'web' | 'ios' | 'android';

export interface ClientInfo {
  platform: ClientPlatform;
  /** Apps nativos recebem e enviam o refresh token no corpo, não em cookie. */
  isMobile: boolean;
  deviceName: string | null;
}

const MOBILE: ReadonlySet<string> = new Set(['ios', 'android']);
const DEVICE_NAME_MAX = 100;

function header(
  headers: IncomingHttpHeaders,
  name: string,
): string | undefined {
  const value = headers[name];
  return Array.isArray(value) ? value[0] : value;
}

/**
 * Lê `x-client-platform` (ios | android; ausente = web) e `x-device-name`.
 * O nome do aparelho é texto livre do cliente: só aparece na lista de sessões
 * do próprio usuário, mas é limpo de caracteres de controle e truncado.
 */
export function parseClientInfo(headers: IncomingHttpHeaders): ClientInfo {
  const raw = header(headers, 'x-client-platform')?.trim().toLowerCase() ?? '';
  const isMobile = MOBILE.has(raw);
  const platform: ClientPlatform = isMobile ? (raw as ClientPlatform) : 'web';

  const name = header(headers, 'x-device-name')
    // eslint-disable-next-line no-control-regex
    ?.replace(/[\u0000-\u001f\u007f]/g, '')
    .trim();
  return {
    platform,
    isMobile,
    deviceName: name ? name.slice(0, DEVICE_NAME_MAX) : null,
  };
}
