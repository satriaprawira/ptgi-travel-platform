import { readFileSync } from 'node:fs';
import { describe, expect, it } from 'vitest';
import type { EmailBooking } from './booking-lines.js';
import { bookingConfirmed } from './confirmed.js';
import { oneLine } from './layout.js';
import { reservationReceived } from './received.js';
import { staffNewBooking } from './staff-new-booking.js';

const ORIGIN = 'http://129.226.95.102';

/**
 * The client's wording, exported from docs/Email Template Draft v2.xlsx: the subject, a blank line, the body.
 * Two later changes match the website: the footer address is the Head Office address on the site, and v2's
 * "Extras" label is "Additional Services", as on the Fare and Policy page. A third came with UAT feedback 4:
 * customer emails leave out v2's "Car rental: N hours" row (see `withoutRentalHours`); staff still get it.
 */
function v2(name: string): { subject: string; lines: string[] } {
  const [subject, ...rest] = readFileSync(new URL(`./__fixtures__/${name}.txt`, import.meta.url), 'utf8').split('\n');
  return { subject, lines: lines(rest.join('\n')) };
}

const lines = (text: string) =>
  text
    .split('\n')
    .map((line) => line.trim())
    .filter(Boolean);

/** v2's customer emails for a car rental, without the rental hours (UAT feedback 4). */
const withoutRentalHours = (expected: string[]) => {
  const kept = expected.filter((line) => !line.startsWith('Car rental: '));
  expect(kept).toHaveLength(expected.length - 1);
  return kept;
};

const base = {
  bookerName: null,
  oversizedLuggage: null,
  petInfo: null,
  additionalRequests: null,
  addOns: [],
  quoteRequired: false,
  finalTotalJpy: null,
} satisfies Partial<EmailBooking>;

// The sample bookings of the v2 sheet.
const patricia: EmailBooking = {
  ...base,
  reference: 'GI-2611-0042',
  status: 'new',
  tripType: 'airport',
  direction: 'from_airport',
  airport: { code: 'HND', name: 'Haneda Airport' },
  regionName: 'Shibuya',
  vehicleClassName: 'Alphard 3.0',
  address: 'Shibuya Stream Hotel, 3-21-3 Shibuya, Shibuya-ku, Tokyo',
  dropoffAddress: null,
  rentalHours: null,
  pickupDate: '2026-11-20',
  pickupTime: '15:30',
  flightCode: 'SQ 634',
  terminal: 'Terminal 3',
  vehicleLabel: 'Alphard 3.0 (Haneda)',
  paymentLabel: 'Credit card',
  totalJpy: 12000,
  addOns: [{ addOnId: 'baby', label: 'Baby seat', quantity: 1 }],
  salutation: 'Ms.',
  passengerName: 'Patricia',
  passengers: '2 adults, 1 child',
  luggage: 'L=2, M=1',
  email: 'sample@example.com',
  phoneCountryCode: '+65',
  phone: '8123 4567',
  additionalRequests: 'We are travelling with a stroller.',
};

const komang: EmailBooking = {
  ...base,
  reference: 'GI-2611-0043',
  status: 'waitlisted',
  tripType: 'airport',
  direction: 'from_airport',
  airport: { code: 'NRT', name: 'Narita Airport' },
  regionName: 'Shinjuku',
  vehicleClassName: 'Grand Cabin',
  address: 'Hotel Sample Shinjuku, 2-2-2 Nishi-Shinjuku, Shinjuku-ku, Tokyo',
  dropoffAddress: null,
  rentalHours: null,
  pickupDate: '2026-11-20',
  pickupTime: '23:30',
  flightCode: 'QF 79',
  terminal: 'Terminal 1',
  vehicleLabel: 'Grand Cabin (within 23 wards)',
  paymentLabel: 'Cash on arrival',
  totalJpy: 31000,
  salutation: 'Mr.',
  passengerName: 'Komang',
  bookerName: 'Sample Travel Agency',
  passengers: '6 adults',
  luggage: 'L=6',
  oversizedLuggage: '2 golf bags',
  email: 'traveller@example.com',
  phoneCountryCode: '+61',
  phone: '412 345 678',
};

