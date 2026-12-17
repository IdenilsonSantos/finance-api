import { Injectable, Logger } from '@nestjs/common';
import { ConfigService } from '@nestjs/config';
import { Resend } from 'resend';
import * as nodemailer from 'nodemailer';

interface SendEmailParams {
  to: string;
  subject: string;
  html: string;
}

@Injectable()
export class EmailService {
  private readonly logger = new Logger(EmailService.name);
  private readonly from: string;
  readonly provider: 'resend' | 'smtp' | 'log';
  private readonly resend?: Resend;
  private readonly transporter?: nodemailer.Transporter;

  constructor(config: ConfigService) {
    const resendKey = config.get<string>('RESEND_API_KEY');
    const smtpHost = config.get<string>('SMTP_HOST');

    if (!smtpHost && !resendKey) {
      // Self-host sem e-mail: nada é enviado e os links vão para o log da API.
      this.provider = 'log';
      this.from = config.get<string>('EMAIL_FROM') ?? 'finance@localhost';
      this.logger.warn(
        'E-mail não configurado (SMTP_HOST ou RESEND_API_KEY): os e-mails só aparecem neste log.',
      );
      return;
    }

    this.from = config.getOrThrow('EMAIL_FROM');

    if (smtpHost) {
      this.provider = 'smtp';
      this.transporter = nodemailer.createTransport({
        host: smtpHost,
        port: config.get<number>('SMTP_PORT') ?? 587,
        secure: config.get<string>('SMTP_SECURE') === 'true',
        auth: {
          user: config.getOrThrow('SMTP_USER'),
          pass: config.getOrThrow('SMTP_PASS'),
        },
      });
    } else {
      this.provider = 'resend';
      this.resend = new Resend(resendKey);
    }
  }

  async send(params: SendEmailParams): Promise<void> {
    if (this.provider === 'log') {
      const links = [...params.html.matchAll(/href="([^"]+)"/g)].map((m) => m[1]);
      this.logger.warn(
        `E-mail não configurado. Para ${params.to}: "${params.subject}"` +
          (links.length ? ` ${links.join(' ')}` : ''),
      );
      return;
    }
    if (this.provider === 'smtp') {
      await this.transporter!.sendMail({
        from: this.from,
        to: params.to,
        subject: params.subject,
        html: params.html,
      });
    } else {
      const { error } = await this.resend!.emails.send({
        from: this.from,
        to: params.to,
        subject: params.subject,
        html: params.html,
      });
      if (error) {
        throw new Error(`Resend error: ${error.message}`);
      }
    }
  }
}
