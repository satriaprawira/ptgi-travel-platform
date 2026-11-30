import { customerName, isRental, pickupText, route, tripRows, yen, type EmailBooking } from './booking-lines.js';
import { ORG, RECEIVED } from './copy.js';
import { EmailBuilder, type RenderedEmail } from './layout.js';

/** v2's "Reservation Received" (Airport Request, Car Rental), and its waiting-list wording. */
export function reservationReceived(b: EmailBooking): RenderedEmail {
  const waitlisted = b.status === 'waitlisted';
  const heading = waitlisted ? RECEIVED.waitlistSubject : RECEIVED.subject;

  const email = new EmailBuilder()
    .label(heading)
    .title(`Thank you, ${customerName(b)}`)
    .p([RECEIVED.numberBefore, { ref: b.reference }, RECEIVED.numberAfter])
    .details(tripRows(b));

  if (isRental(b)) {
    email.price({ label: 'Price', sub: `${RECEIVED.quotedByStaff} · ${b.paymentLabel}` });
  } else {
    email.price({
      label: b.quoteRequired ? 'Estimated from' : 'Estimated total',
      amount: yen(b.totalJpy),
      sub: b.paymentLabel,
      note: RECEIVED.estimateNote,
    });
  }

  return email
    .box(
      RECEIVED.nextTitle,
      waitlisted ? RECEIVED.nextWaitlist : `${RECEIVED.nextHeld}${b.quoteRequired ? RECEIVED.nextHeldQuote : ''}.`,
    )
    .contact()
    .render({
      subject: `${heading}: ${b.reference}`,
      preheader: `${route(b)} · ${pickupText(b)}`,
      footer: `${ORG.company} · ${ORG.office}`,
    });
}
