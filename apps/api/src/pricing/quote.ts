/**
 * Trip price calculation (design doc section 5.4). Pure: no database, no clock, no framework,
 * so every rule here is unit-tested in quote.spec.ts. PricingService loads the rows and calls it.
 *
 * subtotal = base fare + high season + vehicle surcharge + pickup-time surcharge + last-minute fee + add-ons
 *            + payment fee
 * price    = subtotal + 10% consumption tax (UAT feedback 4): every amount in the database is before tax.
 * High season (UAT feedback 4, item 9): in a period that is On, a line under the base fare adds the period's
 * percentage of the base fare alone. The route's fare and the other lines stay as they are; the tax covers it.
 * A NULL amount ("will be adjusted" / "please inquire") makes the whole quote "quote required".
 * A car rental (FT-4, "Others" trips) is always quoted by staff; only its extras are priced here, and
 * staff's quoted price already includes the tax.
 */

/** Japan's consumption tax, added to an airport trip's price. */
export const CONSUMPTION_TAX_PERCENT = 10;

/** `percent`% of an amount, fractions of a yen dropped. */
const percentOf = (amountJpy: number, percent: number) => Math.floor((amountJpy * percent) / 100);

/** The tax on a before-tax amount, fractions of a yen dropped. */
export const consumptionTax = (amountJpy: number) => percentOf(amountJpy, CONSUMPTION_TAX_PERCENT);

export interface QuoteLine {
  code: 'base-fare' | 'vehicle' | 'pickup-time' | 'lead-time' | 'add-on' | 'payment' | 'rental' | 'tax' | 'high-season';
  label: string;
  /** null = staff will quote this part. */
  amountJpy: number | null;
  /** Lower bound shown as "from ¥N" when amountJpy is null and one is known. */
  minAmountJpy?: number;
}

export interface Quote {
  currency: 'JPY';
  lines: QuoteLine[];
  /** The price, or when quoteRequired, the lowest it can be ("from ¥N"). */
  totalJpy: number;
  quoteRequired: boolean;
}

export interface QuoteInput {
  fare: { airportName: string; regionName: string; priceJpy: number | null; minPriceJpy: number | null };
  vehicle: { label: string; surchargeJpy: number | null };
  payment: { label: string; feeJpy: number };
  /** "HH:MM" or "HH:MM:SS", Tokyo local time. */
  pickupTime: string;
  hoursUntilPickup: number;
  timeSurcharges: { label: string; startsAt: string; endsAt: string; amountJpy: number }[];
  leadTimeSurcharges: { label: string; withinHours: number; amountJpy: number }[];
  addOns: { label: string; priceJpy: number; freeQuantity: number; quantity: number }[];
  /** The high-season period the pickup date falls in (see highSeasonOn), or null. */
  highSeason: { name: string; percent: number } | null;
}

/** A high-season period that is On. Dates are Tokyo calendar days ("YYYY-MM-DD"), both included. */
export interface HighSeason {
  name: string;
  percent: number;
  startsOn: string;
  endsOn: string;
}

/**
 * The period a pickup on this Tokyo date ("YYYY-MM-DD") falls in, or null. Periods that are On never
 * overlap (a database constraint), so at most one matches. The day the customer books doesn't matter.
 */
export function highSeasonOn(pickupDate: string, seasons: HighSeason[]): HighSeason | null {
  return seasons.find((season) => season.startsOn <= pickupDate && pickupDate <= season.endsOn) ?? null;
}

export interface RentalQuoteInput {
  /** The car category, e.g. "Alphard 4.0". */
  vehicleName: string;
  payment: QuoteInput['payment'];
  addOns: QuoteInput['addOns'];
}

/** Minutes since midnight for "HH:MM" or "HH:MM:SS". */
export function minutesOfDay(time: string): number {
  const [hours, minutes] = time.split(':').map(Number);
  return hours * 60 + minutes;
}

const hhmm = (minutes: number) =>
  `${String(Math.floor(minutes / 60)).padStart(2, '0')}:${String(minutes % 60).padStart(2, '0')}`;

