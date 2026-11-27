import { Plus } from 'lucide-react';
import { Link, Navigate } from 'react-router-dom';
import { PageHeader } from '@/features/dashboard/components/PageHeader';
import { communityApi } from '@/features/community/api';
import { useCommunity } from '@/features/community/context';
import { Empty, Loading, LoadFailed } from '@/features/community/components/States';
import { closesIn, formatDate } from '@/features/community/format';
import type { JobStatus } from '@/features/community/types';
import { useLoad } from '@/features/community/useLoad';
import { candidatesPath, editJobPath, jobPath, PATHS } from '@/routes/paths';
import styles from '@/features/community/Community.module.css';

const STATUS: Record<JobStatus, string> = { draft: 'Draft', open: 'Open', closed: 'Closed', filled: 'Filled', cancelled: 'Cancelled' };

/** /work/mine — the jobs this account has posted, in every state. */
export function MyJobsPage() {
  const { canPostJobs } = useCommunity();
  const jobs = useLoad(() => communityApi.myJobs(), []);
  if (!canPostJobs) return <Navigate to={PATHS.work} replace />;

  return (
    <div className={styles.pageStack}>
      <PageHeader
        title="My job posts"
        lead="Drafts are only visible to you. Open jobs are listed until their deadline, or until you close them."
        actions={
          <Link to={PATHS.postJob} className={styles.postButton}>
            <Plus size={16} aria-hidden="true" /> Post a job
          </Link>
        }
      />
      <section className={styles.work} aria-label="Your jobs">
        {jobs.error ? (
          <LoadFailed message={jobs.error} onRetry={jobs.retry} />
        ) : !jobs.data ? (
          <Loading label="Loading your jobs…" />
        ) : jobs.data.results.length === 0 ? (
          <Empty title="You haven’t posted a job yet">Jobs you post appear here, with their status.</Empty>
        ) : (
          <ul className={styles.myJobs}>
            {jobs.data.results.map((job) => {
              const live = job.status === 'open' && job.is_open;
              const state = job.status === 'open' && !job.is_open ? 'Expired' : STATUS[job.status];
              return (
                <li key={job.id}>
                  <div>
                    <Link to={jobPath(job.id)} className={styles.myJobTitle}>
                      {job.title}
                    </Link>
                    <p className={styles.myJobMeta}>
                      {job.job_type_label} · {live ? closesIn(job.deadline) : `Deadline ${formatDate(job.deadline, true)}`}
                    </p>
                  </div>
                  <span className={styles.statusPill} data-status={live ? 'open' : job.status === 'open' ? 'closed' : job.status}>
                    {state}
                  </span>
                  <Link to={candidatesPath(job.id)} className={styles.textLink}>
                    Candidates ({job.candidates?.total ?? 0}
                    {(job.candidates?.awaiting_you ?? 0) > 0 && ` · ${job.candidates!.awaiting_you} need you`})
                  </Link>
                  <Link to={editJobPath(job.id)} className={styles.textLink}>
                    Edit
                  </Link>
                </li>
              );
            })}
          </ul>
        )}
      </section>
    </div>
  );
}
