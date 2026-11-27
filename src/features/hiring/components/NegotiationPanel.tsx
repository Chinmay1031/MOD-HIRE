import { useState, type FormEvent, type ReactNode } from 'react';
import { Link } from 'react-router-dom';
import { money } from '@/features/agency/format';
import { formatDate, formatDateTime } from '@/features/community/format';
import { ApiError } from '@/features/registration/api';
import { publicProfilePath } from '@/routes/paths';
import { hiringApi } from '../api';
import { NO_GUARANTEE } from '../labels';
import type { Application, ApplicationAction } from '../types';
import styles from '../Hiring.module.css';


const ACTION_LABEL: Record<ApplicationAction, string> = {
  accept: 'Accept offer',
  negotiate: 'Negotiate price',
  decline: 'Decline',
  accept_price: 'Accept requested price',
  counter: 'Make a counteroffer',
  waitlist: 'Add to waiting list',
  hire: 'Confirm & Hire',
  reject: 'Reject candidate',
};

const errorText = (err: unknown) =>
  err instanceof ApiError ? Object.values(err.fields)[0] || err.message : 'Something went wrong. Try again.';

const unit = (app: Application) => (app.job.budget_unit === 'total' ? '' : ` ${app.job.budget_unit_label}`);

/**
 * The negotiation of one application, for whoever is looking: the
 * professional (accept / negotiate / decline) or the job's poster (accept the
 * price / counteroffer / waiting list / hire / reject). Only the actions the
 * server lists are shown; it enforces them all again.
 */
export function NegotiationPanel({
  app,
  side,
  onChange,
}: {
  app: Application;
  side: 'professional' | 'client';
  onChange: (app: Application) => void;
}) {
  const [form, setForm] = useState<'negotiate' | 'counter' | 'hire' | null>(null);
  const [error, setError] = useState<string | null>(null);
  const [busy, setBusy] = useState(false);
  const urgent = app.job.pricing === 'urgent';
  const fmt = (amount: string | null) => (amount ? `${money(amount, app.job.currency)}${unit(app)}` : '—');

  async function act(action: ApplicationAction, step: { price?: string; note?: string } = {}) {
    setBusy(true);
    setError(null);
    try {
      const next = side === 'professional' ? await hiringApi.respond(app.id, action, step) : await hiringApi.decide(app.id, action, step);
      setForm(null);
      onChange(next);
    } catch (err) {
      setError(errorText(err));
    } finally {
      setBusy(false);
    }
  }

  const label = (action: ApplicationAction) =>
    action === 'accept' && app.is_final_offer ? 'Accept final offer' : action === 'decline' && app.is_final_offer ? 'Decline final offer' : action === 'accept' && urgent ? 'Accept & apply' : ACTION_LABEL[action];

  const direct = app.actions.filter((a) => a !== 'negotiate' && a !== 'counter' && a !== 'hire');

  return (
    <section className={styles.panel} aria-label="Negotiation">
      <header className={styles.panelHead}>
        <span className={styles.status} data-status={app.status}>
          {app.status_label}
        </span>
        {!urgent && (
          <span className={styles.progress} aria-label={`Client counteroffers used: ${app.client_counteroffers} of ${app.max_counteroffers}`}>
            Counteroffers {app.client_counteroffers}/{app.max_counteroffers}
          </span>
        )}
      </header>

      {urgent && <p className={styles.urgent}>URGENT JOB — FIXED PRICE — NON-NEGOTIABLE</p>}
      {app.is_final_offer && <p className={styles.final}>FINAL OFFER — NO FURTHER NEGOTIATION AVAILABLE</p>}

      <dl className={styles.prices}>
        <div>
          <dt>Original offer</dt>
          <dd>{fmt(app.initial_price)}</dd>
        </div>
        {app.requested_price && (
          <div>
            <dt>Professional’s request</dt>
            <dd>{fmt(app.requested_price)}</dd>
          </div>
        )}
        <div>
          <dt>{app.agreed_price ? 'Agreed price' : 'Current offer'}</dt>
          <dd className={styles.current}>{fmt(app.agreed_price ?? app.current_price)}</dd>
        </div>
      </dl>

      {app.status !== 'hired' && app.status !== 'not_selected' && app.status !== 'declined' && (
        <p className={styles.disclaimer}>{NO_GUARANTEE}</p>
      )}
      {app.status === 'waitlisted' && <p className={styles.note}>On the waiting list: the job has not been assigned yet.</p>}
      {app.status === 'hired' && <p className={styles.note}>Confirmed. The booking is on {side === 'client' ? 'Work & Payments' : 'your homepage'}.</p>}

      {error && (
        <p className={styles.error} role="alert">
          {error}
        </p>
      )}

      {form === 'negotiate' || form === 'counter' ? (
        <PriceForm
          original={fmt(app.current_price ?? app.initial_price)}
          currency={app.job.currency}
          title={form === 'counter' ? (app.client_counteroffers + 1 >= app.max_counteroffers ? 'Final counteroffer (round 2 of 2)' : 'Counteroffer (round 1 of 2)') : 'Your requested price'}
          submitLabel={form === 'counter' ? 'Send counteroffer' : 'Submit counteroffer'}
          warning={form === 'counter' && app.client_counteroffers + 1 >= app.max_counteroffers ? 'After this final offer the professional can only accept or decline.' : undefined}
          busy={busy}
          onCancel={() => setForm(null)}
          onSubmit={(price, note) => act(form, { price, note })}
        />
      ) : form === 'hire' ? (
        <HireConfirm app={app} price={fmt(app.agreed_price)} busy={busy} onCancel={() => setForm(null)} onConfirm={() => act('hire')} />
      ) : (
        app.actions.length > 0 && (
          <div className={styles.actions}>
            {app.actions.includes('hire') && (
              <button type="button" className={styles.primary} onClick={() => setForm('hire')} disabled={busy}>
                Confirm & Hire
              </button>
            )}
            {direct.map((a) => (
              <button
                key={a}
                type="button"
                className={a === 'decline' || a === 'reject' ? styles.danger : a === 'accept' || a === 'accept_price' ? styles.primary : styles.secondary}
                disabled={busy}
                onClick={() => {
                  if ((a === 'reject' || a === 'decline') && !window.confirm(`${label(a)}?`)) return;
                  void act(a);
                }}
              >
                {label(a)}
              </button>
            ))}
            {app.actions.includes('negotiate') && (
              <button type="button" className={styles.secondary} onClick={() => setForm('negotiate')} disabled={busy}>
                Negotiate price
              </button>
            )}
            {app.actions.includes('counter') && (
              <button type="button" className={styles.secondary} onClick={() => setForm('counter')} disabled={busy}>
                {app.client_counteroffers + 1 >= app.max_counteroffers ? 'Make final counteroffer' : 'Make a counteroffer'}
              </button>
            )}
          </div>
        )
      )}

      {app.events && app.events.length > 0 && <History app={app} fmt={fmt} />}
    </section>
  );
}

