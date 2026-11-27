import { countryOptions, DEFAULT_OPTIONS, labelFor } from '@/features/registration/options';
import type { Budget, JobFilters } from './types';

const COUNTRIES = countryOptions(DEFAULT_OPTIONS.country_codes);
const LOCALE = 'en-GB';

export const countryName = (code: string) => (code ? labelFor(COUNTRIES, code) || code : '');

export function place({ city, country, is_remote, is_online }: { city: string; country: string; is_remote?: boolean; is_online?: boolean }) {
  const where = [city, countryName(country)].filter(Boolean).join(', ');
  if (is_online) return where ? `Online · ${where}` : 'Online';
  if (is_remote) return where ? `Remote · ${where}` : 'Remote';
  return where;
}

/** Dates are stored in UTC and shown in the visitor's own time zone. */
export const formatDate = (iso: string, withYear = false) =>
  new Intl.DateTimeFormat(LOCALE, { day: 'numeric', month: 'short', year: withYear ? 'numeric' : undefined }).format(new Date(iso));

export const formatDateTime = (iso: string) =>
  new Intl.DateTimeFormat(LOCALE, { weekday: 'short', day: 'numeric', month: 'short', hour: '2-digit', minute: '2-digit' }).format(
    new Date(iso),
  );

export const formatTime = (iso: string) =>
  new Intl.DateTimeFormat(LOCALE, { hour: '2-digit', minute: '2-digit' }).format(new Date(iso));

/** A plain calendar date (YYYY-MM-DD) without time-zone shifting. */
export const formatDay = (day: string) =>
  new Intl.DateTimeFormat(LOCALE, { day: 'numeric', month: 'short', year: 'numeric', timeZone: 'UTC' }).format(
    new Date(`${day}T00:00:00Z`),
  );

/** "Closes in 5 h", "Closes in 3 days", "Closes 12 Nov". */
export function closesIn(deadline: string, now = Date.now()) {
  const hours = (new Date(deadline).getTime() - now) / 3_600_000;
  if (hours <= 0) return 'Applications closed';
  if (hours < 1) return 'Closes within the hour';
  if (hours < 48) return `Closes in ${Math.floor(hours)} h`;
  if (hours < 24 * 14) return `Closes in ${Math.floor(hours / 24)} days`;
  return `Closes ${formatDate(deadline)}`;
}

const UNIT: Record<Budget['unit'], string> = { total: '', day: ' / day', hour: ' / hour' };

export function formatBudget(budget: Budget) {
  const amount = new Intl.NumberFormat(LOCALE, {
    style: 'currency',
    currency: budget.currency,
    maximumFractionDigits: Number(budget.amount) % 1 ? 2 : 0,
  }).format(Number(budget.amount));
  return `${amount}${UNIT[budget.unit]}`;
}

export const EMPTY_FILTERS: JobFilters = { category: '', job_type: '', location: '', deadline: '', min_budget: '' };

export function filtersFrom(params: URLSearchParams): JobFilters {
  const deadline = params.get('deadline') ?? '';
  return {
    category: params.get('category') ?? '',
    job_type: params.get('job_type') ?? '',
    location: params.get('location') ?? '',
    deadline: deadline === 'last_minute' || deadline === 'new' ? deadline : '',
    min_budget: params.get('min_budget') ?? '',
  };
}

export function filtersToParams(filters: JobFilters) {
  const params = new URLSearchParams();
  for (const [key, value] of Object.entries(filters)) if (value) params.set(key, value);
  return params;
}
