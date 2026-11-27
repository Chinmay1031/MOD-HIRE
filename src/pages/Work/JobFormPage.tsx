import { ArrowLeft, Loader2 } from 'lucide-react';
import { useEffect, useId, useState, type FormEvent, type ReactNode } from 'react';
import { Link, Navigate, useNavigate, useParams } from 'react-router-dom';
import { PageHeader } from '@/features/dashboard/components/PageHeader';
import { ApiError } from '@/features/registration/api';
import { countryOptions, DEFAULT_OPTIONS } from '@/features/registration/options';
import { communityApi } from '@/features/community/api';
import { useCommunity } from '@/features/community/context';
import { Empty, Loading, LoadFailed } from '@/features/community/components/States';
import type { JobDetail, JobInput, JobStatus } from '@/features/community/types';
import { useLoad } from '@/features/community/useLoad';
import { jobPath, PATHS } from '@/routes/paths';
import dash from '@/features/dashboard/Dashboard.module.css';
import fields from '@/features/registration/components/Fields.module.css';
import styles from '@/features/community/Community.module.css';

const COUNTRIES = countryOptions(DEFAULT_OPTIONS.country_codes);

const EMPTY: JobInput = {
  title: '',
  brand_name: '',
  category: '',
  job_type: '',
  description: '',
  city: '',
  country: '',
  is_remote: false,
  shoot_date: null,
  shoot_starts_at: null,
  shoot_ends_at: null,
  requirements: '',
  deadline: '',
  budget_amount: null,
  currency: 'EUR',
  budget_unit: 'total',
  show_budget: true,
  pricing: 'standard',
  positions: 1,
  status: 'draft',
};

const URGENT_WINDOW_MS = 72 * 60 * 60 * 1000;

/** Urgent jobs are for shoots starting within the next 72 hours (the server checks too). */
const urgentAllowed = (startsAt: string | null) => {
  if (!startsAt) return false;
  const ms = new Date(startsAt).getTime() - Date.now();
  return ms > 0 && ms <= URGENT_WINDOW_MS;
};

/** <input type="datetime-local"> works in local time; the API in UTC. */
function toLocalInput(iso: string) {
  if (!iso) return '';
  const d = new Date(iso);
  const pad = (n: number) => String(n).padStart(2, '0');
  return `${d.getFullYear()}-${pad(d.getMonth() + 1)}-${pad(d.getDate())}T${pad(d.getHours())}:${pad(d.getMinutes())}`;
}

const fromJob = (job: JobDetail): JobInput => ({
  title: job.title,
  brand_name: job.brand_name,
  category: job.category,
  job_type: job.job_type,
  description: job.description,
  city: job.city,
  country: job.country,
  is_remote: job.is_remote,
  shoot_date: job.shoot_date,
  shoot_starts_at: job.shoot_starts_at ? toLocalInput(job.shoot_starts_at) : null,
  shoot_ends_at: job.shoot_ends_at ? toLocalInput(job.shoot_ends_at) : null,
  requirements: job.requirements,
  deadline: toLocalInput(job.deadline),
  budget_amount: job.budget_settings?.amount ?? null,
  currency: job.budget_settings?.currency ?? 'EUR',
  budget_unit: job.budget_settings?.unit ?? 'total',
  show_budget: job.budget_settings?.show ?? true,
  pricing: job.pricing,
  positions: job.positions,
  status: job.status,
});

/** /work/new and /work/:id/edit — for photographers, videomakers, agencies and clients. */
export function JobFormPage() {
  const { id } = useParams<{ id: string }>();
  const { canPostJobs } = useCommunity();
  const existing = useLoad(() => (id ? communityApi.job(id) : Promise.resolve(null)), [id]);
  const options = useLoad(() => communityApi.options(), []);

  if (!canPostJobs) return <Navigate to={PATHS.work} replace />;
  if (existing.status === 404) {
    return <Empty title="This job isn’t available">It may have been removed.</Empty>;
  }
  if (existing.error) return <LoadFailed message={existing.error} onRetry={existing.retry} />;
  if (existing.data === undefined || !options.data) return <Loading label="Loading…" />;
  if (existing.data && !existing.data.is_owner) return <Navigate to={jobPath(existing.data.id)} replace />;

  return (
    <JobForm
      job={existing.data}
      categories={options.data.job_categories}
      jobTypes={options.data.job_types}
    />
  );
}

