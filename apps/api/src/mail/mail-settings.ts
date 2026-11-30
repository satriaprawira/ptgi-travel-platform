import type { ConfigService } from '@nestjs/config';
import { MailTransportKind, type EnvironmentVariables } from '../config/env.validation.js';
import { ORG } from './templates/copy.js';

export const MAIL_SETTINGS = Symbol('MAIL_SETTINGS');

export interface MailSettings {
  transport: MailTransportKind;
  smtp: { host: string; port: number; user: string; password: string } | null;
  /** The From header. */
  from: string;
  /** The address customers reply to, and the domain of our Message-IDs. */
  senderAddress: string;
  staffRecipients: string[];
  /** The site's origin, for the staff email's View Submission link. */
  webOrigin: string;
}

/** The settings env validation has already checked: with smtp, every SMTP value is present. */
export function readMailSettings(config: ConfigService<EnvironmentVariables, true>): MailSettings {
  const transport = config.get('MAIL_TRANSPORT', { infer: true });
  const webOrigin = config.get('WEB_ORIGIN', { infer: true });

  if (transport !== MailTransportKind.Smtp) {
    return {
      transport,
      smtp: null,
      from: `${ORG.name} <${ORG.email}>`,
      senderAddress: ORG.email,
      staffRecipients: [ORG.email],
      webOrigin,
    };
  }

  const user = config.get('SMTP_USER', { infer: true })!;
  return {
    transport,
    smtp: {
      host: config.get('SMTP_HOST', { infer: true }),
      port: config.get('SMTP_PORT', { infer: true }),
      user,
      password: config.get('SMTP_PASSWORD', { infer: true })!,
    },
    from: config.get('MAIL_FROM', { infer: true }) ?? `${ORG.name} <${user}>`,
    senderAddress: user,
    staffRecipients: parseAddressList(config.get('STAFF_NOTIFY_TO', { infer: true }) ?? ''),
    webOrigin,
  };
}

export const parseAddressList = (value: string): string[] =>
  value
    .split(',')
    .map((address) => address.trim())
    .filter(Boolean);
