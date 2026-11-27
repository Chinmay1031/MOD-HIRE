import { ArrowLeft } from 'lucide-react';
import { useMemo, useState, type ReactNode } from 'react';
import { Link, useNavigate } from 'react-router-dom';
import { money, monthLabel } from '@/features/agency/format';
import { useCommunity } from '@/features/community/context';
import { Empty, Loading, LoadFailed } from '@/features/community/components/States';
import { formatDate } from '@/features/community/format';
import { useLoad } from '@/features/community/useLoad';
import { hiringApi } from '@/features/hiring/api';
import type { HireBooking, HireGroup, WorkOverview } from '@/features/hiring/types';
import { ApiError } from '@/features/registration/api';
import { jobPath, PATHS, publicProfilePath } from '@/routes/paths';
import community from '@/features/community/Community.module.css';
import styles from '@/features/hiring/Hiring.module.css';

type Section = 'payments' | 'stats' | 'archive';
const SECTIONS: { key: Section; label: string }[] = [
  { key: 'payments', label: 'Payments' },
  { key: 'stats', label: 'Previous work' },
  { key: 'archive', label: 'Professional archive' },
];

/**
 * /hire/work — Work & Payments for clients: what they paid and still owe for
 * the people they hired, statistics, and everyone they worked with. Every
 * figure comes from their own confirmed bookings; nothing is estimated.
 */
export function WorkPaymentsPage() {
  const { account } = useCommunity();
  const data = useLoad(() => (account.role === 'client' ? hiringApi.overview() : Promise.resolve(null)), [account.role]);
  const [section, setSection] = useState<Section>('payments');

  return (
    <div className={community.pageStack}>
      <Link to={PATHS.home} className={community.backLink}>
        <ArrowLeft size={16} aria-hidden="true" /> Back to Hire Work
      </Link>
      <header className={community.sectionHead} data-tone="dark">
        <div>
          <p className={community.eyebrow}>02 · Work & Payments</p>
          <h1 className={community.sectionTitle}>Work & Payments</h1>
          <p className={community.sectionLead}>Payments, completed projects and the professionals you’ve worked with.</p>
        </div>
      </header>
      <div className={styles.sheet}>
        {account.role !== 'client' ? (
          <Empty title="Work & Payments is for client accounts" />
        ) : data.error ? (
          <LoadFailed message={data.error} onRetry={data.retry} />
        ) : !data.data ? (
          <Loading label="Loading…" />
        ) : (
          <>
            <div className={styles.filters} role="tablist" aria-label="Section">
              {SECTIONS.map((s) => (
                <button key={s.key} type="button" role="tab" aria-selected={section === s.key} onClick={() => setSection(s.key)}>
                  {s.label}
                </button>
              ))}
            </div>
            {section === 'payments' && <Payments data={data.data} onChanged={data.retry} />}
            {section === 'stats' && <Stats data={data.data} />}
            {section === 'archive' && <Archive data={data.data} />}
          </>
        )}
      </div>
    </div>
  );
}

function Stat({ label, children }: { label: string; children: ReactNode }) {
  return (
    <div className={styles.stat}>
      <span className={styles.kicker}>{label}</span>
      <span className={styles.statValue}>{children}</span>
    </div>
  );
}

