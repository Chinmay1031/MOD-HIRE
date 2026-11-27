import { useState } from 'react';
import { useSearchParams } from 'react-router-dom';
import { agencyApi } from '@/features/agency/api';
import { AgencyPage } from '@/features/agency/components/AgencyPage';
import { RecordForm, StatusBadge, Tabs } from '@/features/agency/components/forms';
import { COUNTRY_CHOICES, labelOf, useAction, type FieldSpec } from '@/features/agency/formUtils';
import { dateRange, money } from '@/features/agency/format';
import type { AgencyEvent, AgencyOptions } from '@/features/agency/types';
import { useCommunity } from '@/features/community/context';
import { Empty, Loading, LoadFailed } from '@/features/community/components/States';
import type { Choice } from '@/features/community/types';
import { useLoad } from '@/features/community/useLoad';
import styles from '@/features/agency/Agency.module.css';

type Tab = 'upcoming' | 'staffing' | 'past';
const TABS: { key: Tab; label: string }[] = [
  { key: 'upcoming', label: 'Upcoming & running' },
  { key: 'staffing', label: 'Staffing' },
  { key: 'past', label: 'Past' },
];

const TONE: Record<AgencyEvent['status'], 'live' | 'warn' | 'off' | undefined> = {
  planning: undefined,
  pending_confirmation: 'warn',
  confirmed: 'live',
  completed: 'off',
  cancelled: 'off',
};

/** /agency/events — events the agency runs or staffs (not the public HIRE.MOD calendar). */
export function AgencyEventsPage() {
  const [params, setParams] = useSearchParams();
  const tab = (TABS.some((t) => t.key === params.get('tab')) ? params.get('tab') : 'upcoming') as Tab;
  const options = useLoad(() => agencyApi.options(), []);
  const { can } = useCommunity();
  const people = useLoad(() => (can(['team.view', 'events.manage']) ? agencyApi.people() : Promise.resolve([])), []);
  const staffChoices: Choice[] = (people.data ?? []).map((p) => ({ value: p.id, label: p.name }));

  return (
    <AgencyPage
      id="agency-events-title"
      eyebrow="Agency events"
      title="Agency events"
      lead="Shows, presentations and launches your agency organises or staffs: planning, client confirmation and who works them."
      permission={['events.view']}
    >
      <Tabs label="Show" tabs={TABS} value={tab} onChange={(t) => setParams({ tab: t }, { replace: true })} />
      <div id="tab-panel" role="tabpanel" aria-labelledby={`tab-${tab}`} className={styles.block}>
        {!options.data ? (
          <Loading label="Loading…" />
        ) : (
          <Events key={tab} tab={tab} options={options.data} staff={staffChoices} />
        )}
      </div>
    </AgencyPage>
  );
}

