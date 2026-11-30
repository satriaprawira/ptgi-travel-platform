import { describe, expect, it, vi } from 'vitest';
import { MailTransportKind, NodeEnv, validate } from '../config/env.validation.js';
import type { Queryable } from '../database/database.service.js';
import type { BookingEmailsRepository, ClaimedEmail, NewEmail } from './booking-emails.repository.js';
import { BookingEmailsService, MAX_RECEIPTS_PER_ADDRESS_PER_HOUR, type QueueableBooking } from './booking-emails.service.js';
import { parseAddressList, type MailSettings } from './mail-settings.js';
import type { MailTransport } from './mail-transport.js';
import { MailWorker } from './mail-worker.js';
import { describeSendError, nextRetryDelay, RECEIPT_MAX_AGE_MS, RETRY_DELAYS_MS } from './retry.js';

const MINUTE = 60_000;

const claimed = (over: Partial<ClaimedEmail> = {}): ClaimedEmail => ({
  id: 'e1',
  bookingId: 'b1',
  kind: 'customer_received',
  to: { name: 'Ms. Patricia', address: 'customer@example.com' },
  replyTo: { name: null, address: 'sender@example.com' },
  subject: 'Reservation received: GI-2611-0042',
  textBody: 'text',
  htmlBody: '<p>html</p>',
  messageId: '<id@example.com>',
  inReplyTo: null,
  expiresAt: null,
  attempts: 1,
  ...over,
});

function workerWith(emails: ClaimedEmail[], send: MailTransport['send'], kind: MailTransport['kind'] = 'smtp') {
  const queue = [...emails];
  const repo = {
    claimNext: vi.fn(async () => queue.shift() ?? null),
    markSent: vi.fn(async () => {}),
    markRetry: vi.fn(async () => {}),
    markFailed: vi.fn(async () => {}),
  };
  const transport: MailTransport = { kind, send: vi.fn(send), close: vi.fn() };
  return { repo, transport, worker: new MailWorker(repo as unknown as BookingEmailsRepository, transport) };
}

describe('the retry schedule', () => {
  it('waits 1, 5, 15, 60 and 180 minutes, then gives up', () => {
    expect(RETRY_DELAYS_MS).toEqual([1, 5, 15, 60, 180].map((m) => m * MINUTE));
    expect(nextRetryDelay(1)).toBe(MINUTE);
    expect(nextRetryDelay(5)).toBe(180 * MINUTE);
    expect(nextRetryDelay(6)).toBeNull();
  });

  it('tells staff what to fix, in plain words', () => {
    expect(describeSendError(Object.assign(new Error('535 bad'), { code: 'EAUTH' }))).toContain('app password');
    expect(describeSendError(Object.assign(new Error('x'), { code: 'ESOCKET' }))).toBe('Could not reach the mail server.');
    expect(describeSendError(new Error('a'.repeat(900))).length).toBe(300);
  });
});

describe('MailWorker', () => {
  it('sends and records it', async () => {
    const { worker, repo, transport } = workerWith([claimed()], async () => {});
    await worker.drain();
    expect(transport.send).toHaveBeenCalledOnce();
    expect(repo.markSent).toHaveBeenCalledWith('e1', 'smtp');
  });

  it('records a log-only email as logged', async () => {
    const { worker, repo } = workerWith([claimed()], async () => {}, 'log');
    await worker.drain();
    expect(repo.markSent).toHaveBeenCalledWith('e1', 'log');
  });

  it('schedules a retry when sending fails', async () => {
    const { worker, repo } = workerWith([claimed({ attempts: 2 })], async () => {
      throw Object.assign(new Error('down'), { code: 'ESOCKET' });
    });
    await worker.drain();
    expect(repo.markRetry).toHaveBeenCalledWith('e1', 5 * MINUTE, 'Could not reach the mail server.');
    expect(repo.markSent).not.toHaveBeenCalled();
  });

  it('marks it failed after the last attempt', async () => {
    const { worker, repo } = workerWith([claimed({ attempts: 6 })], async () => {
      throw new Error('rejected');
    });
    await worker.drain();
    expect(repo.markFailed).toHaveBeenCalledWith('e1', 'rejected');
    expect(repo.markRetry).not.toHaveBeenCalled();
  });

  it('does not send a receipt that is more than a day late', async () => {
    const { worker, repo, transport } = workerWith([claimed({ expiresAt: new Date(Date.now() - 1000) })], async () => {});
    await worker.drain();
    expect(transport.send).not.toHaveBeenCalled();
    expect(repo.markFailed).toHaveBeenCalledOnce();
  });

  it('one failing email does not stop the next', async () => {
    const send = vi.fn<MailTransport['send']>().mockRejectedValueOnce(new Error('no')).mockResolvedValueOnce();
    const { worker, repo } = workerWith([claimed({ id: 'bad' }), claimed({ id: 'good' })], send);
    await worker.drain();
    expect(repo.markRetry).toHaveBeenCalledWith('bad', MINUTE, 'no');
    expect(repo.markSent).toHaveBeenCalledWith('good', 'smtp');
  });

  it('a database failure ends the run without throwing', async () => {
    const { worker, repo } = workerWith([], async () => {});
    repo.claimNext.mockRejectedValueOnce(new Error('database down'));
    await expect(worker.drain()).resolves.toBeUndefined();
  });
});

