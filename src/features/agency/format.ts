import { formatDate } from '@/features/community/format';

const LOCALE = 'en-GB';

/** "€ 1,250.00". Amounts arrive as decimal strings and are never summed across currencies. */
export const money = (amount: string | number, currency: string) =>
  new Intl.NumberFormat(LOCALE, { style: 'currency', currency, currencyDisplay: 'narrowSymbol' }).format(Number(amount));

export const dateRange = (start: string, end: string) => {
  const a = formatDate(start, true);
  const b = formatDate(end, true);
  return a === b ? a : `${a} – ${b}`;
};

/** How much of a running booking has passed, 0–1. */
export const progress = (start: string, end: string, now = Date.now()) => {
  const s = new Date(start).getTime();
  const e = new Date(end).getTime();
  return Math.min(1, Math.max(0, (now - s) / (e - s)));
};

/** <input type="datetime-local"> value → ISO string in UTC (the browser's own zone is applied). */
export const localToIso = (value: string) => (value ? new Date(value).toISOString() : '');

/** "2026-05" → "May". */
export const monthLabel = (month: string, withYear = false) =>
  new Intl.DateTimeFormat(LOCALE, { month: 'short', year: withYear ? 'numeric' : undefined, timeZone: 'UTC' }).format(
    new Date(`${month}-01T00:00:00Z`),
  );

/** A calendar day (YYYY-MM-DD) in the browser's zone. */
export const isoDay = (d: Date) =>
  `${d.getFullYear()}-${String(d.getMonth() + 1).padStart(2, '0')}-${String(d.getDate()).padStart(2, '0')}`;
