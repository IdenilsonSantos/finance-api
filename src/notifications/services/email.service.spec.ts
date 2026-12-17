import { Logger } from '@nestjs/common';
import { ConfigService } from '@nestjs/config';
import { EmailService } from './email.service';

function config(values: Record<string, string>): ConfigService {
  return {
    get: (key: string) => values[key],
    getOrThrow: (key: string) => {
      if (values[key] === undefined) throw new Error(`missing ${key}`);
      return values[key];
    },
  } as unknown as ConfigService;
}

describe('EmailService', () => {
  beforeEach(() => {
    jest.spyOn(Logger.prototype, 'warn').mockImplementation(() => undefined);
  });

  afterEach(() => jest.restoreAllMocks());

  it('sobe sem SMTP nem Resend e usa o modo log', () => {
    const service = new EmailService(config({}));
    expect(service.provider).toBe('log');
  });

  it('no modo log escreve destinatário, assunto e links, sem lançar erro', async () => {
    const warn = jest.spyOn(Logger.prototype, 'warn').mockImplementation(() => undefined);
    await new EmailService(config({})).send({
      to: 'a@b.com',
      subject: 'Redefinir senha',
      html: '<p>Oi</p><a href="http://x/auth/reset?token=abc">ok</a>',
    });
    const out = warn.mock.calls.flat().join(' ');
    expect(out).toContain('a@b.com');
    expect(out).toContain('Redefinir senha');
    expect(out).toContain('http://x/auth/reset?token=abc');
  });

  it('continua preferindo SMTP quando SMTP_HOST existe', () => {
    const service = new EmailService(
      config({ SMTP_HOST: 'h', SMTP_USER: 'u', SMTP_PASS: 'p', EMAIL_FROM: 'f@x' }),
    );
    expect(service.provider).toBe('smtp');
  });

  it('usa o Resend quando só RESEND_API_KEY existe', () => {
    const service = new EmailService(config({ RESEND_API_KEY: 're_x', EMAIL_FROM: 'f@x' }));
    expect(service.provider).toBe('resend');
  });
});