describe('BookingEmailsService', () => {
  const settings: MailSettings = {
    transport: MailTransportKind.Smtp,
    smtp: { host: 'h', port: 465, user: 'sender@example.com', password: 'p' },
    from: 'Goal International <sender@example.com>',
    senderAddress: 'sender@example.com',
    staffRecipients: ['staff@example.com', 'second@example.com'],
    webOrigin: 'http://localhost:3000',
  };

  const booking = {
    id: 'b1',
    reference: 'GI-2611-0042',
    status: 'new',
    tripType: 'airport',
    direction: 'from_airport',
    airport: { code: 'HND', name: 'Haneda Airport' },
    regionName: 'Shibuya',
    vehicleClassName: 'Alphard 3.0',
    address: 'Hotel, Tokyo',
    dropoffAddress: null,
    rentalHours: null,
    pickupDate: '2026-11-20',
    pickupTime: '15:30',
    flightCode: null,
    terminal: null,
    vehicleLabel: 'Alphard 3.0 (Haneda)',
    paymentLabel: 'Credit card',
    addOns: [],
    totalJpy: 12000,
    quoteRequired: false,
    finalTotalJpy: 12000,
    salutation: 'Ms.',
    passengerName: 'Patricia',
    bookerName: null,
    passengers: '2 adults',
    luggage: 'L=2',
    oversizedLuggage: null,
    email: 'customer@example.com',
    phoneCountryCode: '+65',
    phone: '8123 4567',
    additionalRequests: null,
    petInfo: null,
  } satisfies QueueableBooking;

  const q = {} as Queryable;

  function service(recentReceipts = 0, receiptId: string | null = '<receipt@example.com>') {
    const queued: NewEmail[] = [];
    const repo = {
      countRecentReceipts: vi.fn(async () => recentReceipts),
      findReceiptMessageId: vi.fn(async () => receiptId),
      enqueue: vi.fn(async (_q: Queryable, emails: NewEmail[]) => void queued.push(...emails)),
    };
    const worker = { kick: vi.fn() } as unknown as MailWorker;
    return { queued, emails: new BookingEmailsService(repo as unknown as BookingEmailsRepository, worker, settings) };
  }

  it('queues one staff email per recipient, replying to the customer', async () => {
    const { emails, queued } = service();
    await emails.queueNewBooking(q, booking);
    const staff = queued.filter((email) => email.kind === 'staff_new_booking');
    expect(staff.map((email) => email.to.address)).toEqual(['staff@example.com', 'second@example.com']);
    for (const email of staff) expect(email.replyTo).toEqual({ name: 'Ms. Patricia', address: 'customer@example.com' });
    expect(new Set(queued.map((email) => email.messageId)).size).toBe(queued.length);
  });

  it('sends the receipt to the customer, replying to the sender, within a day', async () => {
    const { emails, queued } = service();
    const before = Date.now();
    const { receiptQueued } = await emails.queueNewBooking(q, booking);
    const receipt = queued.find((email) => email.kind === 'customer_received')!;
    expect(receiptQueued).toBe(true);
    expect(receipt.to).toEqual({ name: 'Ms. Patricia', address: 'customer@example.com' });
    expect(receipt.replyTo.address).toBe('sender@example.com');
    expect(receipt.expiresAt!.getTime()).toBeGreaterThanOrEqual(before + RECEIPT_MAX_AGE_MS);
  });

  it('skips the receipt once an address is over the hourly limit, but still tells staff', async () => {
    const { emails, queued } = service(MAX_RECEIPTS_PER_ADDRESS_PER_HOUR);
    const { receiptQueued } = await emails.queueNewBooking(q, booking);
    expect(receiptQueued).toBe(false);
    expect(queued.every((email) => email.kind === 'staff_new_booking')).toBe(true);
    expect(queued).toHaveLength(2);
  });

  it('threads the confirmation under the receipt', async () => {
    const { emails, queued } = service();
    await emails.queueConfirmation(q, { ...booking, status: 'confirmed' });
    expect(queued).toHaveLength(1);
    expect(queued[0].kind).toBe('customer_confirmed');
    expect(queued[0].inReplyTo).toBe('<receipt@example.com>');
    expect(queued[0].to.address).toBe('customer@example.com');
  });

  it('a template that throws loses the email, never the booking', async () => {
    const { emails, queued } = service();
    const broken = { ...booking, pickupDate: null } as unknown as QueueableBooking;
    await expect(emails.queueNewBooking(q, broken)).resolves.toEqual({ receiptQueued: false });
    expect(queued).toHaveLength(0);
  });
});

