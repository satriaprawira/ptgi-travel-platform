-- Up Migration

-- The outbox for booking emails. A row is written in the same transaction as the booking or the
-- confirmation, then a background worker sends it and retries on failure, so a slow or unavailable mail
-- server never fails a booking. The row stays as the record of what was sent.
--
-- kind and status are text with CHECKs rather than enums: adding a kind later is a one-line constraint
-- change, without the "new enum value can't be used in the same transaction" limit (see
-- 1791718377702_add-waitlisted-booking-status.sql).
CREATE TABLE booking_emails (
  id                uuid PRIMARY KEY DEFAULT gen_random_uuid(),
  booking_id        uuid NOT NULL REFERENCES bookings (id) ON DELETE CASCADE,
  kind              text NOT NULL
                    CONSTRAINT booking_emails_kind_check
                    CHECK (kind IN ('staff_new_booking', 'customer_received', 'customer_confirmed')),

  to_name           text,
  to_address        text NOT NULL,
  reply_to_name     text,
  reply_to_address  text NOT NULL,
  subject           text NOT NULL,
  text_body         text NOT NULL,
  html_body         text NOT NULL,
  message_id        text NOT NULL CONSTRAINT booking_emails_message_id_key UNIQUE,
  in_reply_to       text,

  -- pending: waiting to send. sent: the mail server accepted it (or, with transport 'log', it was only
  -- logged). failed: gave up, staff can retry. skipped: the booking changed or was cancelled before the
  -- email went out, so its content is out of date and it can't be retried.
  status            text NOT NULL DEFAULT 'pending'
                    CONSTRAINT booking_emails_status_check
                    CHECK (status IN ('pending', 'sent', 'failed', 'skipped')),
  transport         text CONSTRAINT booking_emails_transport_check CHECK (transport IN ('smtp', 'log')),
  attempts          integer NOT NULL DEFAULT 0 CHECK (attempts >= 0),
  next_attempt_at   timestamptz NOT NULL DEFAULT now(),
  -- A receipt that can't go out within a day is not sent late. Null: no limit.
  expires_at        timestamptz,
  last_error        text,
  sent_at           timestamptz,
  created_at        timestamptz NOT NULL DEFAULT now(),

  CONSTRAINT booking_emails_sent_has_time CHECK (status <> 'sent' OR (sent_at IS NOT NULL AND transport IS NOT NULL))
);

-- What the worker looks for.
CREATE INDEX booking_emails_due_idx ON booking_emails (next_attempt_at) WHERE status = 'pending';

-- A booking's emails in Admin.
CREATE INDEX booking_emails_booking_idx ON booking_emails (booking_id, created_at);

-- The limit on receipts per customer address.
CREATE INDEX booking_emails_receipts_idx ON booking_emails (lower(to_address), created_at)
  WHERE kind = 'customer_received';

-- Down Migration

DROP TABLE booking_emails;
