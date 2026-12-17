import { cookieSecurity } from './cookie-security';

describe('cookieSecurity', () => {
  const env = { ...process.env };
  afterEach(() => {
    process.env = { ...env };
  });

  it('em produção, sem COOKIE_SECURE, mantém secure e sameSite none', () => {
    process.env.NODE_ENV = 'production';
    delete process.env.COOKIE_SECURE;
    expect(cookieSecurity()).toEqual({ secure: true, sameSite: 'none' });
  });

  it('em produção com COOKIE_SECURE=false aceita http, com sameSite lax', () => {
    process.env.NODE_ENV = 'production';
    process.env.COOKIE_SECURE = 'false';
    expect(cookieSecurity()).toEqual({ secure: false, sameSite: 'lax' });
  });

  it('fora de produção não exige https', () => {
    process.env.NODE_ENV = 'development';
    delete process.env.COOKIE_SECURE;
    expect(cookieSecurity()).toEqual({ secure: false, sameSite: 'lax' });
  });
});
