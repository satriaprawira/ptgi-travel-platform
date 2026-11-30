import { Injectable } from '@nestjs/common';
import { DatabaseService, type Queryable } from '../database/database.service.js';

export type EmailKind = 'staff_new_booking' | 'customer_received' | 'customer_confirmed';
export type EmailStatus = 'pending' | 'sent' | 'failed' | 'skipped';
export type TransportKind = 'smtp' | 'log';

/** Kept as separate fields so a customer's name can never become part of an email header. */
export interface EmailAddress {
  name: string | null;
  address: string;
}

export interface NewEmail {
  bookingId: string;
  kind: EmailKind;
  to: EmailAddress;
  replyTo: EmailAddress;
  subject: string;
  textBody: string;
  htmlBody: string;
  messageId: string;
  inReplyTo: string | null;
  expiresAt: Date | null;
}

/** An email the worker has taken to send. */
export interface ClaimedEmail extends NewEmail {
  id: string;
  /** Including this attempt. */
  attempts: number;
}

/** What Admin shows for one email: its status, never its body. */
export interface BookingEmail {
  id: string;
  kind: EmailKind;
  toAddress: string;
  status: EmailStatus;
  transport: TransportKind | null;
  attempts: number;
  lastError: string | null;
  sentAt: Date | null;
  createdAt: Date;
}

interface ClaimedRow {
  id: string;
  booking_id: string;
  kind: EmailKind;
  to_name: string | null;
  to_address: string;
  reply_to_name: string | null;
  reply_to_address: string;
  subject: string;
  text_body: string;
  html_body: string;
  message_id: string;
  in_reply_to: string | null;
  expires_at: Date | null;
  attempts: number;
}

interface StatusRow {
  id: string;
  kind: EmailKind;
  to_address: string;
  status: EmailStatus;
  transport: TransportKind | null;
  attempts: number;
  last_error: string | null;
  sent_at: Date | null;
  created_at: Date;
}

const INSERT_EMAIL = `
  INSERT INTO booking_emails (
    booking_id, kind, to_name, to_address, reply_to_name, reply_to_address,
    subject, text_body, html_body, message_id, in_reply_to, expires_at
  ) VALUES ($1, $2, $3, $4, $5, $6, $7, $8, $9, $10, $11, $12)`;

// Takes one due email and leases it for 5 minutes: if the process dies mid-send, it comes back then. One
// at a time, so the lease can't run out while the email waits behind others in a batch.
const CLAIM_NEXT = `
  UPDATE booking_emails
  SET attempts = attempts + 1, next_attempt_at = now() + interval '5 minutes'
  WHERE id = (
    SELECT id FROM booking_emails
    WHERE status = 'pending' AND next_attempt_at <= now()
    ORDER BY next_attempt_at, created_at
    LIMIT 1
    FOR UPDATE SKIP LOCKED
  )
  RETURNING id, booking_id, kind, to_name, to_address, reply_to_name, reply_to_address,
            subject, text_body, html_body, message_id, in_reply_to, expires_at, attempts`;

// Not guarded by status: if it was skipped while it was being sent, the record must still say it went out.
const MARK_SENT = `
  UPDATE booking_emails
  SET status = 'sent', transport = $2, sent_at = now(), last_error = NULL
  WHERE id = $1`;

const MARK_RETRY = `
  UPDATE booking_emails
  SET next_attempt_at = now() + ($2 * interval '1 millisecond'), last_error = $3
  WHERE id = $1 AND status = 'pending'`;

const MARK_FAILED = `
  UPDATE booking_emails
  SET status = 'failed', last_error = $2
  WHERE id = $1 AND status = 'pending'`;

const SKIP_UNSENT_CUSTOMER_EMAILS = `
  UPDATE booking_emails
  SET status = 'skipped', last_error = $2
  WHERE booking_id = $1 AND kind <> 'staff_new_booking' AND status IN ('pending', 'failed')`;

// A staff retry also lifts the 24-hour limit: someone decided it should still go out.
const RESET_FOR_RETRY = `
  UPDATE booking_emails
  SET status = 'pending', attempts = 0, next_attempt_at = now(), expires_at = NULL, last_error = NULL
  WHERE id = $1 AND booking_id = $2 AND status = 'failed'`;