function JobForm({
  job,
  categories,
  jobTypes,
}: {
  job: JobDetail | null;
  categories: { value: string; label: string }[];
  jobTypes: { value: string; label: string }[];
}) {
  const navigate = useNavigate();
  const [values, setValues] = useState<JobInput>(() => (job ? fromJob(job) : EMPTY));
  const [errors, setErrors] = useState<Record<string, string>>({});
  const [formError, setFormError] = useState<string | null>(null);
  const [busy, setBusy] = useState<JobStatus | 'save' | null>(null);
  const published = !!job && job.status !== 'draft';

  useEffect(() => {
    document.title = `${job ? 'Edit job' : 'Post a job'} · HIRE.MOD`;
  }, [job]);

  const set = <K extends keyof JobInput>(key: K, value: JobInput[K]) => {
    setValues((v) => ({ ...v, [key]: value }));
    setErrors((e) => ({ ...e, [key]: '' }));
  };

  async function submit(status: JobStatus | 'save') {
    setBusy(status);
    setFormError(null);
    const payload: JobInput = {
      ...values,
      status: status === 'save' ? values.status : status,
      deadline: values.deadline ? new Date(values.deadline).toISOString() : '',
      // An older job may only have a day; the start time replaces it once set.
      shoot_date: values.shoot_starts_at ? null : values.shoot_date || null,
      shoot_starts_at: values.shoot_starts_at ? new Date(values.shoot_starts_at).toISOString() : null,
      shoot_ends_at: values.shoot_ends_at ? new Date(values.shoot_ends_at).toISOString() : null,
      budget_amount: values.budget_amount === '' ? null : values.budget_amount,
      show_budget: values.pricing === 'urgent' ? true : values.show_budget,
      positions: Number(values.positions) || 1,
    };
    if (job?.pricing === 'urgent' && published) {
      // A published urgent job's price is fixed: never send it again.
      delete (payload as Partial<JobInput>).budget_amount;
      delete (payload as Partial<JobInput>).currency;
      delete (payload as Partial<JobInput>).budget_unit;
      delete (payload as Partial<JobInput>).show_budget;
    }
    try {
      const saved = job ? await communityApi.updateJob(job.id, payload) : await communityApi.createJob(payload);
      navigate(jobPath(saved.id));
    } catch (err) {
      if (err instanceof ApiError) {
        setErrors(err.fields);
        setFormError(Object.keys(err.fields).length ? 'Check the highlighted fields.' : err.message);
      } else {
        setFormError('Could not save the job. Try again.');
      }
    } finally {
      setBusy(null);
    }
  }

  const onSubmit = (e: FormEvent) => {
    e.preventDefault();
    void submit(published ? 'save' : 'open');
  };

  return (
    <div className={styles.pageStack}>
      <Link to={job ? jobPath(job.id) : PATHS.work} className={styles.backLink}>
        <ArrowLeft size={16} aria-hidden="true" /> {job ? 'Back to the job' : 'All hire work'}
      </Link>
      <PageHeader
        title={job ? 'Edit job' : 'Post a job'}
        lead="Published jobs are visible to everyone on HIRE.MOD until the application deadline. Your account details are never shown."
      />

      <form className={`${dash.panel} ${styles.jobForm}`} onSubmit={onSubmit} noValidate>
        <fieldset className={dash.group}>
          <legend className={dash.groupTitle}>The job</legend>
          <div className={dash.grid}>
            <Input label="Job title" required wide error={errors.title}>
              {(a) => <input {...a} className={fields.input} maxLength={140} value={values.title} onChange={(e) => set('title', e.target.value)} />}
            </Input>
            <Input label="Client or brand name" help="Leave empty to keep the client confidential." error={errors.brand_name}>
              {(a) => <input {...a} className={fields.input} maxLength={120} value={values.brand_name} onChange={(e) => set('brand_name', e.target.value)} />}
            </Input>
            <Input label="Looking for" required error={errors.category}>
              {(a) => (
                <select {...a} className={`${fields.input} ${fields.select}`} value={values.category} onChange={(e) => set('category', e.target.value)}>
                  <option value="">Choose…</option>
                  {categories.map((c) => (
                    <option key={c.value} value={c.value}>
                      {c.label}
                    </option>
                  ))}
                </select>
              )}
            </Input>
            <Input label="Job type" required error={errors.job_type}>
              {(a) => (
                <select {...a} className={`${fields.input} ${fields.select}`} value={values.job_type} onChange={(e) => set('job_type', e.target.value)}>
                  <option value="">Choose…</option>
                  {jobTypes.map((t) => (
                    <option key={t.value} value={t.value}>
                      {t.label}
                    </option>
                  ))}
                </select>
              )}
            </Input>
            <Input label="People to hire" help="How many professionals you’ll confirm for this job." error={errors.positions}>
              {(a) => (
                <input {...a} type="number" min={1} max={50} className={fields.input} value={values.positions} onChange={(e) => set('positions', Number(e.target.value))} />
              )}
            </Input>
            <Input label="Description" required wide help="What the job involves, who you’re looking for and what to expect." error={errors.description}>
              {(a) => (
                <textarea
                  {...a}
                  className={`${fields.input} ${fields.textarea}`}
                  rows={7}
                  maxLength={4000}
                  value={values.description}
                  onChange={(e) => set('description', e.target.value)}
                />
              )}
            </Input>
            <Input label="Requirements and conditions" wide help="Optional. Looks, equipment, usage rights, cancellation terms…" error={errors.requirements}>
              {(a) => (
                <textarea
                  {...a}
                  className={`${fields.input} ${fields.textarea}`}
                  rows={4}
                  maxLength={2000}
                  value={values.requirements}
                  onChange={(e) => set('requirements', e.target.value)}
                />
              )}
            </Input>
          </div>
        </fieldset>

        <fieldset className={dash.group}>
          <legend className={dash.groupTitle}>Where and when</legend>
          <div className={dash.grid}>
            <Input label="City" error={errors.city}>
              {(a) => <input {...a} className={fields.input} maxLength={100} value={values.city} onChange={(e) => set('city', e.target.value)} />}
            </Input>
            <Input label="Country" error={errors.country}>
              {(a) => (
                <select {...a} className={`${fields.input} ${fields.select}`} value={values.country} onChange={(e) => set('country', e.target.value)}>
                  <option value="">Choose…</option>
                  {COUNTRIES.map((c) => (
                    <option key={c.value} value={c.value}>
                      {c.label}
                    </option>
                  ))}
                </select>
              )}
            </Input>
            <label className={`${fields.checkbox} ${styles.formWide}`}>
              <input type="checkbox" checked={values.is_remote} onChange={(e) => set('is_remote', e.target.checked)} />
              <span>Can be done remotely</span>
            </label>
            <Input label="Shoot starts" help="Needed to hire someone. In your local time." error={errors.shoot_starts_at}>
              {(a) => (
                <input {...a} type="datetime-local" className={fields.input} value={values.shoot_starts_at ?? ''} onChange={(e) => set('shoot_starts_at', e.target.value || null)} />
              )}
            </Input>
            <Input label="Shoot ends" error={errors.shoot_ends_at}>
              {(a) => (
                <input {...a} type="datetime-local" className={fields.input} value={values.shoot_ends_at ?? ''} onChange={(e) => set('shoot_ends_at', e.target.value || null)} />
              )}
            </Input>
            <Input label="Application deadline" required help="In your local time." error={errors.deadline}>
              {(a) => <input {...a} type="datetime-local" className={fields.input} value={values.deadline} onChange={(e) => set('deadline', e.target.value)} />}
            </Input>
          </div>
        </fieldset>

        <fieldset className={dash.group}>
          <legend className={dash.groupTitle}>Price</legend>
          <PricingChoice
            value={values.pricing}
            onChange={(p) => set('pricing', p)}
            urgentAllowed={urgentAllowed(values.shoot_starts_at)}
            locked={published}
            error={errors.pricing}
          />
          {values.pricing === 'urgent' && (
            <p className={styles.urgentNote}>
              <strong>URGENT JOB — FIXED PRICE — NON-NEGOTIABLE.</strong> This job is scheduled within the next 72 hours.
              The advertised compensation is final and cannot be negotiated.
              {published && ' To change it, cancel this job and publish a new one.'}
            </p>
          )}
          <fieldset className={styles.plainFieldset} disabled={published && job?.pricing === 'urgent'}>
          <div className={dash.grid}>
            <Input
              label={values.pricing === 'urgent' ? 'Fixed price' : 'Initial proposed payment'}
              required={values.pricing === 'urgent'}
              help={values.pricing === 'urgent' ? undefined : 'Professionals can accept it or negotiate (you can counter twice).'}
              error={errors.budget_amount}
            >
              {(a) => (
                <input
                  {...a}
                  type="number"
                  min={0}
                  step="0.01"
                  inputMode="decimal"
                  className={fields.input}
                  value={values.budget_amount ?? ''}
                  onChange={(e) => set('budget_amount', e.target.value || null)}
                />
              )}
            </Input>
            <div className={styles.formPair}>
              <Input label="Currency" error={errors.currency}>
                {(a) => (
                  <select {...a} className={`${fields.input} ${fields.select}`} value={values.currency} onChange={(e) => set('currency', e.target.value)}>
                    {['EUR', 'USD', 'GBP', 'CHF'].map((c) => (
                      <option key={c}>{c}</option>
                    ))}
                  </select>
                )}
              </Input>
              <Input label="Paid" error={errors.budget_unit}>
                {(a) => (
                  <select {...a} className={`${fields.input} ${fields.select}`} value={values.budget_unit} onChange={(e) => set('budget_unit', e.target.value)}>
                    <option value="total">In total</option>
                    <option value="day">Per day</option>
                    <option value="hour">Per hour</option>
                  </select>
                )}
              </Input>
            </div>
            {values.pricing !== 'urgent' && (
              <label className={`${fields.checkbox} ${styles.formWide}`}>
                <input type="checkbox" checked={values.show_budget} onChange={(e) => set('show_budget', e.target.checked)} />
                <span>Show the price on the job (hidden: professionals propose theirs)</span>
              </label>
            )}
          </div>
          </fieldset>
        </fieldset>

        {formError && (
          <p className={styles.formError} role="alert">
            {formError}
          </p>
        )}
        <div className={styles.formActions}>
          {!published && (
            <button type="button" className={dash.ghostButton} onClick={() => submit('draft')} disabled={!!busy}>
              {busy === 'draft' && <Loader2 size={16} className={styles.spin} aria-hidden="true" />} Save as draft
            </button>
          )}
          <button type="submit" className={dash.primaryButton} disabled={!!busy}>
            {(busy === 'open' || busy === 'save') && <Loader2 size={16} className={styles.spin} aria-hidden="true" />}
            {published ? 'Save changes' : 'Publish job'}
          </button>
        </div>
      </form>
    </div>
  );
}