function Payments({ data, onChanged }: { data: WorkOverview; onChanged: () => void }) {
  const [error, setError] = useState<string | null>(null);
  const [busy, setBusy] = useState<string | null>(null);
  const { totals, history } = data.payments;

  async function mark(b: HireBooking, paid: boolean) {
    setBusy(b.id);
    setError(null);
    try {
      await hiringApi.recordPayment(b.id, paid);
      onChanged();
    } catch (err) {
      setError(err instanceof ApiError ? err.message : 'Could not save. Try again.');
    } finally {
      setBusy(null);
    }
  }

  if (history.length === 0) {
    return (
      <Empty title="No payments yet">
        When you confirm a professional for a job, the booking and its agreed price appear here, ready to record as paid.
      </Empty>
    );
  }
  return (
    <section className={styles.step} aria-label="Payments">
      <div className={styles.stats}>
        {totals.map((t) => (
          <Stat key={`${t.currency}-paid`} label={`Paid · ${t.currency}`}>
            {money(t.paid, t.currency)}
            <span className={styles.sub}>{t.paid_count} completed payments</span>
          </Stat>
        ))}
        {totals.map((t) => (
          <Stat key={`${t.currency}-pending`} label={`Pending · ${t.currency}`}>
            {money(t.pending, t.currency)}
            <span className={styles.sub}>{t.pending_count} to pay</span>
          </Stat>
        ))}
      </div>
      <p className={styles.note}>
        Amounts are the prices agreed in each booking. HIRE.MOD doesn’t process payments: mark a booking as paid when you’ve paid it.
      </p>
      {error && (
        <p className={styles.error} role="alert">
          {error}
        </p>
      )}
      <div className={styles.tableWrap}>
        <table className={styles.table}>
          <caption className={styles.srOnly}>Payment history</caption>
          <thead>
            <tr>
              <th scope="col">Project</th>
              <th scope="col">Professional</th>
              <th scope="col">Date</th>
              <th scope="col">Amount</th>
              <th scope="col">Payment</th>
            </tr>
          </thead>
          <tbody>
            {history.map((b) => (
              <tr key={b.id}>
                <td>{b.job_id ? <Link to={jobPath(b.job_id)}>{b.title}</Link> : b.title}</td>
                <td>{b.professional.name}</td>
                <td>{formatDate(b.starts_at, true)}</td>
                <td>{b.amount ? money(b.amount, b.currency) : '—'}</td>
                <td>
                  {b.payment_status === 'paid' ? (
                    <span className={styles.paid}>
                      Paid{b.paid_at ? ` · ${formatDate(b.paid_at, true)}` : ''}{' '}
                      <button type="button" className={styles.link} disabled={busy === b.id} onClick={() => mark(b, false)}>
                        Undo
                      </button>
                    </span>
                  ) : (
                    <button type="button" className={styles.secondary} disabled={busy === b.id} onClick={() => mark(b, true)}>
                      Mark as paid
                    </button>
                  )}
                </td>
              </tr>
            ))}
          </tbody>
        </table>
      </div>
    </section>
  );
}

function Stats({ data }: { data: WorkOverview }) {
  const { stats } = data;
  const spent = data.payments.totals;
  const maxHires = Math.max(1, ...stats.months.map((m) => m.hires));
  const maxSpent = Math.max(1, ...stats.months.map((m) => Number(m.spent)));
  const hasActivity = stats.months.some((m) => m.hires > 0 || Number(m.spent) > 0);
  return (
    <section className={styles.step} aria-label="Previous work">
      <div className={styles.stats}>
        <Stat label="Completed jobs">{stats.completed_jobs}</Stat>
        <Stat label="Professionals hired">{stats.professionals_hired}</Stat>
        {spent.length === 0 ? (
          <Stat label="Total expenditure">—</Stat>
        ) : (
          spent.map((t) => (
            <Stat key={t.currency} label={`Total expenditure · ${t.currency}`}>
              {money(t.paid, t.currency)}
            </Stat>
          ))
        )}
      </div>
      {!hasActivity ? (
        <Empty title="No activity in the last 12 months yet" />
      ) : (
        <div className={styles.twoCharts}>
          <MiniBars title="Hires per month" months={stats.months} value={(m) => m.hires} max={maxHires} format={(v) => String(v)} />
          <MiniBars
            title={`Spending per month · ${stats.currency}`}
            months={stats.months}
            value={(m) => Number(m.spent)}
            max={maxSpent}
            format={(v) => money(v, stats.currency)}
          />
        </div>
      )}
    </section>
  );
}

