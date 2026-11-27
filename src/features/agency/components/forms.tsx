/**
 * Shared form pieces for the agency management pages: one configurable form
 * for creating and editing records, so every page validates, converts dates
 * and shows server errors the same way.
 */
import { useState, type FormEvent, type ReactNode } from 'react';
import { ApiError } from '@/features/registration/api';
import { errorText, toBody, toValues, type FieldSpec, type FormValues } from '../formUtils';
import styles from '../Agency.module.css';

/** Create or edit one record. Server field errors appear under their fields. */
export function RecordForm({
  fields,
  initial,
  submitLabel,
  onSubmit,
  onCancel,
  label,
  editing = false,
}: {
  fields: FieldSpec[];
  /** Starting values: the record when editing, defaults when creating. */
  initial?: Record<string, unknown> | null;
  /** Editing an existing record: keep the values after saving. */
  editing?: boolean;
  submitLabel: string;
  onSubmit: (body: Record<string, unknown>) => Promise<unknown>;
  onCancel?: () => void;
  label: string;
}) {
  const [values, setValues] = useState<FormValues>(() => toValues(fields, initial));
  const [errors, setErrors] = useState<Record<string, string>>({});
  const [error, setError] = useState<string | null>(null);
  const [busy, setBusy] = useState(false);

  async function submit(e: FormEvent) {
    e.preventDefault();
    setBusy(true);
    setErrors({});
    setError(null);
    try {
      await onSubmit(toBody(fields, values));
      if (!editing) setValues(toValues(fields, initial));
    } catch (err) {
      if (err instanceof ApiError && Object.keys(err.fields).length) {
        const known = Object.fromEntries(Object.entries(err.fields).filter(([k]) => fields.some((f) => f.name === k)));
        setErrors(known);
        const other = Object.entries(err.fields).find(([k]) => !(k in known));
        setError(other ? other[1] : Object.keys(known).length ? null : err.message);
      } else setError(errorText(err));
    } finally {
      setBusy(false);
    }
  }

  const set = (name: string, value: string | string[]) => setValues((v) => ({ ...v, [name]: value }));

  return (
    <form className={styles.form} onSubmit={submit} aria-label={label} noValidate>
      {error && (
        <p className={`${styles.wide} ${styles.formError}`} role="alert">
          {error}
        </p>
      )}
      {fields.map((f) => (
        <Field
          key={f.name}
          spec={f}
          value={values[f.name] ?? (f.kind === 'multi' ? [] : '')}
          error={errors[f.name]}
          onChange={(v) => set(f.name, v)}
        />
      ))}
      <div className={styles.formActions}>
        {onCancel && (
          <button type="button" className={styles.ghostButton} onClick={onCancel}>
            Cancel
          </button>
        )}
        <button type="submit" className={styles.button} disabled={busy}>
          {busy ? 'Saving…' : submitLabel}
        </button>
      </div>
    </form>
  );
}

function Field({ spec, value, error, onChange }: { spec: FieldSpec; value: string | string[]; error?: string; onChange: (v: string | string[]) => void }) {
  const id = `f-${spec.name}`;
  const common = {
    id,
    required: spec.required,
    'aria-invalid': error ? true : undefined,
    'aria-describedby': error ? `${id}-error` : undefined,
  } as const;
  let control: ReactNode;
  if (spec.kind === 'textarea') {
    control = <textarea {...common} rows={3} maxLength={spec.max ?? 1000} value={value as string} onChange={(e) => onChange(e.target.value)} />;
  } else if (spec.kind === 'select') {
    control = (
      <select {...common} value={value as string} onChange={(e) => onChange(e.target.value)}>
        {spec.blank !== undefined && <option value="">{spec.blank}</option>}
        {(spec.options ?? []).map((o) => (
          <option key={o.value} value={o.value}>
            {o.label}
          </option>
        ))}
      </select>
    );
  } else if (spec.kind === 'multi') {
    const selected = new Set(value as string[]);
    control = (
      <span className={styles.multi} role="group" aria-labelledby={`${id}-label`}>
        {(spec.options ?? []).length === 0 && <span className={styles.note}>Nobody to choose yet.</span>}
        {(spec.options ?? []).map((o) => (
          <label key={o.value} className={styles.checkControl}>
            <input
              type="checkbox"
              checked={selected.has(o.value)}
              onChange={(e) => {
                const next = new Set(selected);
                if (e.target.checked) next.add(o.value);
                else next.delete(o.value);
                onChange([...next]);
              }}
            />
            {o.label}
          </label>
        ))}
      </span>
    );
  } else {
    const type = { text: 'text', email: 'email', url: 'url', datetime: 'datetime-local', date: 'date', number: 'number' }[spec.kind];
    control = (
      <input
        {...common}
        type={type}
        maxLength={spec.kind === 'text' || spec.kind === 'email' || spec.kind === 'url' ? spec.max ?? 140 : undefined}
        step={spec.kind === 'number' ? 'any' : undefined}
        min={spec.kind === 'number' ? 0 : undefined}
        value={value as string}
        onChange={(e) => onChange(e.target.value)}
      />
    );
  }
  const className = `${styles.control} ${spec.wide || spec.kind === 'multi' || spec.kind === 'textarea' ? styles.wide : ''}`;
  return spec.kind === 'multi' ? (
    <div className={className}>
      <span id={`${id}-label`}>{spec.label}</span>
      {control}
      {error && (
        <span id={`${id}-error`} className={styles.fieldError}>
          {error}
        </span>
      )}
    </div>
  ) : (
    <label className={className} htmlFor={id}>
      {spec.label}
      {spec.required ? '' : ' (optional)'}
      {control}
      {spec.hint && <span className={styles.note}>{spec.hint}</span>}
      {error && (
        <span id={`${id}-error`} className={styles.fieldError}>
          {error}
        </span>
      )}
    </label>
  );
}

/** Tabs kept in the URL (?tab=), so dashboard cards can open the right one. */
export function Tabs<T extends string>({ tabs, value, onChange, label }: { tabs: { key: T; label: string }[]; value: T; onChange: (key: T) => void; label: string }) {
  return (
    <div className={styles.tabs} role="tablist" aria-label={label}>
      {tabs.map((t) => (
        <button
          key={t.key}
          type="button"
          role="tab"
          id={`tab-${t.key}`}
          aria-selected={value === t.key}
          aria-controls="tab-panel"
          className={styles.tab}
          onClick={() => onChange(t.key)}
        >
          {t.label}
        </button>
      ))}
    </div>
  );
}

/** A status pill; `tone` follows the meaning (live, warn, off). */
export function StatusBadge({ label, tone }: { label: string; tone?: 'live' | 'warn' | 'off' }) {
  return (
    <span className={styles.badge} data-tone={tone}>
      {label}
    </span>
  );
}
