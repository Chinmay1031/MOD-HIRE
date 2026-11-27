import { useState } from 'react';
import { Link, useSearchParams } from 'react-router-dom';
import { agencyApi } from '@/features/agency/api';
import { AgencyPage } from '@/features/agency/components/AgencyPage';
import { Avatar } from '@/features/agency/components/Avatar';
import { RecordForm, StatusBadge, Tabs } from '@/features/agency/components/forms';
import { labelOf, useAction, type FieldSpec } from '@/features/agency/formUtils';
import { dateRange } from '@/features/agency/format';
import type { AgencyOptions, Casting, TalentApplication, TalentCard } from '@/features/agency/types';
import { useCommunity } from '@/features/community/context';
import { Empty, Loading, LoadFailed } from '@/features/community/components/States';
import { formatDate, formatDateTime } from '@/features/community/format';
import type { Choice } from '@/features/community/types';
import { useLoad } from '@/features/community/useLoad';
import { registrationApi } from '@/features/registration/api';
import type { Invitation } from '@/features/registration/types';
import { PATHS } from '@/routes/paths';
import styles from '@/features/agency/Agency.module.css';

type Tab = 'roster' | 'availability' | 'castings' | 'applications';

/** /agency/talent — the roster, availability, castings and applications. */
export function TalentPage() {
  const { can } = useCommunity();
  const [params, setParams] = useSearchParams();
  const tabs: { key: Tab; label: string }[] = [
    { key: 'roster', label: 'Roster' },
    { key: 'availability', label: 'Availability' },
    ...(can(['castings.view']) ? [{ key: 'castings' as Tab, label: 'Castings' }] : []),
    ...(can(['talent.view']) ? [{ key: 'applications' as Tab, label: 'Applications' }] : []),
  ];
  const tab = (tabs.some((t) => t.key === params.get('tab')) ? params.get('tab') : 'roster') as Tab;
  const options = useLoad(() => agencyApi.options(), []);
  const roster = useRoster();

  return (
    <AgencyPage
      id="talent-title"
      eyebrow="Talent"
      title="Talent"
      lead="The models, photographers and videomakers you represent, when they are free, their castings and new applications."
      permission={['talent.view', 'productions.view']}
    >
      <Tabs label="Show" tabs={tabs} value={tab} onChange={(t) => setParams({ tab: t }, { replace: true })} />
      <div id="tab-panel" role="tabpanel" aria-labelledby={`tab-${tab}`} className={styles.block}>
        {!options.data || !roster.loaded ? (
          <Loading label="Loading…" />
        ) : tab === 'roster' ? (
          <Roster people={roster.people} />
        ) : tab === 'availability' ? (
          <Availability options={options.data} roster={roster.choices} />
        ) : tab === 'castings' ? (
          <Castings options={options.data} roster={roster.choices} />
        ) : (
          <Applications options={options.data} />
        )}
      </div>
    </AgencyPage>
  );
}

/** Everyone on the roster (models, then photographers and videomakers). */
function useRoster() {
  const models = useLoad(() => agencyApi.talent({ group: 'models', scope: 'roster', size: 48 }), []);
  const creatives = useLoad(() => agencyApi.talent({ group: 'creatives', scope: 'roster', size: 48 }), []);
  const people: TalentCard[] = [...(models.data?.results ?? []), ...(creatives.data?.results ?? [])];
  const choices: Choice[] = people.map((p) => ({ value: p.id, label: `${p.name} · ${p.role_label}` }));
  return { people, choices, loaded: models.data !== undefined || models.error !== null };
}

function Roster({ people }: { people: TalentCard[] }) {
  const { can } = useCommunity();
  return (
    <>
      {can(['talent.manage']) && <InviteTalent />}
      {people.length === 0 ? (
        <Empty title="Nobody on your roster yet">Talent joins your roster by accepting your invitation.</Empty>
      ) : (
        <RosterTable people={people} />
      )}
    </>
  );
}

