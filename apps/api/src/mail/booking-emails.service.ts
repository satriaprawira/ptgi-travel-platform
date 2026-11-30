import { ConflictException, Inject, Injectable, Logger } from '@nestjs/common';
import { randomUUID } from 'node:crypto';
import { MailTransportKind } from '../config/env.validation.js';
import type { Queryable } from '../database/database.service.js';
import { describeError } from '../database/describe-error.js';
import {
  BookingEmailsRepository,
  type BookingEmail,
  type EmailAddress,
  type EmailKind,
  type NewEmail,
} from './booking-emails.repository.js';
import { MAIL_SETTINGS, type MailSettings } from './mail-settings.js';
import { MailWorker } from './mail-worker.js';
import { RECEIPT_MAX_AGE_MS } from './retry.js';
import { customerName, type EmailBooking } from './templates/booking-lines.js';
import { bookingConfirmed } from './templates/confirmed.js';
import type { RenderedEmail } from './templates/layout.js';
import { reservationReceived } from './templates/received.js';
import { staffNewBooking } from './templates/staff-new-booking.js';

/** At most this many receipts per customer address per hour, so the public form can't be used to spam. */
export const MAX_RECEIPTS_PER_ADDRESS_PER_HOUR = 5;

/** The booking fields the queue needs on top of what the templates use. */
export type QueueableBooking = EmailBooking & { id: string };

const MESSAGE_ID_PART: Record<EmailKind, string> = {
  staff_new_booking: 'staff',
  customer_received: 'received',
  customer_confirmed: 'confirmed',
};

@Injectable()
export class BookingEmailsService {
  private readonly logger = new Logger(BookingEmailsService.name);

  constructor(
    private readonly emails: BookingEmailsRepository,
    private readonly worker: MailWorker,
    @Inject(MAIL_SETTINGS) private readonly settings: MailSettings,
  ) {}

  /** True when emails really go out; false while they are only logged. */
  get sendsRealEmail(): boolean {
    return this.settings.transport === MailTransportKind.Smtp;
  }

  /**
   * Inside the booking's transaction: the staff notification and the customer's receipt. Returns whether a
   * receipt was queued (not when this address is over the hourly limit: the booking is still saved).
   */
  async queueNewBooking(q: Queryable, booking: QueueableBooking): Promise<{ receiptQueued: boolean }> {
    const queue: NewEmail[] = [];

    const staff = this.render(booking, 'staff notification', () => staffNewBooking(booking, this.settings.webOrigin));
    if (staff) {
      const replyTo = this.customer(booking);
      for (const address of this.settings.staffRecipients) {
        queue.push(this.row(booking, 'staff_new_booking', staff, { name: null, address }, replyTo));
      }
    }

    let receiptQueued = false;
    const recent = await this.emails.countRecentReceipts(q, booking.email);
    if (recent >= MAX_RECEIPTS_PER_ADDRESS_PER_HOUR) {
      this.logger.warn(`Receipt for ${booking.reference} skipped: its address is over the hourly limit`);
    } else {
      const receipt = this.render(booking, 'receipt', () => reservationReceived(booking));
      if (receipt) {
        queue.push({
          ...this.row(booking, 'customer_received', receipt, this.customer(booking), this.sender()),
          expiresAt: new Date(Date.now() + RECEIPT_MAX_AGE_MS),
        });
        receiptQueued = true;
      }
    }

    await this.emails.enqueue(q, queue);
    return { receiptQueued };
  }

  /** Inside the confirmation's transaction. */
  async queueConfirmation(q: Queryable, booking: QueueableBooking): Promise<void> {
    const confirmation = this.render(booking, 'confirmation', () => bookingConfirmed(booking));
    if (!confirmation) return;
    const inReplyTo = await this.emails.findReceiptMessageId(q, booking.id);
    await this.emails.enqueue(q, [
      { ...this.row(booking, 'customer_confirmed', confirmation, this.customer(booking), this.sender()), inReplyTo },
    ]);
  }

  /** The booking changed or was cancelled: emails not yet sent to the customer would now be wrong. */
  skipUnsentCustomerEmails(q: Queryable, bookingId: string, reason: string): Promise<void> {
    return this.emails.skipUnsentCustomerEmails(q, bookingId, reason);
  }

  /** Sends what was just committed. Call after the transaction, never inside it. */
  kick(): void {
    this.worker.kick();
  }

  async list(bookingId: string): Promise<{ sending: boolean; emails: BookingEmail[] }> {
    return { sending: this.sendsRealEmail, emails: await this.emails.listForBooking(bookingId) };
  }

  async retry(bookingId: string, emailId: string): Promise<{ sending: boolean; emails: BookingEmail[] }> {
    const reset = await this.emails.resetForRetry(bookingId, emailId);
    if (!reset) throw new ConflictException('Only a failed email of this booking can be sent again');
    this.kick();
    return this.list(bookingId);
  }

  /** A template bug must never cost a customer their booking: log it and save the booking without the email. */
  private render(booking: QueueableBooking, what: string, template: () => RenderedEmail): RenderedEmail | null {
    try {
      return template();
    } catch (error) {
      this.logger.error(`Could not build the ${what} for ${booking.reference}: ${describeError(error)}`);
      return null;
    }
  }

  private customer(booking: QueueableBooking): EmailAddress {
    return { name: customerName(booking), address: booking.email };
  }

  private sender(): EmailAddress {
    return { name: null, address: this.settings.senderAddress };
  }

  private row(
    booking: QueueableBooking,
    kind: EmailKind,
    email: RenderedEmail,
    to: EmailAddress,
    replyTo: EmailAddress,
  ): NewEmail {
    const domain = this.settings.senderAddress.split('@')[1];
    return {
      bookingId: booking.id,
      kind,
      to,
      replyTo,
      subject: email.subject,
      textBody: email.text,
      htmlBody: email.html,
      messageId: `<${booking.reference}.${MESSAGE_ID_PART[kind]}.${randomUUID()}@${domain}>`,
      inReplyTo: null,
      expiresAt: null,
    };
  }
}
