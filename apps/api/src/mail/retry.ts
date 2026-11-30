const MINUTE_MS = 60_000;

/** The wait after each failed attempt. After the last one the email is marked failed. */
export const RETRY_DELAYS_MS = [1, 5, 15, 60, 180].map((minutes) => minutes * MINUTE_MS);

/** A receipt that can't go out within this time is not sent late. */
export const RECEIPT_MAX_AGE_MS = 24 * 60 * MINUTE_MS;

/** How long to wait after failed attempt number `attempts` (from 1); null when there are no retries left. */
export function nextRetryDelay(attempts: number): number | null {
  return RETRY_DELAYS_MS[attempts - 1] ?? null;
}

/** A reason staff can act on, kept short. Never includes the password: mail errors don't carry it. */
export function describeSendError(error: unknown): string {
  const code = (error as { code?: string } | null)?.code;
  if (code === 'EAUTH') return 'The mail server refused the sign-in. Check SMTP_USER and the app password.';
  if (code === 'ECONNECTION' || code === 'ETIMEDOUT' || code === 'ESOCKET' || code === 'EDNS') {
    return 'Could not reach the mail server.';
  }
  const message = error instanceof Error ? error.message || code || error.name : String(error);
  return message.replace(/\s+/g, ' ').trim().slice(0, 300);
}
