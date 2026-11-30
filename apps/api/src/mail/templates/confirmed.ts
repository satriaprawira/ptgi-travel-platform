import { customerName, pickupText, route, tripRows, yen, type EmailBooking } from './booking-lines.js';
import { CONFIRMED, ORG } from './copy.js';
import { EmailBuilder, type RenderedEmail, type RichItem } from './layout.js';

/** Lines of one paragraph, each on its own line. */
const paragraph = (lines: readonly string[]): RichItem[] =>
  lines.flatMap((line, i): RichItem[] => (i === 0 ? [line] : [{ br: true }, line]));

/**
 * v2's "Booking Confirmed" (Airport Request, Car Rental). Sent when staff press Confirm, built only from the
 * booking: it shows the booked car type, never the assigned car, driver or partner.
 */
export function bookingConfirmed(b: EmailBooking): RenderedEmail {
  const email = new EmailBuilder()
    .label(CONFIRMED.subject)
    .title(CONFIRMED.title)
    .p([`Dear ${customerName(b)}, your booking `, { ref: b.reference }, ' is confirmed.'])
    .details(tripRows(b, { extras: true }))
    .price({ label: 'Final price', amount: yen(b.finalTotalJpy ?? b.totalJpy), sub: b.paymentLabel });

  CONFIRMED.closing.forEach((lines, i) => {
    email.p(paragraph(lines), i === 0 ? { padding: '16px 32px 6px' } : {});
  });

  return email
    .p(paragraph(CONFIRMED.signOff), { padding: '6px 32px 14px' })
    .contact()
    .render({
      subject: `${CONFIRMED.subject}: ${b.reference}`,
      preheader: `${route(b)} · ${pickupText(b)}`,
      footer: `${ORG.company} · ${ORG.office}`,
    });
}
