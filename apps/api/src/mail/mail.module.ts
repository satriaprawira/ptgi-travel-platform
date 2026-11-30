import { Module } from '@nestjs/common';
import { ConfigService } from '@nestjs/config';
import type { EnvironmentVariables } from '../config/env.validation.js';
import { BookingEmailsRepository } from './booking-emails.repository.js';
import { BookingEmailsService } from './booking-emails.service.js';
import { MAIL_SETTINGS, readMailSettings, type MailSettings } from './mail-settings.js';
import { createMailTransport, MAIL_TRANSPORT } from './mail-transport.js';
import { MailWorker } from './mail-worker.js';

/** Booking emails: an outbox table, the templates, and a worker that sends and retries. */
@Module({
  providers: [
    {
      provide: MAIL_SETTINGS,
      inject: [ConfigService],
      useFactory: (config: ConfigService<EnvironmentVariables, true>) => readMailSettings(config),
    },
    {
      provide: MAIL_TRANSPORT,
      inject: [MAIL_SETTINGS],
      useFactory: (settings: MailSettings) => createMailTransport(settings),
    },
    BookingEmailsRepository,
    MailWorker,
    BookingEmailsService,
  ],
  exports: [BookingEmailsService],
})
export class MailModule {}
