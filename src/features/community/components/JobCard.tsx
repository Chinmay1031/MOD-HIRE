import { ArrowRight, CalendarDays, Clock, MapPin, UserRound, Wallet } from 'lucide-react';
import { Link } from 'react-router-dom';
import { jobPath } from '@/routes/paths';
import { closesIn, formatBudget, formatDay, place } from '../format';
import type { JobCard as Job } from '../types';
import styles from '../Community.module.css';

export function JobBadge({ badge }: { badge: Job['badge'] }) {
  if (badge === 'closing_soon') return <span className={styles.badge} data-kind="soon">Closing soon</span>;
  if (badge === 'promoted') return <span className={styles.badge} data-kind="promoted">Promoted</span>;
  return null;
}

/** A HIRE WORK listing. The whole card opens the job; nothing about the poster is shown. */
export function JobCard({ job }: { job: Job }) {
  const where = place(job);
  return (
    <article className={styles.job} data-badge={job.badge ?? undefined}>
      <div className={styles.jobTop}>
        <span className={styles.jobType}>{job.job_type_label}</span>
        <JobBadge badge={job.badge} />
      </div>
      <h3 className={styles.jobTitle}>
        <Link to={jobPath(job.id)} className={styles.cardLink}>
          {job.title}
        </Link>
      </h3>
      <p className={styles.jobBrand}>{job.brand_name || 'Confidential client'}</p>
      <ul className={styles.jobMeta}>
        <li>
          <UserRound size={15} aria-hidden="true" /> {job.category_label}
        </li>
        {where && (
          <li>
            <MapPin size={15} aria-hidden="true" /> {where}
          </li>
        )}
        {job.shoot_date && (
          <li>
            <CalendarDays size={15} aria-hidden="true" /> Shoot {formatDay(job.shoot_date)}
          </li>
        )}
        <li data-urgent={job.badge === 'closing_soon' || undefined}>
          <Clock size={15} aria-hidden="true" /> {closesIn(job.deadline)}
        </li>
        {job.budget && (
          <li>
            <Wallet size={15} aria-hidden="true" /> {formatBudget(job.budget)}
          </li>
        )}
      </ul>
      <p className={styles.jobSummary}>{job.summary}</p>
      <span className={styles.jobMore} aria-hidden="true">
        View job <ArrowRight size={15} />
      </span>
    </article>
  );
}
