import { monthLabel } from '../format';
import styles from '../Agency.module.css';

/**
 * One series per month (completed bookings). Each bar is focusable and has a
 * tooltip; the value sits above it, and the table beside it is the text view.
 */
export function MonthlyBars({ months }: { months: { month: string; completed: number }[] }) {
  const max = Math.max(1, ...months.map((m) => m.completed));
  const spanYears = new Set(months.map((m) => m.month.slice(0, 4))).size > 1;
  return (
    <figure style={{ margin: 0 }}>
      <div className={styles.bars} role="list" aria-label="Completed bookings per month">
        {months.map((m) => {
          const label = `${monthLabel(m.month, true)}: ${m.completed} completed`;
          return (
            <div key={m.month} className={styles.barCol} role="listitem" tabIndex={0} title={label} aria-label={label}>
              {m.completed > 0 && <span className={styles.barValue}>{m.completed}</span>}
              <span className={styles.bar} style={{ height: `${(m.completed / max) * 85}%` }} />
            </div>
          );
        })}
      </div>
      <div className={styles.barLabels} aria-hidden="true">
        {months.map((m) => (
          <span key={m.month}>{monthLabel(m.month, spanYears)}</span>
        ))}
      </div>
    </figure>
  );
}
