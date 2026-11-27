import { useState } from 'react';
import { Link, useSearchParams } from 'react-router-dom';
import { agencyApi } from '@/features/agency/api';
import { AgencyPage } from '@/features/agency/components/AgencyPage';
import { RecordForm, StatusBadge, Tabs } from '@/features/agency/components/forms';
import { COUNTRY_CHOICES, labelOf, useAction, type FieldSpec } from '@/features/agency/formUtils';
import { dateRange, money } from '@/features/agency/format';
import type { AgencyOptions, BookingRequest } from '@/features/agency/types';
import { useCommunity } from '@/features/community/context';
import { Empty, Loading, LoadFailed } from '@/features/community/components/States';
import { formatDate } from '@/features/community/format';
import { useLoad } from '@/features/community/useLoad';
import { PATHS } from '@/routes/paths';
import { Bookings } from './HiringPage';
import styles from '@/features/agency/Agency.module.css';

type Tab = 'requests' | 'working' | 'upcoming' | 'completed' | 'offers';
const TABS: { key: Tab; label: string }[] = [
  { key: 'requests', label: 'Client requests' },
  { key: 'working', label: 'Running now' },
  { key: 'upcoming', label: 'Upcoming' },
  { key: 'completed', label: 'Completed' },
  { key: 'offers', label: 'Offers' },
];

/** /agency/bookings — client requests and every booking, for booking roles. */
export function BookingsPage() {
  const [params, setParams] = useSearchParams();
  const tab = (TABS.some((t) => t.key === params.get('tab')) ? params.get('tab') : 'requests') as Tab;
  const options = useLoad(() => agencyApi.options(), []);
  const { can } = useCommunity();

  return (
    <AgencyPage
      id="bookings-title"
      eyebrow="Bookings"
      title="Bookings"
      lead="Requests from clients, offers sent to talent, and every booking from start to payment."
      permission={['bookings.view']}
    >
      <Tabs label="Show" tabs={TABS} value={tab} onChange={(t) => setParams({ tab: t }, { replace: true })} />
      {can(['bookings.manage']) && (
        <p className={styles.actions}>
          <Link to={PATHS.agencyModels} className={`${styles.ghostButton} ${styles.small}`}>
            Book a model
          </Link>
          <Link to={PATHS.agencyCreatives} className={`${styles.ghostButton} ${styles.small}`}>
            Book a photographer or videomaker
          </Link>
        </p>
      )}
      <div id="tab-panel" role="tabpanel" aria-labelledby={`tab-${tab}`} className={styles.block}>
        {tab === 'requests' ? (
          options.data ? <Requests options={options.data} /> : <Loading label="Loading…" />
        ) : (
          <Bookings key={tab} group="all" state={tab} noun="talent" options={options.data} />
        )}
      </div>
    </AgencyPage>
  );
}

const STATUS_TONE: Record<BookingRequest['status'], 'live' | 'warn' | 'off'> = { new: 'warn', confirmed: 'live', rejected: 'off' };

