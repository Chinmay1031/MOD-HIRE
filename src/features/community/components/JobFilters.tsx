import { SlidersHorizontal, X } from 'lucide-react';
import { EMPTY_FILTERS } from '../format';
import type { Choice, JobFilters as Filters } from '../types';
import styles from '../Community.module.css';

// Listing types. "Important" is for premium members, which aren't built yet.
const DEADLINES: (Choice & { disabled?: boolean })[] = [
  { value: 'last_minute', label: 'Last minute' },
  { value: 'important', label: 'Important (coming soon)', disabled: true },
  { value: 'new', label: 'New' },
  { value: '', label: 'Normal' },
];

/** Compact HIRE WORK filters. Changes apply immediately. */
export function JobFilters({
  value,
  onChange,
  categories,
  jobTypes,
}: {
  value: Filters;
  onChange: (next: Filters) => void;
  categories: Choice[];
  jobTypes: Choice[];
}) {
  const set = (key: keyof Filters) => (e: { target: { value: string } }) => onChange({ ...value, [key]: e.target.value });
  const active = Object.values(value).some(Boolean);

  return (
    <form className={styles.filters} role="search" aria-label="Filter jobs" onSubmit={(e) => e.preventDefault()}>
      <SlidersHorizontal size={16} aria-hidden="true" className={styles.filtersIcon} />
      <label className={styles.filter}>
        <span className={styles.srOnly}>Professional</span>
        <select value={value.category} onChange={set('category')}>
          <option value="">All professionals</option>
          {categories.map((c) => (
            <option key={c.value} value={c.value}>
              {c.label}
            </option>
          ))}
        </select>
      </label>
      <label className={styles.filter}>
        <span className={styles.srOnly}>Job type</span>
        <select value={value.job_type} onChange={set('job_type')}>
          <option value="">All job types</option>
          {jobTypes.map((t) => (
            <option key={t.value} value={t.value}>
              {t.label}
            </option>
          ))}
        </select>
      </label>
      <label className={styles.filter}>
        <span className={styles.srOnly}>Location</span>
        <input
          type="search"
          value={value.location}
          onChange={set('location')}
          placeholder="City, country code or “remote”"
        />
      </label>
      <label className={styles.filter}>
        <span className={styles.srOnly}>Deadline: last minute (closes within 24 h), new (posted in the last 24 h) or normal (all)</span>
        <select value={value.deadline} onChange={set('deadline')}>
          {DEADLINES.map((d) => (
            <option key={d.value} value={d.value} disabled={d.disabled}>
              {d.label}
            </option>
          ))}
        </select>
      </label>
      <label className={`${styles.filter} ${styles.filterBudget}`}>
        <span className={styles.srOnly}>Minimum budget</span>
        <input type="number" min={0} step={50} inputMode="numeric" value={value.min_budget} onChange={set('min_budget')} placeholder="Min. budget" />
      </label>
      {active && (
        <button type="button" className={styles.clearFilters} onClick={() => onChange(EMPTY_FILTERS)}>
          <X size={14} aria-hidden="true" /> Clear
        </button>
      )}
    </form>
  );
}