describe('email settings', () => {
  const required = {
    NODE_ENV: NodeEnv.Test,
    DATABASE_URL: 'postgres://u:p@localhost:5432/db',
    WEB_ORIGIN: 'http://localhost:3000',
  };
  const smtp = {
    ...required,
    MAIL_TRANSPORT: 'smtp',
    SMTP_USER: 'sender@example.com',
    SMTP_PASSWORD: 'abcd efgh ijkl mnop',
    STAFF_NOTIFY_TO: 'staff@example.com',
  };

  it('is off by default, and needs nothing else', () => {
    const env = validate({ ...required });
    expect(env.MAIL_TRANSPORT).toBe(MailTransportKind.Log);
    expect(env.SMTP_HOST).toBe('smtp.gmail.com');
    expect(env.SMTP_PORT).toBe(465);
  });

  it('treats empty values from docker compose as not set', () => {
    const env = validate({ ...required, MAIL_TRANSPORT: '', SMTP_HOST: '', SMTP_PORT: '', SMTP_USER: '', SMTP_PASSWORD: '', MAIL_FROM: '', STAFF_NOTIFY_TO: '' });
    expect(env.MAIL_TRANSPORT).toBe(MailTransportKind.Log);
    expect(env.SMTP_PORT).toBe(465);
    expect(env.MAIL_FROM).toBeUndefined();
  });

  it('accepts a full smtp setup and drops the spaces Google shows in app passwords', () => {
    const env = validate({ ...smtp, SMTP_PORT: '587' });
    expect(env.SMTP_PASSWORD).toBe('abcdefghijklmnop');
    expect(env.SMTP_PORT).toBe(587);
  });

  it.each(['SMTP_USER', 'SMTP_PASSWORD', 'STAFF_NOTIFY_TO'] as const)('refuses smtp without %s', (key) => {
    expect(() => validate({ ...smtp, [key]: '' })).toThrow(key);
  });

  it('refuses an unknown transport and a bad recipient list', () => {
    expect(() => validate({ ...required, MAIL_TRANSPORT: 'carrier-pigeon' })).toThrow('MAIL_TRANSPORT');
    expect(() => validate({ ...smtp, STAFF_NOTIFY_TO: 'not-an-email' })).toThrow('STAFF_NOTIFY_TO');
  });

  it('accepts several staff addresses', () => {
    const env = validate({ ...smtp, STAFF_NOTIFY_TO: 'a@example.com, b@example.com' });
    expect(parseAddressList(env.STAFF_NOTIFY_TO!)).toEqual(['a@example.com', 'b@example.com']);
  });
});