const stevanie: EmailBooking = {
  ...base,
  reference: 'GI-2611-0044',
  status: 'new',
  tripType: 'other',
  direction: null,
  airport: null,
  regionName: null,
  vehicleClassName: 'Alphard 3.0',
  address: 'Shibuya Stream Hotel, 3-21-3 Shibuya, Shibuya-ku, Tokyo',
  dropoffAddress: 'Hakone Yumoto Station, Yumoto, Hakone, Kanagawa',
  rentalHours: 8,
  pickupDate: '2026-11-21',
  pickupTime: '09:00',
  flightCode: null,
  terminal: null,
  vehicleLabel: 'Alphard 3.0',
  paymentLabel: 'Bank transfer',
  totalJpy: 0,
  quoteRequired: true,
  salutation: 'Mrs.',
  passengerName: 'Stevanie',
  passengers: '3 adults',
  luggage: 'M=2',
  email: 'visitor@example.com',
  phoneCountryCode: '+62',
  phone: '812 3456 7890',
  additionalRequests: 'We would like to stop at Lake Ashi on the way.',
};

const toAirport: EmailBooking = {
  ...patricia,
  direction: 'to_airport',
  addOns: [],
  additionalRequests: null,
};

const fromPrice: EmailBooking = {
  ...patricia,
  regionName: 'Other area (outside Tokyo 23 wards)',
  quoteRequired: true,
  totalJpy: 14000,
};

describe('the 7 notifications match the v2 sheet, line by line', () => {
  it('1. new booking (staff): airport request', () => {
    const email = staffNewBooking(patricia, ORIGIN);
    const expected = v2('1-staff-airport');
    expect(email.subject).toBe(expected.subject);
    expect(lines(email.text)).toEqual(expected.lines);
  });

  it('2. new booking (staff): airport request, waiting list', () => {
    const email = staffNewBooking(komang, ORIGIN);
    const expected = v2('2-staff-waiting-list');
    expect(email.subject).toBe(expected.subject);
    expect(lines(email.text)).toEqual(expected.lines);
  });

  it('3. new booking (staff): taxi hire / quote needed', () => {
    const email = staffNewBooking(stevanie, ORIGIN);
    const expected = v2('3-staff-quote-needed');
    expect(email.subject).toBe(expected.subject);
    expect(lines(email.text)).toEqual(expected.lines);
  });

  it('4. reservation received: airport request', () => {
    const email = reservationReceived(patricia);
    const expected = v2('4-received-airport');
    expect(email.subject).toBe(expected.subject);
    expect(lines(email.text)).toEqual(expected.lines);
  });

  it('5. reservation received: car rental', () => {
    const email = reservationReceived(stevanie);
    const expected = v2('5-received-car-rental');
    expect(email.subject).toBe(expected.subject);
    expect(lines(email.text)).toEqual(withoutRentalHours(expected.lines));
  });

  it('6. booking confirmed: airport request', () => {
    const email = bookingConfirmed({ ...patricia, status: 'confirmed', finalTotalJpy: 12000 });
    const expected = v2('6-confirmed-airport');
    expect(email.subject).toBe(expected.subject);
    expect(lines(email.text)).toEqual(expected.lines);
  });

  it("7. booking confirmed: car rental (the sheet's subject has another booking's number; each email uses its own)", () => {
    const email = bookingConfirmed({ ...stevanie, status: 'confirmed', finalTotalJpy: 68000 });
    expect(v2('7-confirmed-car-rental').subject).toBe('Booking confirmed: GI-2611-0042');
    expect(email.subject).toBe('Booking confirmed: GI-2611-0044');
    expect(lines(email.text)).toEqual(withoutRentalHours(v2('7-confirmed-car-rental').lines));
  });
});

