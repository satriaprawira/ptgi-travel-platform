import type { Booking } from '../../bookings/bookings.repository.js';

/**
 * The booking fields an email may use. The assigned vehicle, driver and partner are deliberately not
 * here: customers only ever see the booked car type, and the compiler now enforces it.
 */
export type EmailBooking = Pick<
  Booking,
  | 'reference'
  | 'status'
  | 'tripType'
  | 'direction'
  | 'airport'
  | 'regionName'
  | 'vehicleClassName'
  | 'address'
  | 'dropoffAddress'
  | 'rentalHours'
  | 'pickupDate'
  | 'pickupTime'
  | 'flightCode'
  | 'terminal'
  | 'vehicleLabel'
  | 'paymentLabel'
  | 'addOns'
  | 'totalJpy'
  | 'quoteRequired'
  | 'finalTotalJpy'
  | 'salutation'
  | 'passengerName'
  | 'bookerName'
  | 'passengers'
  | 'luggage'
  | 'oversizedLuggage'
  | 'email'
  | 'phoneCountryCode'
  | 'phone'
  | 'additionalRequests'
  | 'petInfo'
>;

const MONTHS = ['Jan', 'Feb', 'Mar', 'Apr', 'May', 'Jun', 'Jul', 'Aug', 'Sep', 'Oct', 'Nov', 'Dec'];
const DAYS = ['Sun', 'Mon', 'Tue', 'Wed', 'Thu', 'Fri', 'Sat'];

const dateParts = (iso: string) => iso.split('-').map(Number) as [number, number, number];

/** "2026-11-20" → "Fri, 20 Nov 2026". The date is already Japan time, so nothing is converted. */
export function longDate(iso: string): string {
  const [year, month, day] = dateParts(iso);
  return `${DAYS[new Date(Date.UTC(year, month - 1, day)).getUTCDay()]}, ${day} ${MONTHS[month - 1]} ${year}`;
}

/** "2026-11-20" → "20 Nov". */
export function dayMonth(iso: string): string {
  const [, month, day] = dateParts(iso);
  return `${day} ${MONTHS[month - 1]}`;
}

export const yen = (amount: number) => `¥${amount.toLocaleString('en-US')}`;
export const customerName = (b: EmailBooking) => `${b.salutation} ${b.passengerName}`;
export const isRental = (b: EmailBooking) => b.tripType === 'other';
export const withArticle = (word: string) => `${/^[AEIOU]/i.test(word) ? 'An' : 'A'} ${word}`;
export const pickupText = (b: EmailBooking) => `${longDate(b.pickupDate)} · ${b.pickupTime} (Japan time)`;

const hoursText = (hours: number) => `${hours} ${hours === 1 ? 'hour' : 'hours'}`;
const placeName = (address: string) => address.split(',')[0].trim();
const addOnsText = (b: EmailBooking) => b.addOns.map((a) => `${a.label} × ${a.quantity}`).join(', ');

function places(b: EmailBooking) {
  const rental = isRental(b);
  const from = b.direction === 'from_airport';
  const airportWithTerminal = [b.airport?.name, b.terminal].filter(Boolean).join(', ');
  return {
    pickupLabel: !rental && from ? 'Pick-up point' : 'Pick-up address',
    pickup: rental ? b.address : from ? airportWithTerminal : b.address,
    dropoffLabel: !rental && !from ? 'Drop-off point' : 'Drop-off address',
    dropoff: rental ? (b.dropoffAddress ?? '') : from ? b.address : airportWithTerminal,
  };
}

/** "Haneda Airport → Shibuya"; `short` drops " Airport". A car rental shows its two places. */
export function route(b: EmailBooking, short = false): string {
  if (isRental(b)) return `${placeName(b.address)} → ${placeName(b.dropoffAddress ?? '')}`;
  const airport = b.airport?.name ?? '';
  const name = short ? airport.replace(/ Airport$/, '') : airport;
  return b.direction === 'from_airport' ? `${name} → ${b.regionName}` : `${b.regionName} → ${name}`;
}

/**
 * The trip as the customer entered it: when, where from, where to, what for whom. `rentalHours` is for
 * staff only: customers don't see a car rental's hours (UAT feedback 4).
 */
export function tripRows(b: EmailBooking, { extras = false, rentalHours = false } = {}): [string, string][] {
  const p = places(b);
  const rows: [string, string][] = [
    ['Pick-up', pickupText(b)],
    [p.pickupLabel, p.pickup],
    [p.dropoffLabel, p.dropoff],
  ];
  if (rentalHours && isRental(b) && b.rentalHours) rows.push(['Car rental', hoursText(b.rentalHours)]);
  if (b.flightCode) rows.push(['Flight', b.flightCode]);
  rows.push(['Vehicle', b.vehicleLabel], ['Passengers & luggage', `${b.passengers} · ${b.luggage}`]);
  if (b.oversizedLuggage) rows.push(['Oversized luggage', b.oversizedLuggage]);
  if (extras && b.addOns.length > 0) rows.push(['Additional Services', addOnsText(b)]);
  return rows;
}

/** "¥12,000 · Credit card", "from ¥14,000 · Credit card", "To be quoted · Bank transfer". */
export function priceSummary(b: EmailBooking): string {
  if (isRental(b)) return `To be quoted · ${b.paymentLabel}`;
  return `${b.quoteRequired ? 'from ' : ''}${yen(b.totalJpy)} · ${b.paymentLabel}`;
}
