import { useState } from 'react';
import { Link } from 'react-router-dom';
import { SectionHead } from '@/features/community/components/SectionHead';
import { Empty, Loading, LoadFailed } from '@/features/community/components/States';
import { formatDate } from '@/features/community/format';
import { useLoad } from '@/features/community/useLoad';
import { hiringApi } from '@/features/hiring/api';
import { NegotiationPanel } from '@/features/hiring/components/NegotiationPanel';
import type { Application } from '@/features/hiring/types';
import { jobPath, PATHS } from '@/routes/paths';
import community from '@/features/community/Community.module.css';
import styles from '@/features/hiring/Hiring.module.css';

/** /work/applications — a professional's applications and negotiations, those needing them first. */
export function MyApplicationsPage() {
  const apps = useLoad(() => hiringApi.mine(), []);
  const [open, setOpen] = useState<string | null>(null);

  const replace = (next: Application) => apps.setData((d) => d && d.map((a) => (a.id === next.id ? next : a)));
  const list = apps.data ?? [];
  const yourTurn = list.filter((a) => a.awaiting === 'professional');
  const rest = list.filter((a) => a.awaiting !== 'professional');

  return (
    <div className={community.pageStack}>
      <SectionHead
        id="applications-title"
        eyebrow="Hire work"
        title="My applications"
        lead="Your applications and price negotiations. The client always makes the final choice."
        link={{ to: PATHS.work, label: 'Find more work' }}
      />
      <div className={styles.sheet}>
        {apps.error ? (
          <LoadFailed message={apps.error} onRetry={apps.retry} />
        ) : !apps.data ? (
          <Loading label="Loading your applications…" />
        ) : list.length === 0 ? (
          <Empty title="No applications yet">Open a job in Hire work to accept its price or negotiate.</Empty>
        ) : (
          <>
            {yourTurn.length > 0 && <h2 className={styles.groupTitle}>Waiting for your answer ({yourTurn.length})</h2>}
            {[...yourTurn, ...rest].map((a, i) => (
              <article key={a.id} className={styles.appRow}>
                {i === yourTurn.length && yourTurn.length > 0 && <h2 className={styles.groupTitle}>Everything else</h2>}
                <div className={styles.appHead}>
                  <div>
                    <Link to={jobPath(a.job.id)} className={styles.appTitle}>
                      {a.job.title}
                    </Link>
                    <span className={styles.sub}>
                      {a.job.brand_name || 'Confidential client'}
                      {a.job.shoot_date && ` · ${formatDate(a.job.shoot_date, true)}`}
                      {a.job.pricing === 'urgent' && ' · urgent, fixed price'}
                    </span>
                  </div>
                  <span className={styles.status} data-status={a.status}>
                    {a.status_label}
                  </span>
                  <button type="button" className={styles.secondary} onClick={() => setOpen(open === a.id ? null : a.id)} aria-expanded={open === a.id}>
                    {open === a.id ? 'Close' : a.awaiting === 'professional' ? 'Respond' : 'Details'}
                  </button>
                </div>
                {open === a.id && <NegotiationPanel app={a} side="professional" onChange={replace} />}
              </article>
            ))}
          </>
        )}
      </div>
    </div>
  );
}
