import type { ReactNode } from 'react';
import { money, monthLabel } from '../format';
import styles from '../Agency.module.css';

/** Revenue and expenses per month: two series, grouped bars, legend + text view. */
export function FinanceBars({ data }: { data: { currency: string; months: { month: string; revenue: string; expenses: string }[] } }) {
  const max = Math.max(1, ...data.months.flatMap((m) => [Number(m.revenue), Number(m.expenses)]));
  const empty = data.months.every((m) => Number(m.revenue) === 0 && Number(m.expenses) === 0);
  if (empty) return <Muted>No paid invoices or expenses in the last {data.months.length} months yet.</Muted>;
  return (
    <figure className={styles.financeFigure}>
      <div className={styles.legend} aria-hidden="true">
        <span>
          <span className={styles.swatch} data-series="1" /> Revenue
        </span>
        <span>
          <span className={styles.swatch} data-series="2" /> Expenses
        </span>
        <span className={styles.more}>{data.currency}</span>
      </div>
      <div className={styles.pairBars} role="list" aria-label={`Revenue and expenses per month, in ${data.currency}`}>
        {data.months.map((m) => {
          const label = `${monthLabel(m.month, true)}: revenue ${money(m.revenue, data.currency)}, expenses ${money(m.expenses, data.currency)}`;
          return (
            <div key={m.month} className={styles.pairCol} role="listitem" tabIndex={0} title={label} aria-label={label}>
              <span className={styles.pairBar} data-series="1" style={{ height: `${(Number(m.revenue) / max) * 100}%` }} />
              <span className={styles.pairBar} data-series="2" style={{ height: `${(Number(m.expenses) / max) * 100}%` }} />
            </div>
          );
        })}
      </div>
      <div className={styles.barLabels} aria-hidden="true">
        {data.months.map((m) => (
          <span key={m.month}>{monthLabel(m.month)}</span>
        ))}
      </div>
    </figure>
  );
}


function Muted({ children }: { children: ReactNode }) {
  return <p className={styles.cardEmpty}>{children}</p>;
}