/** A price plus an optional short justification: the only way prices move. */
export function PriceForm({
  original,
  currency,
  title,
  submitLabel,
  warning,
  busy,
  onCancel,
  onSubmit,
}: {
  original: string;
  currency: string;
  title: string;
  submitLabel: string;
  warning?: string;
  busy: boolean;
  onCancel?: () => void;
  onSubmit: (price: string, note: string) => void;
}) {
  const [price, setPrice] = useState('');
  const [note, setNote] = useState('');
  const submit = (e: FormEvent) => {
    e.preventDefault();
    if (price) onSubmit(price, note.trim());
  };
  return (
    <form className={styles.priceForm} onSubmit={submit} aria-label={title}>
      <p className={styles.formTitle}>{title}</p>
      <p className={styles.note}>
        Current price: <strong>{original}</strong>
      </p>
      <label className={styles.field}>
        <span>New price ({currency})</span>
        <input type="number" min="0.01" step="0.01" inputMode="decimal" required value={price} onChange={(e) => setPrice(e.target.value)} />
      </label>
      <label className={styles.field}>
        <span>Justification (optional, {300 - note.length} characters left)</span>
        <textarea rows={2} maxLength={300} value={note} onChange={(e) => setNote(e.target.value)} />
      </label>
      {warning && <p className={styles.note}>{warning}</p>}
      <div className={styles.actions}>
        {onCancel && (
          <button type="button" className={styles.secondary} onClick={onCancel}>
            Cancel
          </button>
        )}
        <button type="submit" className={styles.primary} disabled={busy || !price}>
          {submitLabel}
        </button>
      </div>
    </form>
  );
}

function HireConfirm({ app, price, busy, onCancel, onConfirm }: { app: Application; price: string; busy: boolean; onCancel: () => void; onConfirm: () => void }) {
  const when = app.job.shoot_starts_at ? formatDateTime(app.job.shoot_starts_at) : app.job.shoot_date ? formatDate(app.job.shoot_date, true) : 'Date to be set';
  return (
    <div className={styles.confirm} role="group" aria-label="Confirm hiring">
      <p className={styles.formTitle}>Confirm hiring</p>
      <dl className={styles.prices}>
        <Fact label="Professional">
          {app.professional.is_published ? (
            <Link to={publicProfilePath(app.professional.role, app.professional.id)}>{app.professional.name}</Link>
          ) : (
            app.professional.name
          )}
        </Fact>
        <Fact label="Job">{app.job.title}</Fact>
        <Fact label="Agreed price">{price}</Fact>
        <Fact label="Date">{when}</Fact>
        <Fact label="Location">{[app.job.city, app.job.country].filter(Boolean).join(', ') || '—'}</Fact>
      </dl>
      <p className={styles.note}>This confirms the booking and tells {app.professional.name} they’ve been selected.</p>
      <div className={styles.actions}>
        <button type="button" className={styles.secondary} onClick={onCancel}>
          Back
        </button>
        <button type="button" className={styles.primary} onClick={onConfirm} disabled={busy}>
          {busy ? 'Confirming…' : 'Confirm & Hire'}
        </button>
      </div>
    </div>
  );
}

function Fact({ label, children }: { label: string; children: ReactNode }) {
  return (
    <div>
      <dt>{label}</dt>
      <dd>{children}</dd>
    </div>
  );
}

/** Every offer and decision, oldest first: amount, who, when, round. */
function History({ app, fmt }: { app: Application; fmt: (amount: string | null) => string }) {
  return (
    <details className={styles.history} open={app.events!.length <= 4}>
      <summary>Offer history ({app.events!.length})</summary>
      <ol>
        {app.events!.map((e, i) => (
          <li key={i}>
            <span className={styles.historyWho}>{e.actor === 'client' ? 'Client' : app.professional.name}</span>
            <span>
              {e.action_label}
              {e.round > 0 && ` · round ${e.round}`}
              {e.amount && ` · ${fmt(e.amount)}`}
            </span>
            <time dateTime={e.created_at}>{formatDateTime(e.created_at)}</time>
            {e.note && <q className={styles.historyNote}>{e.note}</q>}
          </li>
        ))}
      </ol>
    </details>
  );
}