function Requests({ options }: { options: AgencyOptions }) {
  const { can } = useCommunity();
  const canManage = can(['bookings.manage']);
  const [status, setStatus] = useState('new');
  const rows = useLoad(() => agencyApi.bookingRequests.list({ status }), [status]);
  const [error, setError] = useState<string | null>(null);
  const [deciding, setDeciding] = useState<BookingRequest | null>(null);
  const run = useAction(setError);

  const fields: FieldSpec[] = [
    { name: 'client_name', label: 'Client', kind: 'text', required: true, max: 120 },
    { name: 'client_email', label: 'Client email', kind: 'email', max: 254 },
    { name: 'title', label: 'What they need', kind: 'text', required: true, wide: true, max: 140 },
    { name: 'talent_group', label: 'Talent', kind: 'select', required: true, options: options.request_groups },
    { name: 'starts_at', label: 'Starts', kind: 'datetime', required: true },
    { name: 'ends_at', label: 'Ends', kind: 'datetime', required: true },
    { name: 'city', label: 'City', kind: 'text', max: 100 },
    { name: 'country', label: 'Country', kind: 'select', blank: 'Choose…', options: COUNTRY_CHOICES },
    { name: 'budget_amount', label: 'Budget', kind: 'number' },
    { name: 'currency', label: 'Currency', kind: 'select', required: true, options: options.currencies },
    { name: 'notes', label: 'Notes', kind: 'textarea' },
  ];

  return (
    <>
      {error && (
        <p className={styles.formError} role="alert">
          {error}
        </p>
      )}
      {canManage && (
        <details className={styles.editPanel}>
          <summary>
            <strong>Record a client request</strong>
          </summary>
          <RecordForm
            label="Record a client request"
            fields={fields}
            initial={{ talent_group: 'models', currency: 'EUR' }}
            submitLabel="Save request"
            onSubmit={async (body) => {
              await agencyApi.bookingRequests.create(body);
              setStatus('new');
              rows.retry();
            }}
          />
        </details>
      )}
      {deciding && <Confirm request={deciding} onClose={() => setDeciding(null)} onDone={() => { setDeciding(null); rows.retry(); }} />}

      <div className={styles.filters} role="group" aria-label="Filters">
        <label className={styles.control}>
          Status
          <select value={status} onChange={(e) => setStatus(e.target.value)}>
            <option value="">All</option>
            {options.request_statuses.map((s) => (
              <option key={s.value} value={s.value}>
                {s.label}
              </option>
            ))}
          </select>
        </label>
      </div>

      {rows.error ? (
        <LoadFailed message={rows.error} onRetry={rows.retry} />
      ) : !rows.data ? (
        <Loading label="Loading requests…" />
      ) : rows.data.results.length === 0 ? (
        <Empty title="No requests here">Record a request when a client asks for talent.</Empty>
      ) : (
        <ul className={styles.list}>
          {rows.data.results.map((r) => (
            <li key={r.id} style={{ flexDirection: 'column', alignItems: 'stretch' }}>
              <div className={styles.recordHead}>
                <strong>
                  {r.client_name} · {r.title}
                </strong>
                <span className={styles.actions}>
                  <StatusBadge label={labelOf(options.request_statuses, r.status)} tone={STATUS_TONE[r.status]} />
                  {canManage && r.status === 'new' && (
                    <>
                      <button type="button" className={`${styles.button} ${styles.small}`} onClick={() => setDeciding(r)}>
                        Confirm
                      </button>
                      <button
                        type="button"
                        className={styles.textButton}
                        data-tone="danger"
                        onClick={() => run(() => agencyApi.decideRequest(r.id, { decision: 'reject' }), rows.retry)}
                      >
                        Reject
                      </button>
                    </>
                  )}
                  {canManage && (
                    <button
                      type="button"
                      className={styles.textButton}
                      data-tone="danger"
                      onClick={() => window.confirm('Delete this request?') && run(() => agencyApi.bookingRequests.remove(r.id), rows.retry)}
                    >
                      Delete
                    </button>
                  )}
                </span>
              </div>
              <span className={styles.recordMeta}>
                <span>{labelOf(options.request_groups, r.talent_group)}</span>
                <span>{dateRange(r.starts_at, r.ends_at)}</span>
                {r.city && <span>{r.city}</span>}
                {r.budget_amount && <span>Budget {money(r.budget_amount, r.currency)}</span>}
                <span>Received {formatDate(r.created_at, true)}</span>
                {r.assignment_id && <span>Offer sent</span>}
              </span>
              {r.notes && <p className={styles.note}>{r.notes}</p>}
            </li>
          ))}
        </ul>
      )}
    </>
  );
}

/** Confirm a request, optionally sending one talent an offer for its dates. */
function Confirm({ request, onClose, onDone }: { request: BookingRequest; onClose: () => void; onDone: () => void }) {
  const group = request.talent_group === 'creatives' ? 'creatives' : 'models';
  const talent = useLoad(() => agencyApi.talent({ group, scope: 'available', size: 48 }), [group]);
  const options = (talent.data?.results ?? []).map((t) => ({ value: t.id, label: `${t.name}${t.on_roster ? ' · on your roster' : ''}` }));
  const fields: FieldSpec[] = [
    { name: 'talent_id', label: 'Send an offer to', kind: 'select', blank: 'Nobody yet (confirm only)', options, wide: true },
    { name: 'fee_amount', label: `Fee (${request.currency})`, kind: 'number' },
  ];
  return (
    <div className={styles.editPanel} role="dialog" aria-label={`Confirm ${request.title}`}>
      <p className={styles.blockTitle}>Confirm “{request.title}” for {request.client_name}</p>
      <p className={styles.note}>
        Choose who gets a booking offer for these dates; nothing is booked until they accept. The list leaves out
        anyone working right now; check the Talent page’s availability for the requested dates.
      </p>
      {talent.error ? (
        <LoadFailed message={talent.error} onRetry={talent.retry} />
      ) : !talent.data ? (
        <Loading label="Loading available talent…" />
      ) : (
        <RecordForm
          label="Confirm request"
          fields={fields}
          submitLabel="Confirm request"
          onCancel={onClose}
          onSubmit={async (body) => {
            await agencyApi.decideRequest(request.id, {
              decision: 'confirm',
              talent_id: (body.talent_id as string | null) ?? undefined,
              fee_amount: (body.fee_amount as string | null) ?? null,
            });
            onDone();
          }}
        />
      )}
    </div>
  );
}
