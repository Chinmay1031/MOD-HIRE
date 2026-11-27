import { useState } from 'react';
import { money } from '@/features/agency/format';
import type { JobDetail } from '@/features/community/types';
import { ApiError } from '@/features/registration/api';
import { hiringApi } from '../api';
import { NO_GUARANTEE } from '../labels';
import type { Application } from '../types';
import { PriceForm } from './NegotiationPanel';
import styles from '../Hiring.module.css';

/**
 * Applying to a job: accept the offered price, or (standard jobs only)
 * request another one with a structured form. Urgent jobs: accept & apply only.
 */
export function ApplyPanel({ job, onApplied }: { job: JobDetail; onApplied: (app: Application) => void }) {
  const [negotiating, setNegotiating] = useState(false);
  const [error, setError] = useState<string | null>(null);
  const [busy, setBusy] = useState(false);
  const urgent = job.pricing === 'urgent';
  const offered = job.budget ? `${money(job.budget.amount, job.budget.currency)}${job.budget.unit === 'total' ? '' : ` per ${job.budget.unit}`}` : null;

  async function apply(action: 'accept' | 'negotiate', price?: string, note?: string) {
    setBusy(true);
    setError(null);
    try {
      onApplied(await hiringApi.apply(job.id, action, { price, note }));
    } catch (err) {
      setError(err instanceof ApiError ? Object.values(err.fields)[0] || err.message : 'Could not apply. Try again.');
    } finally {
      setBusy(false);
    }
  }

  return (
    <section className={styles.panel} aria-label="Apply">
      <header className={styles.panelHead}>
        <span className={styles.formTitle}>Apply to this job</span>
      </header>
      {urgent && (
        <>
          <p className={styles.urgent}>URGENT JOB — FIXED PRICE — NON-NEGOTIABLE</p>
          <p className={styles.note}>This job is scheduled within the next 72 hours. The advertised compensation is final and cannot be negotiated.</p>
        </>
      )}
      <dl className={styles.prices}>
        <div>
          <dt>{urgent ? 'Fixed price' : 'Proposed payment'}</dt>
          <dd className={styles.current}>{offered ?? 'Not published — propose your price'}</dd>
        </div>
      </dl>
      <p className={styles.disclaimer}>{NO_GUARANTEE}</p>
      {error && (
        <p className={styles.error} role="alert">
          {error}
        </p>
      )}
      {negotiating ? (
        <PriceForm
          original={offered ?? '—'}
          currency={job.budget?.currency ?? 'EUR'}
          title="Your requested price"
          submitLabel="Submit counteroffer"
          busy={busy}
          onCancel={() => setNegotiating(false)}
          onSubmit={(price, note) => apply('negotiate', price, note)}
        />
      ) : (
        <div className={styles.actions}>
          {offered && (
            <button type="button" className={styles.primary} disabled={busy} onClick={() => apply('accept', job.budget!.amount)}>
              {urgent ? 'Accept & apply' : 'Accept offer'}
            </button>
          )}
          {!urgent && (
            <button type="button" className={styles.secondary} disabled={busy} onClick={() => setNegotiating(true)}>
              Negotiate price
            </button>
          )}
        </div>
      )}
    </section>
  );
}
