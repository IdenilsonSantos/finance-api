/**
 * `secure` e `sameSite` dos cookies de sessão.
 *
 * Em produção o padrão é exigir HTTPS. Quem roda o self-host por http fora do
 * localhost (ex.: http://192.168.0.10 na rede de casa) define COOKIE_SECURE=false;
 * sem isso o navegador descarta o cookie e a sessão cai quando o token vence.
 * Cookie sem `secure` não pode ser `sameSite: none`, então vira `lax`.
 */
export function cookieSecurity(): { secure: boolean; sameSite: 'none' | 'lax' } {
  const secure =
    process.env.NODE_ENV === 'production' && process.env.COOKIE_SECURE !== 'false';
  return { secure, sameSite: secure ? 'none' : 'lax' };
}