/**
 * A window as the price sheet writes it, last minute inclusive: [23:00, 06:00) → "23:00–05:59".
 * Always derived from the times, so a label never contradicts the window it describes.
 */
export function windowText(startsAt: string, endsAt: string): string {
  const lastMinute = (minutesOfDay(endsAt) + 24 * 60 - 1) % (24 * 60);
  return `${hhmm(minutesOfDay(startsAt))}–${hhmm(lastMinute)}`;
}

/** Window is [startsAt, endsAt). endsAt earlier than startsAt means it wraps midnight (23:00–06:00). */
export function isInTimeWindow(time: string, startsAt: string, endsAt: string): boolean {
  const t = minutesOfDay(time);
  const start = minutesOfDay(startsAt);
  const end = minutesOfDay(endsAt);
  return start < end ? t >= start && t < end : t >= start || t < end;
}

/**
 * Why this car or payment method can't be chosen for a pickup at this time, or null if it can (UAT
 * feedback 4): on a late-night pickup there is no Standard car and no Cash on arrival.
 */
export function lateNightProblem(input: {
  /** "HH:MM", Tokyo local time. */
  pickupTime: string;
  lateNight: { startsAt: string; endsAt: string } | null;
  car: { name: string; allowsLateNight: boolean };
  payment: { label: string; kind: string };
}): string | null {
  const { pickupTime, lateNight, car, payment } = input;
  if (!lateNight || !isInTimeWindow(pickupTime, lateNight.startsAt, lateNight.endsAt)) return null;
  const when = `for late-night pickups (${windowText(lateNight.startsAt, lateNight.endsAt)})`;
  if (!car.allowsLateNight) return `${car.name} isn't available ${when}. Please choose another car.`;
  if (payment.kind === 'cash') return `${payment.label} isn't available ${when}. Please choose another payment method.`;
  return null;
}

export function calculateQuote(input: QuoteInput): Quote {
  const lines: QuoteLine[] = [];

  const { fare } = input;
  lines.push({
    code: 'base-fare',
    label: `Base fare · ${fare.airportName} ⇄ ${fare.regionName}`,
    amountJpy: fare.priceJpy,
    ...(fare.priceJpy === null && fare.minPriceJpy !== null ? { minAmountJpy: fare.minPriceJpy } : {}),
  });
  if (input.highSeason) lines.push(seasonLine(input.highSeason, fare));

  if (input.vehicle.surchargeJpy !== 0) {
    lines.push({ code: 'vehicle', label: input.vehicle.label, amountJpy: input.vehicle.surchargeJpy });
  }

  // Windows don't overlap (checked when they're edited), so at most one matches.
  const timeSurcharge = input.timeSurcharges.find((s) => isInTimeWindow(input.pickupTime, s.startsAt, s.endsAt));
  if (timeSurcharge) {
    lines.push({
      code: 'pickup-time',
      label: `${timeSurcharge.label} (${windowText(timeSurcharge.startsAt, timeSurcharge.endsAt)})`,
      amountJpy: timeSurcharge.amountJpy,
    });
  }

  // If several rules match (e.g. "within 24 h" and a stricter "within 3 h"), the most specific one wins.
  const leadTime = input.leadTimeSurcharges
    .filter((s) => input.hoursUntilPickup < s.withinHours)
    .sort((a, b) => a.withinHours - b.withinHours)[0];
  if (leadTime) {
    lines.push({ code: 'lead-time', label: leadTime.label, amountJpy: leadTime.amountJpy });
  }

  lines.push(...addOnLines(input.addOns), ...paymentLines(input.payment));
  lines.push(taxLine(lines));

  return withTotal(lines);
}

/**
 * A car rental for an "Others" trip: the rental itself is quoted by staff, so the quote is always
 * "quote required"; extras and the payment fee are priced as for an airport transfer. No tax or
 * high-season line: staff quote the final price, tax and season included. The label leaves out the rental
 * hours (UAT feedback 4): customers don't need them, and staff see them in Admin.
 */
