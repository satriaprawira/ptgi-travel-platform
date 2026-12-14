import { customerName, dayMonth, pickupText, priceSummary, route, tripRows, withArticle, type EmailBooking } from './booking-lines.js';
import { STAFF } from './copy.js';
import { EmailBuilder, oneLine, type RenderedEmail } from './layout.js';

/**
 * v2's three staff notifications (Airport Request, Waiting List, Taxi Hire / Quote Needed) are one template:
 * the status box says which case this is and what staff must do. The rest is in Admin.
 */
export function staffNewBooking(b: EmailBooking, webOrigin: string): RenderedEmail {
  const subject = oneLine(
    `${STAFF.subjectLead} ${b.reference} · ${dayMonth(b.pickupDate)} ${b.pickupTime} · ${route(b, true)} · ${b.vehicleClassName}.`,
  );
  const waitlisted = b.status === 'waitlisted';
  const status: [string, string][] = [
    waitlisted
      ? [STAFF.waitingList, `No ${b.vehicleClassName} was free at that time, so no car is held.`]
      : [STAFF.newRequest, `${withArticle(b.vehicleClassName)} is held for this pick-up time.`],
  ];
  if (b.quoteRequired) status.push([STAFF.quoteNeeded, STAFF.enterFinalPrice]);

  const rows = tripRows(b, { extras: true, rentalHours: true });
  if (b.additionalRequests) rows.push(['Requests', b.additionalRequests]);
  if (b.petInfo) rows.push(['Pets', b.petInfo]);
  rows.push(['Customer', `${customerName(b)}\n${b.email} · ${b.phoneCountryCode} ${b.phone}`]);
  if (b.bookerName) rows.push(['Booked by', b.bookerName]);
  rows.push(['Price', priceSummary(b)]);

  return new EmailBuilder()
    .label(STAFF.label)
    .title(`${b.reference} · ${customerName(b)}`)
    .p([STAFF.intro])
    .button({ text: STAFF.viewSubmission, href: `${webOrigin}/admin` })
    .box(
      status.map(([title]) => title).join(' · '),
      status.map(([, text]) => text).join(' '),
      waitlisted || b.quoteRequired ? 'accent' : 'indigo',
    )
    .details(rows)
    .render({ subject, preheader: `${route(b)} · ${pickupText(b)}`, footer: STAFF.footer });
}
