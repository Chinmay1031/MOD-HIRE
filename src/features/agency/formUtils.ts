/** Helpers shared by the agency management forms (see components/forms.tsx). */
import type { Choice } from '@/features/community/types';
import { ApiError } from '@/features/registration/api';
import { countryOptions, DEFAULT_OPTIONS } from '@/features/registration/options';
import { localToIso } from './format';

export const COUNTRY_CHOICES: Choice[] = countryOptions(DEFAULT_OPTIONS.country_codes);

export const errorText = (err: unknown) =>
  err instanceof ApiError ? Object.values(err.fields)[0] || err.message : 'Something went wrong. Try again.';

/** ISO date-time → value for <input type="datetime-local"> in the browser's zone. */
export function isoToLocal(iso: string | null | undefined) {
  if (!iso) return '';
  const d = new Date(iso);
  const pad = (n: number) => String(n).padStart(2, '0');
  return `${d.getFullYear()}-${pad(d.getMonth() + 1)}-${pad(d.getDate())}T${pad(d.getHours())}:${pad(d.getMinutes())}`;
}

export type FieldKind = 'text' | 'textarea' | 'email' | 'url' | 'datetime' | 'date' | 'number' | 'select' | 'multi';

export interface FieldSpec {
  name: string;
  label: string;
  kind: FieldKind;
  options?: Choice[];
  required?: boolean;
  wide?: boolean;
  max?: number;
  /** For selects: an empty first option with this label. */
  blank?: string;
  hint?: string;
}

export type FormValues = Record<string, string | string[]>;

/** Record → form values (dates to local inputs, null to ''). */
export function toValues(fields: FieldSpec[], record?: Record<string, unknown> | null): FormValues {
  const values: FormValues = {};
  for (const f of fields) {
    const raw = record?.[f.name];
    if (f.kind === 'multi') values[f.name] = Array.isArray(raw) ? raw.map(String) : [];
    else if (f.kind === 'datetime') values[f.name] = isoToLocal(raw as string | null);
    else if (raw === null || raw === undefined) values[f.name] = f.kind === 'select' && !f.blank && f.options?.length ? f.options[0].value : '';
    else values[f.name] = String(raw);
  }
  return values;
}

/** Form values → API body (local times to ISO, empty optional values to null). */
export function toBody(fields: FieldSpec[], values: FormValues): Record<string, unknown> {
  const body: Record<string, unknown> = {};
  for (const f of fields) {
    const v = values[f.name];
    if (v === undefined) continue; // a field added after the form opened, left untouched
    if (f.kind === 'multi') body[f.name] = v;
    else if (f.kind === 'datetime') body[f.name] = v ? localToIso(v as string) : null;
    else if (f.kind === 'date' || f.kind === 'number' || (f.kind === 'select' && f.blank !== undefined))
      body[f.name] = (v as string) === '' ? null : v;
    else body[f.name] = typeof v === 'string' ? v.trim() : v;
  }
  return body;
}

/** Runs an action, reports its error, then refreshes. */
export function useAction(onError: (message: string | null) => void) {
  return async (action: () => Promise<unknown>, after?: () => void) => {
    onError(null);
    try {
      await action();
      after?.();
    } catch (err) {
      onError(errorText(err));
    }
  };
}

export const labelOf = (choices: Choice[] | undefined, value: string) => choices?.find((c) => c.value === value)?.label ?? value;
