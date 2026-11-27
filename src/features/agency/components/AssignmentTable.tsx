import { useCommunity } from '@/features/community/context';
import { useState } from 'react';
import { place } from '@/features/community/format';
import { ApiError } from '@/features/registration/api';
import { agencyApi } from '../api';
import { dateRange, money, progress } from '../format';
import type { AgencyOptions, Assignment } from '../types';
import { Avatar } from './Avatar';
import styles from '../Agency.module.css';

const STATE_BADGE: Record<Assignment['state'], { label: string; tone?: string }> = {
  working: { label: 'Working', tone: 'live' },
  upcoming: { label: 'Upcoming' },
  completed: { label: 'Completed', tone: 'off' },
  offered: { label: 'Awaiting reply', tone: 'warn' },
  declined: { label: 'Declined', tone: 'off' },
  cancelled: { label: 'Cancelled', tone: 'off' },
};

const ROLE_LABEL: Record<string, string> = { model: 'Model', photographer: 'Photographer', videomaker: 'Videomaker' };

/**
 * Bookings with their paperwork. Contract and payment status are edited in
 * place; open offers and bookings that haven't finished can be cancelled.
 */
export function AssignmentTable({
  rows,
  options,
  onChanged,
  showRole = false,
  caption,
}: {
  rows: Assignment[];
  options?: AgencyOptions;
  onChanged: (updated: Assignment) => void;
  showRole?: boolean;
  caption: string;
}) {
  const [error, setError] = useState<string | null>(null);
  const [busy, setBusy] = useState<string | null>(null);

  async function update(row: Assignment, changes: Parameters<typeof agencyApi.updateAssignment>[1]) {
    setBusy(row.id);
    setError(null);
    try {
      onChanged(await agencyApi.updateAssignment(row.id, changes));
    } catch (err) {
      setError(err instanceof ApiError ? Object.values(err.fields)[0] || err.message : 'Could not save. Try again.');
    } finally {
      setBusy(null);
    }
  }

  const { can } = useCommunity();
  // Mirrors the server (agency/views.py): bookings are managed by booking
  // roles (or production roles for photographers/videomakers); payment status
  // also by finance.
  const canBook = (row: Assignment) =>
    can(['bookings.manage']) || (row.talent.role !== 'model' && can(['productions.manage']));
  const editable = (row: Assignment) => row.status === 'accepted' && !!options && canBook(row);
  const payable = (row: Assignment) => row.status === 'accepted' && !!options && can(['bookings.manage', 'finance.manage']);
  const cancellable = (row: Assignment) =>
    canBook(row) && (row.state === 'offered' || row.state === 'upcoming' || row.state === 'working');
  const labelOf = (list: { value: string; label: string }[] | undefined, value: string) =>
    list?.find((o) => o.value === value)?.label ?? '—';

  return (
    <>
      {error && (
        <p className={styles.formError} role="alert">
          {error}
        </p>
      )}
      <div className={styles.tableWrap}>
        <table className={styles.table}>
          <caption className={styles.srOnly}>{caption}</caption>
          <thead>
            <tr>
              <th scope="col">{showRole ? 'Professional' : 'Model'}</th>
              {showRole && <th scope="col">Role</th>}
              <th scope="col">Job</th>
              <th scope="col">Client</th>
              <th scope="col">Dates</th>
              <th scope="col">Location</th>
              <th scope="col">Status</th>
              <th scope="col">Contract</th>
              <th scope="col">Payment</th>
              <th scope="col" className={styles.num}>
                Fee
              </th>
              <th scope="col">
                <span className={styles.srOnly}>Actions</span>
              </th>
            </tr>
          </thead>
          <tbody>
            {rows.map((row) => {
              const badge = STATE_BADGE[row.state];
              const done = progress(row.starts_at, row.ends_at);
              return (
                <tr key={row.id}>
                  <td>
                    <span className={styles.person}>
                      <Avatar name={row.talent.name} photo={row.talent.photo} /> {row.talent.name}
                    </span>
                  </td>
                  {showRole && <td>{ROLE_LABEL[row.talent.role]}</td>}
                  <td>{row.title}</td>
                  <td>{row.client_name || '—'}</td>
                  <td>{dateRange(row.starts_at, row.ends_at)}</td>
                  <td>{place(row) || '—'}</td>
                  <td>
                    <span className={styles.badge} data-tone={badge.tone}>
                      {badge.label}
                    </span>
                    {row.state === 'working' && (
                      <span
                        className={styles.progress}
                        role="progressbar"
                        aria-label="Time elapsed"
                        aria-valuenow={Math.round(done * 100)}
                        aria-valuemin={0}
                        aria-valuemax={100}
                        style={{ marginLeft: 8 }}
                      >
                        <span style={{ width: `${done * 100}%` }} />
                      </span>
                    )}
                  </td>
                  <td>
                    {editable(row) ? (
                      <select
                        className={styles.inlineSelect}
                        aria-label={`Contract status for ${row.title}`}
                        value={row.contract_status}
                        disabled={busy === row.id}
                        onChange={(e) => update(row, { contract_status: e.target.value })}
                      >
                        {options!.contract_statuses.map((o) => (
                          <option key={o.value} value={o.value}>
                            {o.label}
                          </option>
                        ))}
                      </select>
                    ) : row.status === 'accepted' ? (
                      labelOf(options?.contract_statuses, row.contract_status)
                    ) : (
                      '—'
                    )}
                  </td>
                  <td>
                    {payable(row) ? (
                      <select
                        className={styles.inlineSelect}
                        aria-label={`Payment status for ${row.title}`}
                        value={row.payment_status}
                        disabled={busy === row.id}
                        onChange={(e) => update(row, { payment_status: e.target.value })}
                      >
                        {options!.payment_statuses.map((o) => (
                          <option key={o.value} value={o.value}>
                            {o.label}
                          </option>
                        ))}
                      </select>
                    ) : row.status === 'accepted' ? (
                      labelOf(options?.payment_statuses, row.payment_status)
                    ) : (
                      '—'
                    )}
                  </td>
                  <td className={styles.num}>{row.fee_amount ? money(row.fee_amount, row.currency) : '—'}</td>
                  <td>
                    {cancellable(row) && (
                      <button
                        type="button"
                        className={styles.textButton}
                        data-tone="danger"
                        disabled={busy === row.id}
                        onClick={() => {
                          if (window.confirm(`Cancel “${row.title}” with ${row.talent.name}?`)) update(row, { status: 'cancelled' });
                        }}
                      >
                        Cancel
                      </button>
                    )}
                  </td>
                </tr>
              );
            })}
          </tbody>
        </table>
      </div>
    </>
  );
}