function Events({ tab, options, staff }: { tab: Tab; options: AgencyOptions; staff: Choice[] }) {
  const { can } = useCommunity();
  const canManage = can(['events.manage']);
  const rows = useLoad(() => agencyApi.events.list({ when: tab === 'past' ? 'past' : 'upcoming' }), [tab]);
  const [editing, setEditing] = useState<string | null>(null);
  const [error, setError] = useState<string | null>(null);
  const run = useAction(setError);

  const fields: FieldSpec[] = [
    { name: 'title', label: 'Event', kind: 'text', required: true, wide: true },
    { name: 'client_name', label: 'Client', kind: 'text', max: 120 },
    { name: 'venue', label: 'Venue', kind: 'text', max: 160 },
    { name: 'city', label: 'City', kind: 'text', max: 100 },
    { name: 'country', label: 'Country', kind: 'select', blank: 'Choose…', options: COUNTRY_CHOICES },
    { name: 'starts_at', label: 'Starts', kind: 'datetime', required: true },
    { name: 'ends_at', label: 'Ends', kind: 'datetime', required: true },
    { name: 'status', label: 'Status', kind: 'select', required: true, options: options.event_statuses },
    { name: 'progress', label: 'Progress (%)', kind: 'number' },
    { name: 'staff_needed', label: 'Staff needed', kind: 'number' },
    { name: 'budget_amount', label: 'Budget', kind: 'number' },
    { name: 'currency', label: 'Currency', kind: 'select', required: true, options: options.currencies },
    { name: 'staff_ids', label: 'Staff', kind: 'multi', options: staff },
    { name: 'notes', label: 'Notes', kind: 'textarea' },
  ];
  const staffOnly: FieldSpec[] = [
    { name: 'staff_needed', label: 'Staff needed', kind: 'number' },
    { name: 'staff_ids', label: 'Staff', kind: 'multi', options: staff },
  ];
  const toBody = (body: Record<string, unknown>) => ({
    ...body,
    progress: body.progress === null || body.progress === undefined ? undefined : Number(body.progress),
    staff_needed: body.staff_needed === null || body.staff_needed === undefined ? undefined : Number(body.staff_needed),
  });

  const list = rows.data?.results ?? [];
  const shown = tab === 'staffing' ? list.filter((e) => e.status !== 'cancelled' && e.status !== 'completed') : list;

  return (
    <>
      {error && (
        <p className={styles.formError} role="alert">
          {error}
        </p>
      )}
      {canManage && tab === 'upcoming' && (
        <details className={styles.editPanel}>
          <summary>
            <strong>Create an event</strong>
          </summary>
          <RecordForm
            label="Create an event"
            fields={fields}
            initial={{ status: 'planning', currency: 'EUR', progress: 0, staff_needed: 0 }}
            submitLabel="Create event"
            onSubmit={async (body) => {
              await agencyApi.events.create(toBody(body));
              rows.retry();
            }}
          />
        </details>
      )}
      {rows.error ? (
        <LoadFailed message={rows.error} onRetry={rows.retry} />
      ) : !rows.data ? (
        <Loading label="Loading events…" />
      ) : shown.length === 0 ? (
        <Empty title={tab === 'past' ? 'No past events' : 'No events planned'} />
      ) : (
        <ul className={styles.list}>
          {shown.map((e) => {
            const short = e.staff_needed > e.staff.length;
            return (
              <li key={e.id} style={{ flexDirection: 'column', alignItems: 'stretch' }}>
                <div className={styles.recordHead}>
                  <strong>{e.title}</strong>
                  <span className={styles.actions}>
                    <StatusBadge label={labelOf(options.event_statuses, e.status)} tone={TONE[e.status]} />
                    {tab === 'staffing' && (
                      <StatusBadge label={`${e.staff.length}/${e.staff_needed} staffed`} tone={short ? 'warn' : 'live'} />
                    )}
                    {canManage && (
                      <>
                        <button type="button" className={styles.textButton} onClick={() => setEditing(editing === e.id ? null : e.id)} aria-expanded={editing === e.id}>
                          {editing === e.id ? 'Close' : tab === 'staffing' ? 'Assign staff' : 'Edit'}
                        </button>
                        {tab !== 'staffing' && (
                          <button type="button" className={styles.textButton} data-tone="danger" onClick={() => window.confirm(`Delete “${e.title}”?`) && run(() => agencyApi.events.remove(e.id), rows.retry)}>
                            Delete
                          </button>
                        )}
                      </>
                    )}
                  </span>
                </div>
                <span className={styles.recordMeta}>
                  <span>{dateRange(e.starts_at, e.ends_at)}</span>
                  {(e.venue || e.city) && <span>{[e.venue, e.city].filter(Boolean).join(', ')}</span>}
                  {e.client_name && <span>{e.client_name}</span>}
                  {e.budget_amount && <span>Budget {money(e.budget_amount, e.currency)}</span>}
                  <span>{e.staff.length ? `Staff: ${e.staff.map((s) => s.name).join(', ')}` : 'No staff yet'}</span>
                </span>
                <span className={styles.progress} role="img" aria-label={`${e.progress}% done`} style={{ width: '100%', maxWidth: '18rem' }}>
                  <span style={{ width: `${e.progress}%` }} />
                </span>
                {editing === e.id && (
                  <div className={styles.editPanel}>
                    <RecordForm
                      label={`Edit ${e.title}`}
                      fields={tab === 'staffing' ? staffOnly : fields}
                      initial={e as unknown as Record<string, unknown>}
                      editing
                      submitLabel="Save"
                      onCancel={() => setEditing(null)}
                      onSubmit={async (body) => {
                        await agencyApi.events.update(e.id, toBody(body));
                        setEditing(null);
                        rows.retry();
                      }}
                    />
                  </div>
                )}
              </li>
            );
          })}
        </ul>
      )}
    </>
  );
}