const LIST_FOR_BOOKING = `
  SELECT id, kind, to_address, status, transport, attempts, last_error, sent_at, created_at
  FROM booking_emails
  WHERE booking_id = $1
  ORDER BY created_at, kind`;

const COUNT_RECENT_RECEIPTS = `
  SELECT count(*)::int AS count
  FROM booking_emails
  WHERE kind = 'customer_received' AND lower(to_address) = lower($1)
    AND created_at > now() - interval '1 hour'`;

const FIND_RECEIPT_MESSAGE_ID = `
  SELECT message_id
  FROM booking_emails
  WHERE booking_id = $1 AND kind = 'customer_received' AND status IN ('pending', 'sent')
  ORDER BY created_at DESC
  LIMIT 1`;

const toClaimed = (row: ClaimedRow): ClaimedEmail => ({
  id: row.id,
  bookingId: row.booking_id,
  kind: row.kind,
  to: { name: row.to_name, address: row.to_address },
  replyTo: { name: row.reply_to_name, address: row.reply_to_address },
  subject: row.subject,
  textBody: row.text_body,
  htmlBody: row.html_body,
  messageId: row.message_id,
  inReplyTo: row.in_reply_to,
  expiresAt: row.expires_at,
  attempts: row.attempts,
});

const toBookingEmail = (row: StatusRow): BookingEmail => ({
  id: row.id,
  kind: row.kind,
  toAddress: row.to_address,
  status: row.status,
  transport: row.transport,
  attempts: row.attempts,
  lastError: row.last_error,
  sentAt: row.sent_at,
  createdAt: row.created_at,
});

@Injectable()
export class BookingEmailsRepository {
  constructor(private readonly db: DatabaseService) {}

  async enqueue(q: Queryable, emails: NewEmail[]): Promise<void> {
    for (const email of emails) {
      await q.query(INSERT_EMAIL, [
        email.bookingId,
        email.kind,
        email.to.name,
        email.to.address,
        email.replyTo.name,
        email.replyTo.address,
        email.subject,
        email.textBody,
        email.htmlBody,
        email.messageId,
        email.inReplyTo,
        email.expiresAt,
      ]);
    }
  }

  async claimNext(): Promise<ClaimedEmail | null> {
    const { rows } = await this.db.query<ClaimedRow>(CLAIM_NEXT);
    return rows[0] ? toClaimed(rows[0]) : null;
  }

  async markSent(id: string, transport: TransportKind): Promise<void> {
    await this.db.query(MARK_SENT, [id, transport]);
  }

  async markRetry(id: string, delayMs: number, error: string): Promise<void> {
    await this.db.query(MARK_RETRY, [id, delayMs, error]);
  }

  async markFailed(id: string, error: string): Promise<void> {
    await this.db.query(MARK_FAILED, [id, error]);
  }

  /** The booking changed or was cancelled: its unsent customer emails are out of date. */
  async skipUnsentCustomerEmails(q: Queryable, bookingId: string, reason: string): Promise<void> {
    await q.query(SKIP_UNSENT_CUSTOMER_EMAILS, [bookingId, reason]);
  }

  /** False when it isn't a failed email of this booking. */
  async resetForRetry(bookingId: string, emailId: string): Promise<boolean> {
    const { rowCount } = await this.db.query(RESET_FOR_RETRY, [emailId, bookingId]);
    return rowCount === 1;
  }

  async listForBooking(bookingId: string): Promise<BookingEmail[]> {
    const { rows } = await this.db.query<StatusRow>(LIST_FOR_BOOKING, [bookingId]);
    return rows.map(toBookingEmail);
  }

  async countRecentReceipts(q: Queryable, address: string): Promise<number> {
    const { rows } = await q.query<{ count: number }>(COUNT_RECENT_RECEIPTS, [address]);
    return rows[0].count;
  }

  /** So the confirmation can be threaded under the receipt the customer has. */
  async findReceiptMessageId(q: Queryable, bookingId: string): Promise<string | null> {
    const { rows } = await q.query<{ message_id: string }>(FIND_RECEIPT_MESSAGE_ID, [bookingId]);
    return rows[0]?.message_id ?? null;
  }
}
