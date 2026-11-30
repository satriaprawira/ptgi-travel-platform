import { Inject, Injectable, Logger, type OnApplicationBootstrap, type OnModuleDestroy } from '@nestjs/common';
import { describeError } from '../database/describe-error.js';
import { BookingEmailsRepository, type ClaimedEmail } from './booking-emails.repository.js';
import { MAIL_TRANSPORT, type MailTransport } from './mail-transport.js';
import { describeSendError, nextRetryDelay } from './retry.js';

const POLL_MS = 30_000;

/**
 * Sends what's in the outbox: every 30 seconds, and right after a booking or confirmation commits (`kick`).
 * One run at a time. If the process dies mid-send the email's lease expires and it is sent again, so
 * delivery is at-least-once.
 */
@Injectable()
export class MailWorker implements OnApplicationBootstrap, OnModuleDestroy {
  private readonly logger = new Logger(MailWorker.name);
  private timer?: NodeJS.Timeout;
  private run: Promise<void> | null = null;
  private runAgain = false;
  private stopping = false;

  constructor(
    private readonly emails: BookingEmailsRepository,
    @Inject(MAIL_TRANSPORT) private readonly transport: MailTransport,
  ) {}

  onApplicationBootstrap(): void {
    this.timer = setInterval(() => this.kick(), POLL_MS);
    this.timer.unref();
    this.kick();
  }

  async onModuleDestroy(): Promise<void> {
    this.stopping = true;
    clearInterval(this.timer);
    await this.run;
    this.transport.close();
  }

  /** Never throws and never waits: callers are saving a booking. */
  kick(): void {
    if (this.stopping) return;
    if (this.run) {
      this.runAgain = true;
      return;
    }
    this.run = this.drain().finally(() => {
      this.run = null;
      if (this.runAgain) {
        this.runAgain = false;
        this.kick();
      }
    });
  }

  /** Sends until nothing is due. Exposed for tests. */
  async drain(): Promise<void> {
    try {
      while (!this.stopping) {
        const email = await this.emails.claimNext();
        if (!email) return;
        await this.process(email);
      }
    } catch (error) {
      // The database is unavailable: the next run picks up where this one stopped.
      this.logger.error(`Email run stopped: ${describeError(error)}`);
    }
  }

  private async process(email: ClaimedEmail): Promise<void> {
    if (email.expiresAt && email.expiresAt.getTime() <= Date.now()) {
      await this.emails.markFailed(email.id, 'Not sent: it could not go out within 24 hours.');
      return;
    }

    try {
      await this.transport.send({
        to: email.to,
        replyTo: email.replyTo,
        subject: email.subject,
        text: email.textBody,
        html: email.htmlBody,
        messageId: email.messageId,
        inReplyTo: email.inReplyTo,
      });
    } catch (error) {
      const reason = describeSendError(error);
      const delay = nextRetryDelay(email.attempts);
      this.logger.warn(`Email ${email.messageId} failed (attempt ${email.attempts}): ${reason}`);
      if (delay === null) await this.emails.markFailed(email.id, reason);
      else await this.emails.markRetry(email.id, delay, reason);
      return;
    }
    // Outside the try: a failure to record it must not be treated as a failure to send it.
    await this.emails.markSent(email.id, this.transport.kind);
  }
}
