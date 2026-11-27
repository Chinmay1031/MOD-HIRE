import { useState } from 'react';
import { Link } from 'react-router-dom';
import { agencyApi } from '@/features/agency/api';
import { AgencyPage } from '@/features/agency/components/AgencyPage';
import { RecordForm, StatusBadge } from '@/features/agency/components/forms';
import { labelOf, useAction, type FieldSpec } from '@/features/agency/formUtils';
import { dateRange } from '@/features/agency/format';
import type { Production } from '@/features/agency/types';
import { useCommunity } from '@/features/community/context';
import { Empty, Loading, LoadFailed } from '@/features/community/components/States';
import { useLoad } from '@/features/community/useLoad';
import { PATHS } from '@/routes/paths';
import styles from '@/features/agency/Agency.module.css';

const TONE: Record<Production['status'], 'live' | 'warn' | 'off' | undefined> = {
  requested: 'warn',
  planned: undefined,
  in_production: 'live',
  post_production: 'live',
  delivered: 'off',
  cancelled: 'off',
};

const CREW_STATUS: Record<string, string> = { offered: 'offer sent', accepted: 'booked' };

/** /agency/productions — photo and video productions, their shoots and crews. */
export function ProductionsPage() {
  const { can } = useCommunity();
  const canManage = can(['productions.manage']);
  const canBook = can(['productions.manage', 'bookings.manage']);
  const [status, setStatus] = useState('');
  const rows = useLoad(() => agencyApi.productions.list({ status }), [status]);
  const options = useLoad(() => agencyApi.options(), []);
  const people = useLoad(() => (canManage ? agencyApi.people() : Promise.resolve([])), [canManage]);
  const [editing, setEditing] = useState<string | null>(null);
  const [error, setError] = useState<string | null>(null);
  const run = useAction(setError);

  const o = options.data;
  const fields: FieldSpec[] = o
    ? [
        { name: 'title', label: 'Production', kind: 'text', required: true, wide: true },
        { name: 'client_name', label: 'Client', kind: 'text', max: 120 },
        { name: 'kind', label: 'Type', kind: 'select', required: true, options: o.production_kinds },
        { name: 'status', label: 'Status', kind: 'select', required: true, options: o.production_statuses },
        { name: 'shoot_starts_at', label: 'Shoot starts', kind: 'datetime' },
        { name: 'shoot_ends_at', label: 'Shoot ends', kind: 'datetime' },
        { name: 'location', label: 'Location', kind: 'text', max: 160 },
        { name: 'progress', label: 'Progress (%)', kind: 'number' },
        { name: 'team_ids', label: 'Agency staff on it', kind: 'multi', options: (people.data ?? []).map((p) => ({ value: p.id, label: p.name })) },
        { name: 'notes', label: 'Notes', kind: 'textarea' },
      ]
    : [];
  const toBody = (body: Record<string, unknown>) => ({
    ...body,
    progress: body.progress === null || body.progress === undefined ? undefined : Number(body.progress),
  });

  return (
    <AgencyPage
      id="productions-title"
      eyebrow="Productions"
      title="Productions"
      lead="Photo and video productions from request to delivery. Photographers and videomakers are booked onto them with a normal offer."
      permission={['productions.view']}
    >
      {error && (
        <p className={styles.formError} role="alert">
          {error}
        </p>
      )}
      {canManage && o && (
        <details className={styles.editPanel}>
          <summary>
            <strong>New production</strong>
          </summary>
          <RecordForm
            label="New production"
            fields={fields}
            initial={{ kind: 'photo', status: 'requested', progress: 0 }}
            submitLabel="Create production"
            onSubmit={async (body) => {
              await agencyApi.productions.create(toBody(body));
              rows.retry();
            }}
          />
        </details>
      )}
      <div className={styles.filters} role="group" aria-label="Filters">
        <label className={styles.control}>
          Status
          <select value={status} onChange={(e) => setStatus(e.target.value)}>
            <option value="">All</option>
            {(o?.production_statuses ?? []).map((s) => (
              <option key={s.value} value={s.value}>
                {s.label}
              </option>
            ))}
          </select>
        </label>
      </div>
      {rows.error ? (
        <LoadFailed message={rows.error} onRetry={rows.retry} />
      ) : !rows.data || !o ? (
        <Loading label="Loading productions…" />
      ) : rows.data.results.length === 0 ? (
        <Empty title="No productions here" />
      ) : (
        <ul className={styles.list}>
          {rows.data.results.map((p) => (
            <li key={p.id} style={{ flexDirection: 'column', alignItems: 'stretch' }}>
              <div className={styles.recordHead}>
                <strong>{p.title}</strong>
                <span className={styles.actions}>
                  <StatusBadge label={labelOf(o.production_statuses, p.status)} tone={TONE[p.status]} />
                  {canBook && p.status !== 'delivered' && p.status !== 'cancelled' && (
                    <Link to={`${PATHS.agencyCreatives}?production=${p.id}`} className={`${styles.ghostButton} ${styles.small}`}>
                      Book PH/VM
                    </Link>
                  )}
                  {canManage && (
                    <>
                      <button type="button" className={styles.textButton} onClick={() => setEditing(editing === p.id ? null : p.id)} aria-expanded={editing === p.id}>
                        {editing === p.id ? 'Close' : 'Edit'}
                      </button>
                      <button type="button" className={styles.textButton} data-tone="danger" onClick={() => window.confirm(`Delete “${p.title}”?`) && run(() => agencyApi.productions.remove(p.id), rows.retry)}>
                        Delete
                      </button>
                    </>
                  )}
                </span>
              </div>
              <span className={styles.recordMeta}>
                <span>{labelOf(o.production_kinds, p.kind)}</span>
                <span>{p.shoot_starts_at && p.shoot_ends_at ? dateRange(p.shoot_starts_at, p.shoot_ends_at) : 'Shoot date to be set'}</span>
                {p.location && <span>{p.location}</span>}
                {p.client_name && <span>{p.client_name}</span>}
                <span>
                  Crew: {p.crew.length ? p.crew.map((c) => `${c.name} (${CREW_STATUS[c.status] ?? c.status})`).join(', ') : 'nobody booked yet'}
                </span>
                {p.team.length > 0 && <span>Staff: {p.team.map((m) => m.name).join(', ')}</span>}
              </span>
              <span className={styles.progress} role="img" aria-label={`${p.progress}% done`} style={{ width: '100%', maxWidth: '18rem' }}>
                <span style={{ width: `${p.progress}%` }} />
              </span>
              {editing === p.id && (
                <div className={styles.editPanel}>
                  <RecordForm
                    label={`Edit ${p.title}`}
                    fields={fields}
                    initial={p as unknown as Record<string, unknown>}
                    editing
                    submitLabel="Save"
                    onCancel={() => setEditing(null)}
                    onSubmit={async (body) => {
                      await agencyApi.productions.update(p.id, toBody(body));
                      setEditing(null);
                      rows.retry();
                    }}
                  />
                </div>
              )}
            </li>
          ))}
        </ul>
      )}
    </AgencyPage>
  );
}
