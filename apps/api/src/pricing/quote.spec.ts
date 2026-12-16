import { describe, expect, it } from 'vitest';
import {
  calculateQuote,
  calculateRentalQuote,
  consumptionTax,
  highSeasonOn,
  isInTimeWindow,
  lateNightProblem,
  tokyoInstant,
  windowText,
  type HighSeason,
  type QuoteInput,
  type RentalQuoteInput,
} from './quote.js';

// Seed data from the staff price sheets (database/migrations/*seed-pricing.sql).
const TIME_SURCHARGES = [
  { label: 'Night time pickup', startsAt: '22:00:00', endsAt: '23:00:00', amountJpy: 2000 },
  { label: 'Late night pickup', startsAt: '23:00:00', endsAt: '06:00:00', amountJpy: 4000 },
  { label: 'Early morning pickup', startsAt: '06:00:00', endsAt: '07:00:00', amountJpy: 2000 },
];
const LAST_MINUTE = [{ label: 'Booking on arrival / last-minute booking', withinHours: 24, amountJpy: 1000 }];

function input(overrides: Partial<QuoteInput> = {}): QuoteInput {
  return {
    fare: { airportName: 'Haneda Airport', regionName: 'Shibuya', priceJpy: 11000, minPriceJpy: null },
    vehicle: { label: 'Standard car', surchargeJpy: 0 },
    payment: { label: 'Credit card', feeJpy: 0 },
    pickupTime: '14:30',
    hoursUntilPickup: 72,
    timeSurcharges: TIME_SURCHARGES,
    leadTimeSurcharges: LAST_MINUTE,
    addOns: [],
    highSeason: null,
    ...overrides,
  };
}

// The period seeded by the create-high-season-rates migration.
const NEW_YEAR = { name: 'New Year high season', percent: 20 };

describe('calculateQuote', () => {
  it('prices a plain daytime Standard-car trip at the base fare plus 10% consumption tax', () => {
    const quote = calculateQuote(input());
    expect(quote).toEqual({
      currency: 'JPY',
      lines: [
        { code: 'base-fare', label: 'Base fare · Haneda Airport ⇄ Shibuya', amountJpy: 11000 },
        { code: 'tax', label: 'Tax 10%', amountJpy: 1100 },
      ],
      totalJpy: 12100,
      quoteRequired: false,
    });
  });

  it('adds every surcharge from the price sheet', () => {
    const quote = calculateQuote(
      input({
        vehicle: { label: 'Grand Cabin (outside 23 wards)', surchargeJpy: 5000 },
        payment: { label: 'Cash on arrival', feeJpy: 1000 },
        pickupTime: '23:30',
        hoursUntilPickup: 5,
        addOns: [
          { label: 'Baby seat', priceJpy: 1000, freeQuantity: 1, quantity: 3 },
          { label: 'Wheelchair', priceJpy: 2500, freeQuantity: 0, quantity: 1 },
        ],
      }),
    );
    expect(quote.lines.map((l) => [l.code, l.label, l.amountJpy])).toEqual([
      ['base-fare', 'Base fare · Haneda Airport ⇄ Shibuya', 11000],
      ['vehicle', 'Grand Cabin (outside 23 wards)', 5000],
      ['pickup-time', 'Late night pickup (23:00–05:59)', 4000],
      ['lead-time', 'Booking on arrival / last-minute booking', 1000],
      ['add-on', 'Baby seat × 3 (1 included)', 2000],
      ['add-on', 'Wheelchair', 2500],
      ['payment', 'Cash on arrival fee', 1000],
      ['tax', 'Tax 10%', 2650],
    ]);
    expect(quote.totalJpy).toBe(29150);
    expect(quote.quoteRequired).toBe(false);
  });

  it('taxes the whole subtotal and drops fractions of a yen', () => {
    const quote = calculateQuote(input({ fare: { airportName: 'Haneda Airport', regionName: 'Shibuya', priceJpy: 11055, minPriceJpy: null } }));
    expect(quote.lines.at(-1)).toEqual({ code: 'tax', label: 'Tax 10%', amountJpy: 1105 });
    expect(quote.totalJpy).toBe(12160);
    expect(consumptionTax(99)).toBe(9);
  });

  it('includes the first baby seat for free', () => {
    const quote = calculateQuote(input({ addOns: [{ label: 'Baby seat', priceJpy: 1000, freeQuantity: 1, quantity: 1 }] }));
    expect(quote.lines[1]).toEqual({ code: 'add-on', label: 'Baby seat (included)', amountJpy: 0 });
    expect(quote.totalJpy).toBe(12100);
  });

  it('skips add-ons with quantity 0', () => {
    const quote = calculateQuote(input({ addOns: [{ label: 'Wheelchair', priceJpy: 2500, freeQuantity: 0, quantity: 0 }] }));
    expect(quote.lines.map((l) => l.code)).toEqual(['base-fare', 'tax']);
  });

  it('charges the last-minute fee strictly under 24 hours before pickup', () => {
    expect(calculateQuote(input({ hoursUntilPickup: 23.99 })).totalJpy).toBe(13200);
    expect(calculateQuote(input({ hoursUntilPickup: 24 })).totalJpy).toBe(12100);
  });

  it('applies the most specific lead-time rule when several match', () => {
    const rules = [...LAST_MINUTE, { label: 'Within 3 hours', withinHours: 3, amountJpy: 3000 }];
    const quote = calculateQuote(input({ hoursUntilPickup: 2, leadTimeSurcharges: rules }));
    expect(quote.lines.find((l) => l.code === 'lead-time')?.label).toBe('Within 3 hours');
  });

  it('marks "will be adjusted" fares as quote required, priced from the minimum', () => {
    const quote = calculateQuote(
      input({
        fare: { airportName: 'Narita Airport', regionName: 'Other area', priceJpy: null, minPriceJpy: 23000 },
        vehicle: { label: 'Medium car', surchargeJpy: 1000 },
      }),
    );
    expect(quote.lines[0]).toMatchObject({ amountJpy: null, minAmountJpy: 23000 });
    expect(quote.lines.at(-1)).toEqual({ code: 'tax', label: 'Tax 10%', amountJpy: null, minAmountJpy: 2400 });
    expect(quote.quoteRequired).toBe(true);
    expect(quote.totalJpy).toBe(26400);
  });

  it('marks "please inquire" vehicles (Bus) as quote required', () => {
    const quote = calculateQuote(input({ vehicle: { label: 'Bus (please inquire)', surchargeJpy: null } }));
    expect(quote.lines[1]).toEqual({ code: 'vehicle', label: 'Bus (please inquire)', amountJpy: null });
    expect(quote.lines[2]).toEqual({ code: 'tax', label: 'Tax 10%', amountJpy: null, minAmountJpy: 1100 });
    expect(quote.quoteRequired).toBe(true);
    expect(quote.totalJpy).toBe(12100);
  });

  it('gives the tax no minimum when nothing of the price is known yet', () => {
    const quote = calculateQuote(
      input({ fare: { airportName: 'Narita Airport', regionName: 'Other area', priceJpy: null, minPriceJpy: null } }),
    );
    expect(quote.lines.at(-1)).toEqual({ code: 'tax', label: 'Tax 10%', amountJpy: null });
    expect(quote.totalJpy).toBe(0);
  });
});

