import type { PaymentMethod } from "./reservation";

/** 12000 → "¥12,000" */
export const yen = (amount: number) => `¥${amount.toLocaleString("en-US")}`;

/**
 * A pickup-time window as customers see it, last minute inclusive: [23:00, 06:00) → "23:00–05:59".
 * Same rule as windowText in apps/api/src/pricing/quote.ts.
 */
export function windowText(startsAt: string, endsAt: string): string {
  const minutes = (t: string) => Number(t.slice(0, 2)) * 60 + Number(t.slice(3, 5));
  const hhmm = (m: number) => `${String(Math.floor(m / 60)).padStart(2, "0")}:${String(m % 60).padStart(2, "0")}`;
  return `${hhmm(minutes(startsAt))}–${hhmm((minutes(endsAt) + 24 * 60 - 1) % (24 * 60))}`;
}

const MONTHS = ["Jan", "Feb", "Mar", "Apr", "May", "Jun", "Jul", "Aug", "Sep", "Oct", "Nov", "Dec"];

/** "2026-10-16", "14:30" → "16 Oct · 14:30". The inputs are already Tokyo time, so nothing is converted. */
export function tripDateTime(date: string, time: string): string {
  const [, month, day] = date.split("-").map(Number);
  return `${day} ${MONTHS[month - 1]} · ${time}`;
}

/** "2026-12-18" → "18 Dec 2026". The date is a Tokyo calendar day, so nothing is converted. */
export function calendarDate(date: string): string {
  const [year, month, day] = date.split("-").map(Number);
  return `${day} ${MONTHS[month - 1]} ${year}`;
}

const MONTHS_LONG = [
  "January",
  "February",
  "March",
  "April",
  "May",
  "June",
  "July",
  "August",
  "September",
  "October",
  "November",
  "December",
];

/** "2026-12-18" → "December 18, 2026", as the client writes dates in notices. Nothing is converted. */
export function longDate(date: string): string {
  const [year, month, day] = date.split("-").map(Number);
  return `${MONTHS_LONG[month - 1]} ${day}, ${year}`;
}

/** The first part of an address: "Shibuya Stream Hotel, 3-21-3 Shibuya" → "Shibuya Stream Hotel". */
export const placeName = (address: string) => address.split(",")[0].trim();

/** "Haneda Airport → Shibuya", or for a car rental "Shibuya Stream Hotel → Hakone Yumoto". */
export function bookingRoute(booking: {
  tripType: "airport" | "other";
  direction: "from_airport" | "to_airport" | null;
  airport: { name: string } | null;
  regionName: string | null;
  address: string;
  dropoffAddress: string | null;
}): string {
  if (booking.tripType === "other") return `${placeName(booking.address)} → ${placeName(booking.dropoffAddress ?? "")}`;
  return booking.direction === "from_airport"
    ? `${booking.airport?.name} → ${booking.regionName}`
    : `${booking.regionName} → ${booking.airport?.name}`;
}

/** Vehicle card badge: "+¥3,000", "Please inquire", or nothing for no surcharge. */
export function surchargeBadge(surchargeJpy: number | null): string | null {
  if (surchargeJpy === null) return "Please inquire";
  return surchargeJpy > 0 ? `+${yen(surchargeJpy)}` : null;
}

/**
 * "Credit card (Square)", "Cash on arrival", "Bank transfer (MUFJ / Japan Post)". A fee isn't named here
 * (UAT feedback 4): it shows as its own line in the price once the method is chosen.
 */
export function paymentLabel(method: PaymentMethod): string {
  return method.description ? `${method.label} (${method.description})` : method.label;
}
