import { useState, type FormEvent } from 'react';
import type { FieldErrors } from '@/features/registration/types';
import { ApiError } from '@/features/registration/api';
import { countryOptions, DEFAULT_OPTIONS } from '@/features/registration/options';
import { agencyApi } from '../api';
import { localToIso } from '../format';
import type { AgencyOptions, Assignment, TalentCard } from '../types';
import styles from '../Agency.module.css';

const COUNTRIES = countryOptions(DEFAULT_OPTIONS.country_codes);

/** Offer a job to one person. Nothing is booked until they accept. */
export function OfferForm({
  talent,
  options,
  productionId,
  onSent,
  onCancel,
}: {
  talent: TalentCard;
  /** Link the booking to this production. */
  productionId?: string | null;
  options?: AgencyOptions;
  onSent: (assignment: Assignment) => void;
  onCancel: () => void;
}) {
  const [values, setValues] = useState({
    title: '',
    client_name: '',
    city: '',
    country: '',
    starts_at: '',
    ends_at: '',
    fee_amount: '',
    currency: 'EUR',
    notes: '',
  });
  const [errors, setErrors] = useState<FieldErrors>({});
  const [error, setError] = useState<string | null>(null);
  const [sending, setSending] = useState(false);
  const set = (name: keyof typeof values) => (e: { target: { value: string } }) =>
    setValues((v) => ({ ...v, [name]: e.target.value }));

  async function submit(e: FormEvent) {
    e.preventDefault();
    setSending(true);
    setErrors({});
    setError(null);
    try {
      const sent = await agencyApi.offer({
        ...values,
        talent_id: talent.id,
        title: values.title.trim(),
        starts_at: localToIso(values.starts_at),
        ends_at: localToIso(values.ends_at),
        fee_amount: values.fee_amount.trim() || null,
        production_id: productionId ?? null,
      });
      onSent(sent);
    } catch (err) {
      if (err instanceof ApiError && Object.keys(err.fields).length) setErrors(err.fields);
      else setError(err instanceof ApiError ? err.message : 'Could not send the offer. Try again.');
    } finally {
      setSending(false);
    }
  }

  const fieldError = (name: string) =>
    errors[name] && (
      <span className={styles.fieldError} role="alert">
        {errors[name]}
      </span>
    );

  return (
    <form className={styles.form} onSubmit={submit} aria-label={`Offer a job to ${talent.name}`}>
      <p className={`${styles.wide} ${styles.blockTitle}`}>Offer a job to {talent.name}</p>
      {error && (
        <p className={`${styles.wide} ${styles.formError}`} role="alert">
          {error}
        </p>
      )}
      <label className={`${styles.control} ${styles.wide}`}>
        Job title
        <input required maxLength={140} value={values.title} onChange={set('title')} />
        {fieldError('title')}
      </label>
      <label className={styles.control}>
        Company / client (optional)
        <input maxLength={120} value={values.client_name} onChange={set('client_name')} />
      </label>
      <label className={styles.control}>
        City (optional)
        <input maxLength={100} value={values.city} onChange={set('city')} />
      </label>
      <label className={styles.control}>
        Country (optional)
        <select value={values.country} onChange={set('country')}>
          <option value="">—</option>
          {COUNTRIES.map((c) => (
            <option key={c.value} value={c.value}>
              {c.label}
            </option>
          ))}
        </select>
        {fieldError('country')}
      </label>
      <label className={styles.control}>
        Starts
        <input type="datetime-local" required value={values.starts_at} onChange={set('starts_at')} />
        {fieldError('starts_at')}
      </label>
      <label className={styles.control}>
        Ends
        <input type="datetime-local" required value={values.ends_at} onChange={set('ends_at')} />
        {fieldError('ends_at')}
      </label>
      <label className={styles.control}>
        Fee (optional)
        <input inputMode="decimal" value={values.fee_amount} onChange={set('fee_amount')} placeholder="0.00" />
        {fieldError('fee_amount')}
      </label>
      <label className={styles.control}>
        Currency
        <select value={values.currency} onChange={set('currency')}>
          {(options?.currencies ?? [{ value: 'EUR', label: 'EUR' }]).map((c) => (
            <option key={c.value} value={c.value}>
              {c.label}
            </option>
          ))}
        </select>
      </label>
      <label className={`${styles.control} ${styles.wide}`}>
        Notes (optional)
        <textarea maxLength={1000} value={values.notes} onChange={set('notes')} />
      </label>
      {fieldError('talent_id') && <p className={styles.wide}>{fieldError('talent_id')}</p>}
      <div className={styles.formActions}>
        <button type="button" className={styles.ghostButton} onClick={onCancel}>
          Cancel
        </button>
        <button type="submit" className={styles.button} disabled={sending}>
          {sending ? 'Sending…' : 'Send offer'}
        </button>
      </div>
    </form>
  );
}