describe('calculateQuote in a high-season period (UAT feedback 4, item 9)', () => {
  it('adds the percentage of the base fare under it, then taxes both', () => {
    const quote = calculateQuote(input({ highSeason: NEW_YEAR }));
    expect(quote.lines).toEqual([
      { code: 'base-fare', label: 'Base fare · Haneda Airport ⇄ Shibuya', amountJpy: 11000 },
      { code: 'high-season', label: 'New Year high season +20%', amountJpy: 2200 },
      { code: 'tax', label: 'Tax 10%', amountJpy: 1320 }, // 10% of 13,200
    ]);
    expect(quote.totalJpy).toBe(14520);
    expect(quote.quoteRequired).toBe(false);
  });

  it('takes the percentage of the base fare alone, leaving the surcharges as they are', () => {
    const trip = {
      vehicle: { label: 'Grand Cabin (outside 23 wards)', surchargeJpy: 5000 },
      payment: { label: 'Credit card', feeJpy: 0 },
      pickupTime: '22:30',
      hoursUntilPickup: 5,
      addOns: [{ label: 'Baby seat', priceJpy: 1000, freeQuantity: 1, quantity: 2 }],
    };
    const normal = calculateQuote(input(trip));
    const season = calculateQuote(input({ ...trip, highSeason: NEW_YEAR }));
    const withoutSeasonOrTax = (lines: typeof normal.lines) =>
      lines.filter((line) => line.code !== 'high-season' && line.code !== 'tax');
    expect(withoutSeasonOrTax(season.lines)).toEqual(withoutSeasonOrTax(normal.lines));
    // 20% of the 11,000 fare only; 11,000 + 2,200 + 5,000 + 2,000 + 1,000 + 1,000 = 22,200, taxed 2,220.
    expect(season.lines[1]).toEqual({ code: 'high-season', label: 'New Year high season +20%', amountJpy: 2200 });
    expect(season.lines.at(-1)).toEqual({ code: 'tax', label: 'Tax 10%', amountJpy: 2220 });
    expect(season.totalJpy).toBe(24420);
    expect(normal.totalJpy).toBe(22000);
  });

  it('drops fractions of a yen', () => {
    const quote = calculateQuote(
      input({
        fare: { airportName: 'Haneda Airport', regionName: 'Shibuya', priceJpy: 11055, minPriceJpy: null },
        highSeason: { name: 'Golden Week', percent: 15 },
      }),
    );
    // 15% of 11,055 = 1,658.25; tax on 12,713 = 1,271.3.
    expect(quote.lines[1]).toEqual({ code: 'high-season', label: 'Golden Week +15%', amountJpy: 1658 });
    expect(quote.lines.at(-1)).toEqual({ code: 'tax', label: 'Tax 10%', amountJpy: 1271 });
    expect(quote.totalJpy).toBe(13984);
  });

  it('shows "from" on a quote-on-request fare, from its "from" price', () => {
    const quote = calculateQuote(
      input({
        fare: { airportName: 'Narita Airport', regionName: 'Other area', priceJpy: null, minPriceJpy: 23000 },
        vehicle: { label: 'Medium car', surchargeJpy: 1000 },
        highSeason: NEW_YEAR,
      }),
    );
    expect(quote.lines[1]).toEqual({
      code: 'high-season',
      label: 'New Year high season +20%',
      amountJpy: null,
      minAmountJpy: 4600, // 20% of 23,000; the Medium car's 1,000 doesn't count
    });
    expect(quote.lines.at(-1)).toEqual({ code: 'tax', label: 'Tax 10%', amountJpy: null, minAmountJpy: 2860 });
    expect(quote.quoteRequired).toBe(true);
    expect(quote.totalJpy).toBe(31460);
  });

  it('prices the season when only another part is quoted on request', () => {
    const quote = calculateQuote(
      input({ vehicle: { label: 'Bus (please inquire)', surchargeJpy: null }, highSeason: NEW_YEAR }),
    );
    expect(quote.lines[1]).toEqual({ code: 'high-season', label: 'New Year high season +20%', amountJpy: 2200 });
    expect(quote.lines.at(-1)).toEqual({ code: 'tax', label: 'Tax 10%', amountJpy: null, minAmountJpy: 1320 });
    expect(quote.quoteRequired).toBe(true);
    expect(quote.totalJpy).toBe(14520);
  });

  it('gives the season no minimum when the fare has no "from" price', () => {
    const quote = calculateQuote(
      input({
        fare: { airportName: 'Narita Airport', regionName: 'Other area', priceJpy: null, minPriceJpy: null },
        highSeason: NEW_YEAR,
      }),
    );
    expect(quote.lines[1]).toEqual({ code: 'high-season', label: 'New Year high season +20%', amountJpy: null });
    expect(quote.totalJpy).toBe(0);
  });
});

