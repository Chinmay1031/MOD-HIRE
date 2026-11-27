import { ArrowLeft, CalendarDays, Clock, Loader2, MapPin, Pencil, UserRound, Wallet } from 'lucide-react';
import { useState } from 'react';
import { Link, useParams } from 'react-router-dom';
import { ApiError } from '@/features/registration/api';
import { communityApi } from '@/features/community/api';
import { JobBadge } from '@/features/community/components/JobCard';
import { Empty, Loading, LoadFailed } from '@/features/community/components/States';
import { closesIn, formatBudget, formatDateTime, formatDay, place } from '@/features/community/format';
import type { JobStatus } from '@/features/community/types';
import { useLoad } from '@/features/community/useLoad';
import { ApplyPanel } from '@/features/hiring/components/ApplyPanel';
import { NegotiationPanel } from '@/features/hiring/components/NegotiationPanel';
import { candidatesPath, editJobPath, PATHS } from '@/routes/paths';
import styles from '@/features/community/Community.module.css';

const STATUS_LABEL: Record<JobStatus, string> = {
  draft: 'Draft — not visible to others',
  open: 'Open',
  closed: 'Closed',
  filled: 'Filled',
  cancelled: 'Cancelled',
};

/** /work/:id — a job's details. Others only reach open jobs; the author sees theirs in any state. */
export function JobDetailPage() {
  const { id = '' } = useParams<{ id: string }>();
  const job = useLoad(() => communityApi.job(id), [id]);
  const [busy, setBusy] = useState(false);
  const [actionError, setActionError] = useState<string | null>(null);

  async function setStatus(status: JobStatus) {
    setBusy(true);
    setActionError(null);
    try {
      job.setData(await communityApi.updateJob(id, { status }));
    } catch (err) {
      setActionError(err instanceof ApiError ? err.message : 'Could not update the job.');
    } finally {
      setBusy(false);
    }
  }

  const back = (
    <Link to={PATHS.work} className={styles.backLink}>
      <ArrowLeft size={16} aria-hidden="true" /> All hire work
    </Link>
  );

  if (job.status === 404) {
    return (
      <div className={styles.pageStack}>
        {back}
        <div className={styles.article}>
          <Empty title="This job isn’t available">It may have closed, been filled or been removed.</Empty>
        </div>
      </div>
    );
  }
  if (job.error) return <LoadFailed message={job.error} onRetry={job.retry} />;
  if (!job.data) return <Loading label="Loading job…" />;
  const j = job.data;
  const where = place(j);

  return (
    <div className={styles.pageStack}>
      {back}
      <article className={styles.article} aria-labelledby="job-title">
        <div className={styles.jobTop}>
          <span className={styles.jobType}>{j.job_type_label}</span>
          <JobBadge badge={j.badge} />
          {j.pricing === 'urgent' && <span className={styles.urgentPill}>Urgent · fixed price</span>}
          {j.is_private && <span className={styles.statusPill}>Private request</span>}
          {j.is_owner && <span className={styles.statusPill} data-status={j.status}>{STATUS_LABEL[j.status]}</span>}
        </div>
        <h1 id="job-title" className={styles.articleTitle}>
          {j.title}
        </h1>
        <p className={styles.jobBrand}>{j.brand_name || 'Confidential client'}</p>

        <dl className={styles.facts}>
          <div>
            <dt>
              <UserRound size={15} aria-hidden="true" /> Looking for
            </dt>
            <dd>{j.category_label}</dd>
          </div>
          {where && (
            <div>
              <dt>
                <MapPin size={15} aria-hidden="true" /> Location
              </dt>
              <dd>{where}</dd>
            </div>
          )}
          {(j.shoot_starts_at || j.shoot_date) && (
            <div>
              <dt>
                <CalendarDays size={15} aria-hidden="true" /> Shoot
              </dt>
              <dd>
                {j.shoot_starts_at ? formatDateTime(j.shoot_starts_at) : formatDay(j.shoot_date!)}
                {j.shoot_ends_at && <span className={styles.factNote}>until {formatDateTime(j.shoot_ends_at)}</span>}
              </dd>
            </div>
          )}
          <div>
            <dt>
              <UserRound size={15} aria-hidden="true" /> Hiring
            </dt>
            <dd>
              {j.positions} {j.positions === 1 ? 'person' : 'people'}
            </dd>
          </div>
          <div>
            <dt>
              <Clock size={15} aria-hidden="true" /> Apply by
            </dt>
            <dd>
              {formatDateTime(j.deadline)}
              <span className={styles.factNote}>{closesIn(j.deadline)}</span>
            </dd>
          </div>
          {j.budget && (
            <div>
              <dt>
                <Wallet size={15} aria-hidden="true" /> Budget
              </dt>
              <dd>{formatBudget(j.budget)}</dd>
            </div>
          )}
        </dl>

        <div className={styles.prose}>{j.description}</div>
        {j.requirements && (
          <>
            <h2 className={styles.proseHeading}>Requirements and conditions</h2>
            <div className={styles.prose}>{j.requirements}</div>
          </>
        )}

        {j.is_owner ? (
          <div className={styles.ownerBar}>
            <Link to={candidatesPath(j.id)} className={styles.primaryCta}>
              Candidates ({j.candidates?.total ?? 0})
              {(j.candidates?.awaiting_you ?? 0) > 0 && ` · ${j.candidates!.awaiting_you} need you`}
            </Link>
            <Link to={editJobPath(j.id)} className={styles.secondaryCta}>
              <Pencil size={15} aria-hidden="true" /> Edit
            </Link>
            {j.status === 'draft' && (
              <button type="button" className={styles.primaryCta} onClick={() => setStatus('open')} disabled={busy}>
                Publish
              </button>
            )}
            {j.status === 'open' && (
              <>
                <button type="button" className={styles.secondaryCta} onClick={() => setStatus('filled')} disabled={busy}>
                  Mark as filled
                </button>
                <button type="button" className={styles.secondaryCta} onClick={() => setStatus('closed')} disabled={busy}>
                  Close applications
                </button>
                <button type="button" className={styles.dangerLink} onClick={() => setStatus('cancelled')} disabled={busy}>
                  Cancel job
                </button>
              </>
            )}
            {busy && <Loader2 size={16} className={styles.spin} aria-label="Saving" />}
            {actionError && (
              <p className={styles.formError} role="alert">
                {actionError}
              </p>
            )}
          </div>
        ) : j.my_application ? (
          <NegotiationPanel
            app={j.my_application}
            side="professional"
            onChange={(app) => job.setData((d) => d && { ...d, my_application: app })}
          />
        ) : j.apply_blocked ? (
          <p className={styles.notice}>{j.apply_blocked}</p>
        ) : (
          <ApplyPanel job={j} onApplied={(app) => job.setData((d) => d && { ...d, my_application: app })} />
        )}
      </article>
    </div>
  );
}
