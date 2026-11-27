import { useCommunity } from '@/features/community/context';
import { useCallback, useMemo, useState } from 'react';
import { agencyApi } from '@/features/agency/api';
import { AgencyPage } from '@/features/agency/components/AgencyPage';
import { AssignmentTable } from '@/features/agency/components/AssignmentTable';
import { MonthlyBars } from '@/features/agency/components/MonthlyBars';
import { isoDay, money } from '@/features/agency/format';
import type { Assignment } from '@/features/agency/types';
import { useLiveRefresh } from '@/features/agency/useLiveRefresh';
import { Empty, Loading, LoadFailed } from '@/features/community/components/States';
import { useLoad } from '@/features/community/useLoad';
import styles from '@/features/agency/Agency.module.css';

const BOOKING_STATES = [
  { value: 'working', label: 'Working now' },
  { value: 'upcoming', label: 'Upcoming' },
  { value: 'completed', label: 'Completed' },
  { value: 'offers', label: 'Offers' },
] as const;

function defaultRange() {
  const today = new Date();
  const from = new Date(today.getFullYear(), today.getMonth() - 5, 1);
  return { from: isoDay(from), to: isoDay(today) };
}

/** /agency/summary — the agency's finances, roster and bookings for a period. */
export function AgencySummaryPage() {
  const canSeeFinance = useCommunity().can(['finance.view']);
  const [filters, setFilters] = useState({ ...defaultRange(), group: 'all', state: 'working' });
  const summary = useLoad(
    () => agencyApi.summary({ from: filters.from, to: filters.to, group: filters.group }),
    [filters.from, filters.to, filters.group],
  );
  const bookings = useLoad(
    () => agencyApi.assignments({ state: filters.state, group: filters.group }),
    [filters.state, filters.group],
  );
  const options = useLoad(() => agencyApi.options(), []);
  const { retry: retrySummary } = summary;
  const { retry: retryBookings, setData: setBookings } = bookings;
  const refresh = useCallback(() => {
    retrySummary();
    retryBookings();
  }, [retrySummary, retryBookings]);
  useLiveRefresh(refresh);
  const set = (name: keyof typeof filters) => (e: { target: { value: string } }) =>
    setFilters((f) => ({ ...f, [name]: e.target.value }));

  const data = summary.data;
  const rosterTotal = useMemo(() => data?.roster.reduce((n, r) => n + r.active + r.inactive, 0) ?? 0, [data]);
  const onChanged = useCallback(
    (updated: Assignment) => {
      setBookings((d) => d && { ...d, results: d.results.map((r) => (r.id === updated.id ? updated : r)) });
      retrySummary();
    },
    [setBookings, retrySummary],
  );

  return (
    <AgencyPage
      id="summary-title"
      eyebrow="Summary"
      title="Agency overview"
      lead="How the agency is doing: bookings, fees, roster and team, for the period you choose."
      permission={['agency.overview']}
    >
      <div className={styles.filters} role="group" aria-label="Filters">
        <label className={styles.control}>
          From
          <input type="date" value={filters.from} max={filters.to} onChange={set('from')} />
        </label>
        <label className={styles.control}>
          To
          <input type="date" value={filters.to} min={filters.from} onChange={set('to')} />
        </label>
        <label className={styles.control}>
          Talent
          <select value={filters.group} onChange={set('group')}>
            <option value="all">All talent</option>
            <option value="models">Models</option>
            <option value="creatives">Photographers & videomakers</option>
          </select>
        </label>
      </div>

      {summary.error ? (
        <LoadFailed message={summary.error} onRetry={summary.retry} />
      ) : !data ? (
        <Loading label="Loading overview…" />
      ) : (
        <>
          {/* Booking fees are financial data: the server only sends them with finance access. */}
          {canSeeFinance && (
          <section className={styles.block} aria-labelledby="finance-title">
            <h2 id="finance-title" className={styles.blockTitle}>
              Finances
            </h2>
            <div className={styles.stats}>
              <div className={styles.stat}>
                <span className={styles.kicker}>Available balance</span>
                <span className={styles.statValue} data-missing>
                  Not connected yet
                </span>
              </div>
              {data.fees.length === 0 ? (
                <div className={styles.stat}>
                  <span className={styles.kicker}>Booking fees</span>
                  <span className={styles.statValue} data-missing>
                    None in this period
                  </span>
                </div>
              ) : (
                data.fees.flatMap((f) => [
                  <div key={`${f.currency}-paid`} className={styles.stat}>
                    <span className={styles.kicker}>Fees paid · {f.currency}</span>
                    <span className={styles.statValue}>{money(f.paid, f.currency)}</span>
                  </div>,
                  <div key={`${f.currency}-open`} className={styles.stat}>
                    <span className={styles.kicker}>Fees outstanding · {f.currency}</span>
                    <span className={styles.statValue}>{money(f.outstanding, f.currency)}</span>
                  </div>,
                ])
              )}
            </div>
            <p className={styles.note}>
              The balance needs a connected payment system, which HIRE.MOD doesn’t have yet. Fees are the amounts agreed in
              your bookings, by the payment status you record on each one; they aren’t bank transactions.
            </p>
          </section>
          )}

          <section className={styles.block} aria-labelledby="ops-title">
            <h2 id="ops-title" className={styles.blockTitle}>
              Operations
            </h2>
            <div className={styles.stats}>
              <Stat label="Working now" value={data.assignments.working} />
              <Stat label="Upcoming" value={data.assignments.upcoming} />
              <Stat label="Completed in period" value={data.assignments.completed} />
              <Stat label="Offers awaiting reply" value={data.assignments.open_offers} />
              <Stat label="Team on duty" value={`${data.team.on_duty} / ${data.team.active}`} />
            </div>
          </section>

          <div className={styles.twoCols}>
            <section className={styles.block} aria-labelledby="chart-title">
              <h2 id="chart-title" className={styles.blockTitle}>
                Completed bookings per month
              </h2>
              {data.assignments.completed === 0 ? (
                <p className={styles.note}>No bookings finished in this period.</p>
              ) : (
                <MonthlyBars months={data.monthly} />
              )}
            </section>
            <section className={styles.block} aria-labelledby="roster-title">
              <h2 id="roster-title" className={styles.blockTitle}>
                Registered talent
              </h2>
              {rosterTotal === 0 ? (
                <p className={styles.note}>Nobody has joined your roster yet. Talent join by accepting an agency invitation.</p>
              ) : (
                <div className={styles.tableWrap}>
                  <table className={styles.table}>
                    <caption className={styles.srOnly}>Roster by category</caption>
                    <thead>
                      <tr>
                        <th scope="col">Category</th>
                        <th scope="col" className={styles.num}>
                          Active
                        </th>
                        <th scope="col" className={styles.num}>
                          Inactive
                        </th>
                      </tr>
                    </thead>
                    <tbody>
                      {data.roster.map((r) => (
                        <tr key={r.role}>
                          <td>{r.label}s</td>
                          <td className={styles.num}>{r.active}</td>
                          <td className={styles.num}>{r.inactive}</td>
                        </tr>
                      ))}
                    </tbody>
                  </table>
                </div>
              )}
              <p className={styles.note}>Active: the account is enabled and registration is finished.</p>
            </section>
          </div>

          <section className={styles.block} aria-labelledby="recent-title">
            <h2 id="recent-title" className={styles.blockTitle}>
              Recently completed
            </h2>
            {data.recent.length === 0 ? (
              <p className={styles.note}>No bookings finished in this period.</p>
            ) : (
              <AssignmentTable rows={data.recent} options={options.data} onChanged={() => summary.retry()} showRole caption="Recently completed" />
            )}
          </section>

          {canSeeFinance && (
          <section className={styles.block} aria-labelledby="payments-title">
            <h2 id="payments-title" className={styles.blockTitle}>
              Booking fees in this period
            </h2>
            {data.payments.length === 0 ? (
              <p className={styles.note}>No bookings with a fee in this period.</p>
            ) : (
              <AssignmentTable rows={data.payments} options={options.data} onChanged={() => summary.retry()} showRole caption="Booking fees" />
            )}
          </section>
          )}
        </>
      )}

      <section className={styles.block} aria-labelledby="bookings-title">
        <div className={styles.blockHead}>
          <h2 id="bookings-title" className={styles.blockTitle}>
            Assignments
          </h2>
          <label className={styles.control} style={{ flex: '0 1 12rem' }}>
            Status
            <select value={filters.state} onChange={set('state')}>
              {BOOKING_STATES.map((s) => (
                <option key={s.value} value={s.value}>
                  {s.label}
                </option>
              ))}
            </select>
          </label>
        </div>
        {bookings.error ? (
          <LoadFailed message={bookings.error} onRetry={bookings.retry} />
        ) : !bookings.data ? (
          <Loading label="Loading assignments…" />
        ) : bookings.data.results.length === 0 ? (
          <Empty title="Nothing here">No assignments with this status.</Empty>
        ) : (
          <AssignmentTable rows={bookings.data.results} options={options.data} onChanged={onChanged} showRole caption="Assignments" />
        )}
      </section>
    </AgencyPage>
  );
}

function Stat({ label, value }: { label: string; value: number | string }) {
  return (
    <div className={styles.stat}>
      <span className={styles.kicker}>{label}</span>
      <span className={styles.statValue}>{value}</span>
    </div>
  );
}