describe('highSeasonOn', () => {
  const seasons: HighSeason[] = [
    { name: 'New Year high season', percent: 20, startsOn: '2026-12-18', endsOn: '2027-01-08' },
    { name: 'Golden Week', percent: 15, startsOn: '2027-04-29', endsOn: '2027-05-05' },
  ];

  it.each([
    ['2026-12-17', null],
    ['2026-12-18', 'New Year high season'],
    ['2026-12-31', 'New Year high season'],
    ['2027-01-01', 'New Year high season'],
    ['2027-01-08', 'New Year high season'],
    ['2027-01-09', null],
    ['2027-04-29', 'Golden Week'],
    ['2027-05-06', null],
  ])('a pickup on %s is in %s', (date, name) => {
    expect(highSeasonOn(date, seasons)?.name ?? null).toBe(name);
  });

  it('finds nothing when no period is On', () => {
    expect(highSeasonOn('2026-12-25', [])).toBeNull();
  });
});

describe('isInTimeWindow', () => {
  const cases: [string, string | null][] = [
    ['05:59', 'Late night'],
    ['06:00', 'Early morning'],
    ['06:59', 'Early morning'],
    ['07:00', null],
    ['21:59', null],
    ['22:00', 'Night time'],
    ['22:59', 'Night time'],
    ['23:00', 'Late night'],
    ['00:00', 'Late night'],
  ];
  it.each(cases)('%s → %s', (time, expected) => {
    const match = TIME_SURCHARGES.find((s) => isInTimeWindow(time, s.startsAt, s.endsAt));
    expect(match?.label.split(' pickup')[0] ?? null).toBe(expected);
  });
});

