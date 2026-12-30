const DATE_ONLY = /^(\d{4})(?:-(\d{2})(?:-(\d{2}))?)?$/;

/**
 * Reads a date. A text without a time, such as `'2024-01-05'`, is midnight in the local time zone:
 * `new Date()` would read it as UTC, which is the day before for a visitor west of it.
 */
export function toDate(value: Date | string | number): Date {
  if (value instanceof Date) {
    return value;
  }
  const dateOnly = typeof value === 'string' ? DATE_ONLY.exec(value) : null;
  if (!dateOnly) {
    return new Date(value);
  }
  const [, year, month = '01', day = '01'] = dateOnly;
  return new Date(`${year}-${month}-${day}T00:00`);
}
