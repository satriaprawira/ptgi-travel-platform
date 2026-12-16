/**
 * Rules for high-season periods (UAT feedback 4, item 9). Pure, so periods.spec.ts covers them.
 * Dates are Tokyo calendar days, "YYYY-MM-DD", start and end both included.
 */

export const DATE = /^\d{4}-\d{2}-\d{2}$/;

const MONTHS = ['Jan', 'Feb', 'Mar', 'Apr', 'May', 'Jun', 'Jul', 'Aug', 'Sep', 'Oct', 'Nov', 'Dec'];

/** True for a real calendar day such as 2027-02-28; false for 2027-02-30, which JavaScript would roll over. */
export function isCalendarDate(value: string): boolean {
  if (!DATE.test(value)) return false;
  const date = new Date(`${value}T00:00:00Z`);
  return !Number.isNaN(date.getTime()) && date.toISOString().slice(0, 10) === value;
}

/** "18 Dec 2026" for "2026-12-18". */
export function dateText(value: string): string {
  const [year, month, day] = value.split('-').map(Number);
  return `${day} ${MONTHS[month - 1]} ${year}`;
}

/** Why these dates can't make a period, or null when they can. */
export function periodDatesProblem(startsOn: string, endsOn: string): string | null {
  if (!isCalendarDate(startsOn)) return 'The start date is not a real calendar date';
  if (!isCalendarDate(endsOn)) return 'The end date is not a real calendar date';
  if (endsOn < startsOn) return "The end date can't be before the start date";
  return null;
}

/** Two periods that are On can't share a day: this names the one already there. */
export function overlapMessage(other: { name: string; startsOn: string; endsOn: string }): string {
  return (
    `These dates overlap "${other.name}" (${dateText(other.startsOn)} – ${dateText(other.endsOn)}), which is On. ` +
    'Change the dates, or turn that period off first.'
  );
}