export function calculateRentalQuote(input: RentalQuoteInput): Quote {
  const lines: QuoteLine[] = [
    { code: 'rental', label: `Car rental · ${input.vehicleName}`, amountJpy: null },
    ...addOnLines(input.addOns),
    ...paymentLines(input.payment),
  ];
  return withTotal(lines);
}

/** First free (freeQuantity), then priceJpy each: "Baby seat × 2 (1 included)". */
function addOnLines(addOns: QuoteInput['addOns']): QuoteLine[] {
  const lines: QuoteLine[] = [];
  for (const addOn of addOns) {
    if (addOn.quantity <= 0) continue;
    const charged = Math.max(addOn.quantity - addOn.freeQuantity, 0);
    const free = addOn.quantity - charged;
    const detail =
      addOn.quantity === 1
        ? free === 1
          ? ' (included)'
          : ''
        : ` × ${addOn.quantity}${free > 0 ? ` (${free} included)` : ''}`;
    lines.push({ code: 'add-on', label: `${addOn.label}${detail}`, amountJpy: charged * addOn.priceJpy });
  }
  return lines;
}

function paymentLines(payment: QuoteInput['payment']): QuoteLine[] {
  return payment.feeJpy > 0 ? [{ code: 'payment', label: `${payment.label} fee`, amountJpy: payment.feeJpy }] : [];
}

/**
 * The period's percentage of the route's base fare alone: surcharges, extras and fees don't count. When the
 * fare is quoted on request, this line is unknown too and shows the lowest it can be ("from ¥N").
 */
function seasonLine(season: { name: string; percent: number }, fare: QuoteInput['fare']): QuoteLine {
  const label = `${season.name} +${season.percent}%`;
  if (fare.priceJpy !== null) {
    return { code: 'high-season', label, amountJpy: percentOf(fare.priceJpy, season.percent) };
  }
  const minimum = fare.minPriceJpy === null ? 0 : percentOf(fare.minPriceJpy, season.percent);
  return { code: 'high-season', label, amountJpy: null, ...(minimum > 0 ? { minAmountJpy: minimum } : {}) };
}

/**
 * 10% of everything above it, the high season included. When part of the price is still to be quoted, the
 * tax is unknown too and, like the other lines, shows the lowest it can be ("from ¥N").
 */
function taxLine(lines: QuoteLine[]): QuoteLine {
  const label = `Tax ${CONSUMPTION_TAX_PERCENT}%`;
  const subtotal = lines.reduce((sum, line) => sum + (line.amountJpy ?? line.minAmountJpy ?? 0), 0);
  if (lines.every((line) => line.amountJpy !== null)) return { code: 'tax', label, amountJpy: consumptionTax(subtotal) };
  const minimum = consumptionTax(subtotal);
  return { code: 'tax', label, amountJpy: null, ...(minimum > 0 ? { minAmountJpy: minimum } : {}) };
}

function withTotal(lines: QuoteLine[]): Quote {
  const quoteRequired = lines.some((line) => line.amountJpy === null);
  const totalJpy = lines.reduce((sum, line) => sum + (line.amountJpy ?? line.minAmountJpy ?? 0), 0);
  return { currency: 'JPY', lines, totalJpy, quoteRequired };
}

const TOKYO_OFFSET = '+09:00'; // Japan has no daylight saving time.

/**
 * The instant of a Tokyo-local pickup date ("YYYY-MM-DD") and time ("HH:MM"), or null if either is
 * not a real calendar date / clock time (e.g. 2026-02-30 or 24:10).
 */
export function tokyoInstant(date: string, time: string): Date | null {
  if (!/^\d{4}-\d{2}-\d{2}$/.test(date) || !/^([01]\d|2[0-3]):[0-5]\d$/.test(time)) return null;
  const instant = new Date(`${date}T${time}:00${TOKYO_OFFSET}`);
  if (Number.isNaN(instant.getTime())) return null;
  // Reject dates JavaScript silently rolls over: 2026-02-30 would become 2026-03-02.
  const tokyoDate = new Date(instant.getTime() + 9 * 3_600_000).toISOString().slice(0, 10);
  return tokyoDate === date ? instant : null;
}