/** Invite someone to be represented; they accept from their own HIRE.MOD account. */
function InviteTalent() {
  const [notice, setNotice] = useState<string | null>(null);
  const fields: FieldSpec[] = [
    { name: 'email', label: 'Email', kind: 'email', required: true, max: 254 },
    {
      name: 'invited_role',
      label: 'As',
      kind: 'select',
      required: true,
      options: [
        { value: 'model', label: 'Model' },
        { value: 'photographer', label: 'Photographer' },
        { value: 'videomaker', label: 'Videomaker' },
      ],
    },
  ];
  return (
    <details className={styles.editPanel}>
      <summary>
        <strong>Invite talent to your roster</strong>
      </summary>
      {notice && (
        <p className={styles.note} role="status">
          {notice}
        </p>
      )}
      <RecordForm
        label="Invite talent"
        fields={fields}
        initial={{ invited_role: 'model' }}
        submitLabel="Send invitation"
        onSubmit={async (body) => {
          const sent = await registrationApi.invite(body.email as string, body.invited_role as Invitation['invited_role']);
          setNotice(`Invitation recorded for ${sent.email}. They see it when they sign in to HIRE.MOD.`);
        }}
      />
    </details>
  );
}

function RosterTable({ people }: { people: TalentCard[] }) {
  return (
    <>
      <p className={styles.actions}>
        <Link to={PATHS.agencyModels} className={`${styles.ghostButton} ${styles.small}`}>
          All models
        </Link>
        <Link to={PATHS.agencyCreatives} className={`${styles.ghostButton} ${styles.small}`}>
          All photographers & videomakers
        </Link>
      </p>
      <div className={styles.tableWrap}>
        <table className={styles.table}>
          <caption className={styles.srOnly}>Roster</caption>
          <thead>
            <tr>
              <th scope="col">Name</th>
              <th scope="col">Role</th>
              <th scope="col">City</th>
              <th scope="col">Now</th>
            </tr>
          </thead>
          <tbody>
            {people.map((p) => (
              <tr key={p.id}>
                <td>
                  <span className={styles.person}>
                    <Avatar name={p.name} photo={p.photo} /> {p.name}
                  </span>
                </td>
                <td>{p.role_label}</td>
                <td>{p.city || '—'}</td>
                <td>
                  {p.current_assignment ? (
                    <StatusBadge label={`Working · ${p.current_assignment.title}`} tone="live" />
                  ) : p.availability_label ? (
                    p.availability_label
                  ) : (
                    '—'
                  )}
                </td>
              </tr>
            ))}
          </tbody>
        </table>
      </div>
    </>
  );
}

function Availability({ options, roster }: { options: AgencyOptions; roster: Choice[] }) {
  const { can } = useCommunity();
  const canManage = can(['talent.manage', 'bookings.manage', 'productions.manage']);
  const blocks = useLoad(() => agencyApi.availability('talent'), []);
  const [error, setError] = useState<string | null>(null);
  const run = useAction(setError);
  const fields: FieldSpec[] = [
    { name: 'talent_id', label: 'Talent', kind: 'select', required: true, options: roster, wide: true },
    { name: 'kind', label: 'Type', kind: 'select', required: true, options: options.availability_kinds },
    { name: 'starts_at', label: 'From', kind: 'datetime', required: true },
    { name: 'ends_at', label: 'Until', kind: 'datetime', required: true },
    { name: 'note', label: 'Note', kind: 'text', max: 140, wide: true },
  ];
  return (
    <>
      <p className={styles.note}>
        Mark when someone can’t work (or is on hold). Everyone else on the roster who isn’t on a booking counts as available.
      </p>
      {error && (
        <p className={styles.formError} role="alert">
          {error}
        </p>
      )}
      {canManage && roster.length > 0 && (
        <RecordForm
          label="Add unavailability"
          fields={fields}
          initial={{ kind: 'unavailable' }}
          submitLabel="Save"
          onSubmit={async (body) => {
            await agencyApi.addAvailability(body as Parameters<typeof agencyApi.addAvailability>[0]);
            blocks.retry();
          }}
        />
      )}
      {blocks.error ? (
        <LoadFailed message={blocks.error} onRetry={blocks.retry} />
      ) : !blocks.data ? (
        <Loading label="Loading availability…" />
      ) : blocks.data.length === 0 ? (
        <p className={styles.note}>Nobody is marked unavailable.</p>
      ) : (
        <ul className={styles.list}>
          {blocks.data.map((b) => (
            <li key={b.id}>
              <StatusBadge label={labelOf(options.availability_kinds, b.kind)} tone={b.kind === 'hold' ? 'warn' : 'off'} />
              <span className={styles.grow}>
                <strong>{b.person.name}</strong> · {formatDateTime(b.starts_at)} – {formatDateTime(b.ends_at)}
                {b.note && ` · ${b.note}`}
              </span>
              {canManage && (
                <button type="button" className={styles.textButton} data-tone="danger" onClick={() => run(() => agencyApi.removeAvailability(b.id), blocks.retry)}>
                  Remove
                </button>
              )}
            </li>
          ))}
        </ul>
      )}
    </>
  );
}