/** One series per chart (no second axis); every bar has a tooltip and a text label. */
function MiniBars<T extends { month: string }>({
  title,
  months,
  value,
  max,
  format,
}: {
  title: string;
  months: T[];
  value: (m: T) => number;
  max: number;
  format: (v: number) => string;
}) {
  return (
    <figure className={styles.chart}>
      <figcaption className={styles.kicker}>{title}</figcaption>
      <div className={styles.bars} role="list" aria-label={title}>
        {months.map((m) => {
          const v = value(m);
          const label = `${monthLabel(m.month, true)}: ${format(v)}`;
          return (
            <div key={m.month} role="listitem" tabIndex={0} title={label} aria-label={label} className={styles.barCol}>
              <span className={styles.bar} style={{ height: `${(v / max) * 100}%` }} />
            </div>
          );
        })}
      </div>
      <div className={styles.barLabels} aria-hidden="true">
        {months.map((m, i) => (
          <span key={m.month}>{i % 2 === 0 ? monthLabel(m.month) : ''}</span>
        ))}
      </div>
    </figure>
  );
}

const groupOf = (role: string): HireGroup => (role === 'model' ? 'models' : 'creatives');

function Archive({ data }: { data: WorkOverview }) {
  const navigate = useNavigate();
  const [q, setQ] = useState('');
  const [role, setRole] = useState('');
  const roles = useMemo(() => [...new Set(data.archive.map((a) => a.professional.role_label))], [data.archive]);
  const shown = data.archive.filter(
    (a) => (!role || a.professional.role_label === role) && (!q || a.professional.name.toLowerCase().includes(q.toLowerCase())),
  );
  if (data.archive.length === 0) {
    return <Empty title="Nobody here yet">Professionals you hire are kept here, so you can find and hire them again.</Empty>;
  }
  return (
    <section className={styles.step} aria-label="Professional archive">
      <div className={styles.searchRow}>
        <label className={styles.field}>
          <span>Search</span>
          <input value={q} onChange={(e) => setQ(e.target.value)} />
        </label>
        <label className={styles.field}>
          <span>Category</span>
          <select value={role} onChange={(e) => setRole(e.target.value)}>
            <option value="">All</option>
            {roles.map((r) => (
              <option key={r}>{r}</option>
            ))}
          </select>
        </label>
      </div>
      {shown.length === 0 ? (
        <Empty title="Nobody matches" />
      ) : (
        <ul className={styles.proGrid}>
          {shown.map(({ professional: p, collaborations, last_date, projects }) => (
            <li key={p.id} className={styles.proCard}>
              {p.photo ? <img src={p.photo} alt="" className={styles.avatar} /> : <span className={styles.avatar} aria-hidden="true" />}
              <strong>{p.name}</strong>
              <span className={styles.sub}>{[p.role_label, p.specializations.slice(0, 2).join(', ')].filter(Boolean).join(' · ')}</span>
              <span className={styles.sub}>
                {collaborations} {collaborations === 1 ? 'collaboration' : 'collaborations'} · last {formatDate(last_date, true)}
              </span>
              <span className={styles.sub}>{projects.slice(0, 3).join(', ')}</span>
              <span className={styles.actions}>
                {p.is_published && (
                  <Link to={publicProfilePath(p.role, p.id)} className={styles.secondary}>
                    View profile
                  </Link>
                )}
                {p.is_published && (
                  <button
                    type="button"
                    className={styles.primary}
                    onClick={() =>
                      navigate(PATHS.findHire, {
                        state: { hireAgain: { id: p.id, name: p.name, role: p.role, role_label: p.role_label, photo: p.photo, city: p.city, group: groupOf(p.role) } },
                      })
                    }
                  >
                    Hire again
                  </button>
                )}
              </span>
            </li>
          ))}
        </ul>
      )}
    </section>
  );
}
