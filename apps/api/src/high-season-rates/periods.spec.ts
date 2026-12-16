import { describe, expect, it } from 'vitest';
import { dateText, isCalendarDate, overlapMessage, periodDatesProblem } from './periods.js';

describe('isCalendarDate', () => {
  it.each(['2026-12-18', '2027-01-08', '2028-02-29'])('accepts %s', (value) => {
    expect(isCalendarDate(value)).toBe(true);
  });

  it.each(['2027-02-29', '2027-02-30', '2026-13-01', '2026-12-32', '18-12-2026', '2026-12-1', ''])(
    'rejects %s',
    (value) => {
      expect(isCalendarDate(value)).toBe(false);
    },
  );
});

describe('periodDatesProblem', () => {
  it('accepts a period of several days, and of one day', () => {
    expect(periodDatesProblem('2026-12-18', '2027-01-08')).toBeNull();
    expect(periodDatesProblem('2027-05-03', '2027-05-03')).toBeNull();
  });

  it('refuses an end before the start', () => {
    expect(periodDatesProblem('2027-01-08', '2026-12-18')).toBe("The end date can't be before the start date");
  });

  it('refuses dates that are not on the calendar', () => {
    expect(periodDatesProblem('2027-02-30', '2027-03-05')).toBe('The start date is not a real calendar date');
    expect(periodDatesProblem('2027-02-01', '2027-02-30')).toBe('The end date is not a real calendar date');
  });
});

describe('overlapMessage', () => {
  it('names the period already there and its dates', () => {
    expect(dateText('2027-01-08')).toBe('8 Jan 2027');
    expect(overlapMessage({ name: 'New Year high season', startsOn: '2026-12-18', endsOn: '2027-01-08' })).toBe(
      'These dates overlap "New Year high season" (18 Dec 2026 – 8 Jan 2027), which is On. ' +
        'Change the dates, or turn that period off first.',
    );
  });
});