const CASTING_TONE: Record<Casting['status'], 'live' | 'warn' | 'off' | undefined> = { planned: undefined, open: 'live', closed: 'off', cancelled: 'off' };

function Castings({ options, roster }: { options: AgencyOptions; roster: Choice[] }) {
  const { can } = useCommunity();
  const canManage = can(['castings.manage']);
  const rows = useLoad(() => agencyApi.castings.list(), []);
  const [editing, setEditing] = useState<string | null>(null);
  const [error, setError] = useState<string | null>(null);
  const run = useAction(setError);
  const fields: FieldSpec[] = [
    { name: 'title', label: 'Casting', kind: 'text', required: true, wide: true },
    { name: 'client_name', label: 'Client', kind: 'text', max: 120 },
    { name: 'starts_at', label: 'When', kind: 'datetime', required: true },
    { name: 'location', label: 'Where', kind: 'text', max: 160 },
    { name: 'status', label: 'Status', kind: 'select', required: true, options: options.casting_statuses },
    { name: 'talent_ids', label: 'Talent put forward', kind: 'multi', options: roster },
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
            <strong>Plan a casting</strong>
          </summary>
          <RecordForm label="Plan a casting" fields={fields} initial={{ status: 'planned' }} submitLabel="Save casting" onSubmit={async (body) => { await agencyApi.castings.create(body); rows.retry(); }} />
        </details>
      )}
      {rows.error ? (
        <LoadFailed message={rows.error} onRetry={rows.retry} />
      ) : !rows.data ? (
        <Loading label="Loading castings…" />
      ) : rows.data.results.length === 0 ? (
        <Empty title="No castings yet" />
      ) : (
        <ul className={styles.list}>
          {rows.data.results.map((c) => (
            <li key={c.id} style={{ flexDirection: 'column', alignItems: 'stretch' }}>
              <div className={styles.recordHead}>
                <strong>{c.title}</strong>
                <span className={styles.actions}>
                  <StatusBadge label={labelOf(options.casting_statuses, c.status)} tone={CASTING_TONE[c.status]} />
                  {canManage && (
                    <>
                      <button type="button" className={styles.textButton} onClick={() => setEditing(editing === c.id ? null : c.id)} aria-expanded={editing === c.id}>
                        {editing === c.id ? 'Close' : 'Edit'}
                      </button>
                      <button type="button" className={styles.textButton} data-tone="danger" onClick={() => window.confirm('Delete this casting?') && run(() => agencyApi.castings.remove(c.id), rows.retry)}>
                        Delete
                      </button>
                    </>
                  )}
                </span>
              </div>
              <span className={styles.recordMeta}>
                <span>{formatDateTime(c.starts_at)}</span>
                {c.location && <span>{c.location}</span>}
                {c.client_name && <span>{c.client_name}</span>}
                <span>{c.talents.length ? c.talents.map((t) => t.name).join(', ') : 'No talent put forward yet'}</span>
              </span>
              {editing === c.id && (
                <div className={styles.editPanel}>
                  <RecordForm label={`Edit ${c.title}`} fields={fields} initial={c as unknown as Record<string, unknown>} editing submitLabel="Save" onCancel={() => setEditing(null)} onSubmit={async (body) => { await agencyApi.castings.update(c.id, body); setEditing(null); rows.retry(); }} />
                </div>
              )}
            </li>
          ))}
        </ul>
      )}
    </>
  );
}