/** Label, control, help and error wired together like the registration fields. */
function Input({
  label,
  help,
  error,
  required,
  wide,
  children,
}: {
  label: string;
  help?: string;
  error?: string;
  required?: boolean;
  wide?: boolean;
  children: (a: { id: string; required?: boolean; 'aria-invalid'?: boolean; 'aria-describedby'?: string }) => ReactNode;
}) {
  const id = useId();
  const describedBy = [help && `${id}-help`, error && `${id}-error`].filter(Boolean).join(' ') || undefined;
  return (
    <div className={`${fields.field} ${fields.calm} ${wide ? fields.wide : ''}`}>
      <label htmlFor={id} className={fields.label}>
        {label}
        {required && <span className={fields.required} aria-hidden="true"> *</span>}
      </label>
      {children({ id, required, 'aria-invalid': error ? true : undefined, 'aria-describedby': describedBy })}
      {help && (
        <p id={`${id}-help`} className={fields.help}>
          {help}
        </p>
      )}
      {error && (
        <p id={`${id}-error`} className={fields.error}>
          {error}
        </p>
      )}
    </div>
  );
}

/** Standard (negotiable) or urgent (fixed price, shoot within 72 hours). */
function PricingChoice({
  value,
  onChange,
  urgentAllowed,
  locked,
  error,
}: {
  value: 'standard' | 'urgent';
  onChange: (value: 'standard' | 'urgent') => void;
  urgentAllowed: boolean;
  locked: boolean;
  error?: string;
}) {
  const options = [
    {
      key: 'standard' as const,
      title: 'Standard job — negotiable price',
      text: 'Professionals accept your price or negotiate. You can counteroffer twice; then they accept or decline.',
      disabled: locked && value !== 'standard',
    },
    {
      key: 'urgent' as const,
      title: 'Urgent job — fixed price',
      text: urgentAllowed || value === 'urgent'
        ? 'For shoots within 72 hours. Professionals accept and apply, or decline. No negotiation.'
        : 'Available when the shoot starts within the next 72 hours.',
      disabled: (locked && value !== 'urgent') || (!urgentAllowed && value !== 'urgent'),
    },
  ];
  return (
    <div className={styles.pricingChoice} role="radiogroup" aria-label="Job type">
      {options.map((o) => (
        <label key={o.key} className={styles.pricingCard} data-selected={value === o.key || undefined} data-disabled={o.disabled || undefined}>
          <input type="radio" name="pricing" value={o.key} checked={value === o.key} disabled={o.disabled} onChange={() => onChange(o.key)} />
          <span className={styles.pricingTitle}>{o.title}</span>
          <span className={styles.pricingText}>{o.text}</span>
        </label>
      ))}
      {locked && <p className={styles.pricingText}>The job type can’t change after publishing.</p>}
      {error && (
        <p className={fields.error} role="alert">
          {error}
        </p>
      )}
    </div>
  );
}