describe('every other kind of booking', () => {
  it('a trip to the airport swaps the pick-up and drop-off labels', () => {
    const { text, subject } = reservationReceived(toAirport);
    expect(text).toContain('Pick-up address: Shibuya Stream Hotel');
    expect(text).toContain('Drop-off point: Haneda Airport, Terminal 3');
    expect(staffNewBooking(toAirport, ORIGIN).subject).toContain('Shibuya → Haneda');
    expect(subject).toBe('Reservation received: GI-2611-0042');
  });

  it('an airport trip with a "from" price needs a quote', () => {
    const staff = staffNewBooking(fromPrice, ORIGIN).text;
    expect(staff).toContain('New request · Quote needed:');
    expect(staff).toContain('Price: from ¥14,000 · Credit card');
    const receipt = reservationReceived(fromPrice).text;
    expect(receipt).toContain('Estimated from: ¥14,000 · Credit card');
    expect(receipt).toContain('email you to confirm it, with the final price.');
  });

  it('a waitlisted airport booking gets the waiting-list receipt and is never told a car is held', () => {
    const email = reservationReceived(komang);
    expect(email.subject).toBe("You're on the waiting list: GI-2611-0043");
    expect(email.text).toContain("YOU'RE ON THE WAITING LIST");
    expect(email.text).toContain('nothing is held for you yet');
    expect(email.text).not.toContain('A car is held');
  });

  it('a waitlisted car rental: both statuses for staff, the waiting-list receipt for the customer', () => {
    const waiting: EmailBooking = { ...stevanie, status: 'waitlisted' };
    const staff = staffNewBooking(waiting, ORIGIN).text;
    expect(staff).toContain('Waiting list · Quote needed: No Alphard 3.0 was free at that time');
    expect(staff).toContain('Price: To be quoted · Bank transfer');
    const receipt = reservationReceived(waiting);
    expect(receipt.subject).toContain('waiting list');
    expect(receipt.text).toContain('Price: Quoted by our staff · Bank transfer');
    expect(receipt.text).not.toContain('A car is held');
  });

  it('View Submission follows the environment', () => {
    expect(staffNewBooking(patricia, 'http://localhost:3000').html).toContain('href="http://localhost:3000/admin"');
  });

  it('customer emails link to WhatsApp, never to the admin', () => {
    for (const email of [reservationReceived(patricia), bookingConfirmed({ ...patricia, finalTotalJpy: 12000 })]) {
      expect(email.html).toContain('https://wa.me/817032580333');
      expect(email.html).not.toContain('/admin');
    }
  });
});

describe('customer emails never show who does the trip', () => {
  it('even when the booking passed in carries an assigned car, driver and partner', () => {
    const assigned = {
      ...patricia,
      status: 'confirmed' as const,
      finalTotalJpy: 12000,
      vehicle: { id: 'v', model: 'SecretModel', plateNumber: 'PLATE-1234' },
      driver: { id: 'd', fullName: 'Secret Driver', phone: '+81 90-1111-2222' },
      partner: { vehicle: 'Secret Limo Co.', driverName: 'Partner Driver', driverPhone: '+81 90-3333-4444' },
    };
    for (const email of [reservationReceived(assigned), bookingConfirmed(assigned)]) {
      for (const secret of ['SecretModel', 'PLATE-1234', 'Secret Driver', '1111-2222', 'Secret Limo', 'Partner Driver', '3333-4444']) {
        expect(email.text).not.toContain(secret);
        expect(email.html).not.toContain(secret);
      }
    }
  });
});

describe('what customers type is safe', () => {
  const hostile: EmailBooking = {
    ...patricia,
    passengerName: '<img src=x onerror=alert(1)>',
    address: '<script>alert(1)</script>, Tokyo',
    additionalRequests: '<a href="https://evil.example">click</a>',
    passengers: '"><b>2</b>',
  };

  it('is escaped in the HTML of every email', () => {
    const emails = [
      staffNewBooking(hostile, ORIGIN),
      reservationReceived(hostile),
      bookingConfirmed({ ...hostile, finalTotalJpy: 12000 }),
    ];
    for (const { html } of emails) {
      expect(html).not.toContain('<img');
      expect(html).not.toContain('<script');
      expect(html).not.toContain('<a href="https://evil');
      expect(html).not.toContain('"><b>');
    }
    expect(emails[0].html).toContain('&lt;script&gt;');
  });

  it('cannot add a header through the subject', () => {
    const rental: EmailBooking = { ...stevanie, address: 'Hotel\r\nBcc: victim@example.com, Tokyo' };
    const { subject } = staffNewBooking(rental, ORIGIN);
    expect(subject).not.toMatch(/[\r\n]/);
    expect(oneLine('a\r\n  b\nc')).toBe('a b c');
  });
});