const APPLICATION_TONE: Record<TalentApplication['status'], 'live' | 'warn' | 'off' | undefined> = { new: 'warn', reviewing: undefined, accepted: 'live', rejected: 'off' };

function Applications({ options }: { options: AgencyOptions }) {
  const { can } = useCommunity();
  const canManage = can(['talent.manage']);
  const [status, setStatus] = useState('');
  const rows = useLoad(() => agencyApi.applications.list({ status }), [status]);
  const [error, setError] = useState<string | null>(null);
  const [notice, setNotice] = useState<string | null>(null);
  const run = useAction(setError);
  const fields: FieldSpec[] = [
    { name: 'name', label: 'Name', kind: 'text', required: true, max: 120 },
    { name: 'email', label: 'Email', kind: 'email', required: true, max: 254 },
    { name: 'role', label: 'Applying as', kind: 'select', required: true, options: options.application_roles },
    { name: 'portfolio_url', label: 'Portfolio link', kind: 'url', max: 200 },
    { name: 'message', label: 'Message', kind: 'textarea' },
  ];
  const decide = (a: TalentApplication, decision: 'review' | 'accept' | 'reject') =>
    run(async () => {
      const result = await agencyApi.decideApplication(a.id, decision);
      if (decision === 'accept') {
        setNotice(
          result.invited
            ? `${a.name} was invited to your roster. They join it when they accept from their HIRE.MOD account (they need one with ${a.email}).`
            : `${a.name} was accepted. An invitation to ${a.email} already exists.`,
        );
      }
    }, rows.retry);

  return (
    <>
      <p className={styles.note}>Record applications you receive (by email, at open calls…), then review them here.</p>
      {error && (
        <p className={styles.formError} role="alert">
          {error}
        </p>
      )}
      {notice && (
        <p className={styles.note} role="status">
          {notice}
        </p>
      )}
      {canManage && (
        <details className={styles.editPanel}>
          <summary>
            <strong>Record an application</strong>
          </summary>
          <RecordForm label="Record an application" fields={fields} initial={{ role: 'model' }} submitLabel="Save application" onSubmit={async (body) => { await agencyApi.applications.create(body); rows.retry(); }} />
        </details>
      )}
      <div className={styles.filters} role="group" aria-label="Filters">
        <label className={styles.control}>
          Status
          <select value={status} onChange={(e) => setStatus(e.target.value)}>
            <option value="">All</option>
            {options.application_statuses.map((s) => (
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
        <Loading label="Loading applications…" />
      ) : rows.data.results.length === 0 ? (
        <Empty title="No applications here" />
      ) : (
        <ul className={styles.list}>
          {rows.data.results.map((a) => (
            <li key={a.id} style={{ flexDirection: 'column', alignItems: 'stretch' }}>
              <div className={styles.recordHead}>
                <strong>
                  {a.name} · {labelOf(options.application_roles, a.role)}
                </strong>
                <span className={styles.actions}>
                  <StatusBadge label={labelOf(options.application_statuses, a.status)} tone={APPLICATION_TONE[a.status]} />
                  {canManage && (a.status === 'new' || a.status === 'reviewing') && (
                    <>
                      {a.status === 'new' && (
                        <button type="button" className={styles.textButton} onClick={() => decide(a, 'review')}>
                          Start review
                        </button>
                      )}
                      <button type="button" className={`${styles.button} ${styles.small}`} onClick={() => decide(a, 'accept')}>
                        Accept
                      </button>
                      <button type="button" className={styles.textButton} data-tone="danger" onClick={() => decide(a, 'reject')}>
                        Reject
                      </button>
                    </>
                  )}
                </span>
              </div>
              <span className={styles.recordMeta}>
                <span>{a.email}</span>
                {a.portfolio_url && (
                  <a href={a.portfolio_url} target="_blank" rel="noreferrer">
                    Portfolio
                  </a>
                )}
                <span>Received {formatDate(a.created_at, true)}</span>
                {a.decided_at && <span>Decided {dateRange(a.decided_at, a.decided_at)}</span>}
              </span>
              {a.message && <p className={styles.note}>{a.message}</p>}
            </li>
          ))}
        </ul>
      )}
    </>
  );
}