describe('lateNightProblem', () => {
  const lateNight = { startsAt: '23:00', endsAt: '06:00' };
  const standard = { name: 'Standard car', allowsLateNight: false };
  const medium = { name: 'Medium Car', allowsLateNight: true };
  const cash = { label: 'Cash on arrival', kind: 'cash' };
  const card = { label: 'Credit card', kind: 'card' };

  it.each(['23:00', '00:00', '05:59'])('refuses a Standard car and cash at %s', (pickupTime) => {
    expect(lateNightProblem({ pickupTime, lateNight, car: standard, payment: card })).toBe(
      "Standard car isn't available for late-night pickups (23:00–05:59). Please choose another car.",
    );
    expect(lateNightProblem({ pickupTime, lateNight, car: medium, payment: cash })).toBe(
      "Cash on arrival isn't available for late-night pickups (23:00–05:59). Please choose another payment method.",
    );
    expect(lateNightProblem({ pickupTime, lateNight, car: medium, payment: card })).toBeNull();
  });

  it.each(['22:59', '06:00', '14:30'])('allows both, also together, at %s', (pickupTime) => {
    expect(lateNightProblem({ pickupTime, lateNight, car: standard, payment: cash })).toBeNull();
  });

  it('follows the hours staff set, and stops while the band is switched off', () => {
    const moved = { startsAt: '22:00', endsAt: '05:00' };
    expect(lateNightProblem({ pickupTime: '22:30', lateNight: moved, car: standard, payment: card })).toContain('(22:00–04:59)');
    expect(lateNightProblem({ pickupTime: '05:30', lateNight: moved, car: standard, payment: cash })).toBeNull();
    expect(lateNightProblem({ pickupTime: '23:30', lateNight: null, car: standard, payment: cash })).toBeNull();
  });
});

describe('windowText', () => {
  it.each([
    ['22:00', '23:00', '22:00–22:59'],
    ['23:00', '06:00', '23:00–05:59'],
    ['22:30:00', '00:00:00', '22:30–23:59'], // pg's HH:MM:SS; ending at midnight
    ['00:00', '00:30', '00:00–00:29'],
  ])('[%s, %s) → %s', (startsAt, endsAt, expected) => {
    expect(windowText(startsAt, endsAt)).toBe(expected);
  });

  it('follows the window when staff move it, so the label can never go stale', () => {
    const moved = [{ ...TIME_SURCHARGES[1], startsAt: '22:30', endsAt: '05:00' }];
    const quote = calculateQuote(input({ pickupTime: '22:45', timeSurcharges: moved }));
    expect(quote.lines[1].label).toBe('Late night pickup (22:30–04:59)');
  });
});

describe('tokyoInstant', () => {
  it('reads the date and time as Tokyo local time (UTC+9)', () => {
    expect(tokyoInstant('2026-10-01', '08:00')?.toISOString()).toBe('2026-09-30T23:00:00.000Z');
  });

  it.each([
    ['2026-02-30', '10:00'],
    ['2026-13-01', '10:00'],
    ['2026-10-01', '24:00'],
    ['2026-10-01', '9:00'],
    ['01-10-2026', '10:00'],
  ])('rejects %s %s', (date, time) => {
    expect(tokyoInstant(date, time)).toBeNull();
  });
});

describe('calculateRentalQuote (FT-4, "Others" trips)', () => {
  const rental = (overrides: Partial<RentalQuoteInput> = {}) =>
    calculateRentalQuote({
      vehicleName: 'Alphard 4.0',
      payment: { label: 'Credit card', feeJpy: 0 },
      addOns: [],
      ...overrides,
    });

  it('is always quoted by staff: the rental line has no amount and no hours, and no tax or season line', () => {
    const quote = rental();
    expect(quote.quoteRequired).toBe(true);
    expect(quote.lines).toEqual([{ code: 'rental', label: 'Car rental · Alphard 4.0', amountJpy: null }]);
    expect(quote.totalJpy).toBe(0);
  });

  it('prices extras and the payment fee as for airport trips', () => {
    const quote = rental({
      payment: { label: 'Cash on arrival', feeJpy: 1000 },
      addOns: [{ label: 'Baby seat', priceJpy: 1000, freeQuantity: 1, quantity: 2 }],
    });
    expect(quote.lines.slice(1)).toEqual([
      { code: 'add-on', label: 'Baby seat × 2 (1 included)', amountJpy: 1000 },
      { code: 'payment', label: 'Cash on arrival fee', amountJpy: 1000 },
    ]);
    expect(quote.totalJpy).toBe(2000);
    expect(quote.quoteRequired).toBe(true);
  });
});
