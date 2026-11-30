import { Logger } from '@nestjs/common';
import nodemailer, { type Transporter } from 'nodemailer';
import { MailTransportKind } from '../config/env.validation.js';
import type { EmailAddress, TransportKind } from './booking-emails.repository.js';
import type { MailSettings } from './mail-settings.js';

export const MAIL_TRANSPORT = Symbol('MAIL_TRANSPORT');

export interface OutgoingEmail {
  to: EmailAddress;
  replyTo: EmailAddress;
  subject: string;
  text: string;
  html: string;
  messageId: string;
  inReplyTo: string | null;
}

export interface MailTransport {
  readonly kind: TransportKind;
  send(email: OutgoingEmail): Promise<void>;
  close(): void;
}

// nodemailer encodes a { name, address } pair itself, so a customer's name can't add a header.
const toMailbox = ({ name, address }: EmailAddress) => (name ? { name, address } : address);

/** Sends through an SMTP server (Gmail: smtp.gmail.com:465 with an app password). */
export class SmtpTransport implements MailTransport {
  readonly kind = 'smtp' as const;
  private readonly transporter: Transporter;

  constructor(
    smtp: NonNullable<MailSettings['smtp']>,
    private readonly from: string,
  ) {
    this.transporter = nodemailer.createTransport({
      host: smtp.host,
      port: smtp.port,
      secure: smtp.port === 465,
      auth: { user: smtp.user, pass: smtp.password },
      // Well under the worker's 5-minute lease, so a hung connection can't cause a second send.
      connectionTimeout: 15_000,
      greetingTimeout: 15_000,
      socketTimeout: 30_000,
    });
  }

  async send(email: OutgoingEmail): Promise<void> {
    await this.transporter.sendMail({
      from: this.from,
      to: toMailbox(email.to),
      replyTo: toMailbox(email.replyTo),
      subject: email.subject,
      text: email.text,
      html: email.html,
      messageId: email.messageId,
      ...(email.inReplyTo ? { inReplyTo: email.inReplyTo, references: email.inReplyTo } : {}),
    });
  }

  close(): void {
    this.transporter.close();
  }
}

/** The default: nothing leaves the machine. Logs no address or body, only which email it was. */
export class LogTransport implements MailTransport {
  readonly kind = 'log' as const;
  private readonly logger = new Logger('MailTransport');

  async send(email: OutgoingEmail): Promise<void> {
    this.logger.log(`Email is off (MAIL_TRANSPORT=log), not sent: ${email.messageId}`);
  }

  close(): void {}
}

export function createMailTransport(settings: MailSettings): MailTransport {
  return settings.transport === MailTransportKind.Smtp && settings.smtp
    ? new SmtpTransport(settings.smtp, settings.from)
    : new LogTransport();
}
