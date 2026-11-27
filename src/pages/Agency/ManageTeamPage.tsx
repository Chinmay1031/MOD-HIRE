import { useCallback, useState, type ReactNode } from 'react';
import { Link } from 'react-router-dom';
import { agencyApi } from '@/features/agency/api';
import { AgencyPage } from '@/features/agency/components/AgencyPage';
import { Avatar } from '@/features/agency/components/Avatar';
import { RecordForm, StatusBadge } from '@/features/agency/components/forms';
import { useAction, type FieldSpec } from '@/features/agency/formUtils';
import type { AgencyOptions, AgencyRole, Permission, TeamMember } from '@/features/agency/types';
import { useLiveRefresh } from '@/features/agency/useLiveRefresh';
import { useCommunity } from '@/features/community/context';
import { Loading, LoadFailed } from '@/features/community/components/States';
import { countryName, formatDateTime, formatTime } from '@/features/community/format';
import { useLoad } from '@/features/community/useLoad';
import { PERMISSION_LABEL } from '@/features/agency/labels';
import { PATHS } from '@/routes/paths';
import styles from '@/features/agency/Agency.module.css';

const VERIFICATION: Record<string, string> = { pending: 'Verification pending', verified: 'Verified', rejected: 'Not verified' };


/** /agency/team — the company, its people (roles, access, sign-ins) and their shifts. */
export function ManageTeamPage() {
  const { can } = useCommunity();
  const canManage = can(['team.manage']);
  const canAccess = can(['team.access']);
  const team = useLoad(() => agencyApi.team(), []);
  const shifts = useLoad(() => agencyApi.shifts(), []);
  const openTasks = useLoad(() => agencyApi.tasks({ scope: 'all', status: 'open', size: 1 }), []);
  const options = useLoad(() => agencyApi.options(), []);
  const { retry: retryTeam } = team;
  const { retry: retryShifts } = shifts;
  // "On duty" changes as shifts start and end.
  const refresh = useCallback(() => {
    retryTeam();
    retryShifts();
  }, [retryTeam, retryShifts]);
  useLiveRefresh(refresh);
  const [error, setError] = useState<string | null>(null);
  const [notice, setNotice] = useState<string | null>(null);
  const [editing, setEditing] = useState<string | null>(null);
  const run = useAction(setError);

  if (team.error) return <Frame><LoadFailed message={team.error} onRetry={team.retry} /></Frame>;
  if (!team.data) return <Frame><Loading label="Loading your company…" /></Frame>;

  const { company, members } = team.data;
  const active = members.filter((m) => m.is_active);
  const onDuty = members.filter((m) => m.on_duty);
  const nameOf = (id: string | null) => members.find((m) => m.id === id)?.name ?? 'Unassigned';

  return (
    <Frame>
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

      <section className={styles.block} aria-labelledby="company-title">
        <h2 id="company-title" className={styles.blockTitle}>
          {company.name}
        </h2>
        <div className={styles.stats}>
          <Stat label="Agency type" value={company.type || '—'} small />
          <Stat label="Location" value={[company.city, countryName(company.country)].filter(Boolean).join(', ') || '—'} small />
          <Stat label="Status" value={VERIFICATION[company.verification_status] ?? '—'} small />
          <Stat label="Team size" value={`${active.length} active · ${members.length} total`} small />
          <Stat label="On duty now" value={onDuty.length} />
        </div>
        {company.website && (
          <p className={styles.note}>
            <a href={company.website} target="_blank" rel="noreferrer">
              {company.website}
            </a>
          </p>
        )}
      </section>

      <section className={styles.block} aria-labelledby="members-title">
        <h2 id="members-title" className={styles.blockTitle}>
          Team members
        </h2>
        <p className={styles.note}>
          Each person’s role decides what they see and can do. Give someone a sign-in and they log in with their own email
          to their role’s workspace. You can only hand out roles and access you hold yourself.
        </p>
        {canManage && options.data && (
          <AddMember options={options.data} onAdded={() => team.retry()} />
        )}
        {members.length === 0 ? (
          <p className={styles.note}>No team members yet.</p>
        ) : (
          <div className={styles.tableWrap}>
            <table className={styles.table}>
              <caption className={styles.srOnly}>Team members</caption>
              <thead>
                <tr>
                  <th scope="col">Name</th>
                  <th scope="col">Role</th>
                  <th scope="col">Sign-in</th>
                  <th scope="col">Status</th>
                  <th scope="col" className={styles.num}>
                    Open tasks
                  </th>
                  <th scope="col">
                    <span className={styles.srOnly}>Actions</span>
                  </th>
                </tr>
              </thead>
              <tbody>
                {members.map((m) => (
                  <MemberRows
                    key={m.id}
                    member={m}
                    options={options.data}
                    openTasks={m.open_tasks}
                    canManage={canManage}
                    canAccess={canAccess}
                    editing={editing === m.id}
                    onEdit={() => setEditing(editing === m.id ? null : m.id)}
                    onChange={(changes) => run(() => agencyApi.updateMember(m.id, changes), team.retry)}
                    onInvite={() =>
                      run(
                        () => agencyApi.inviteMember(m.id),
                        () => {
                          setNotice(`Invitation sent to ${m.email}. The link is valid for 7 days.`);
                          team.retry();
                        },
                      )
                    }
                    onRevoke={() => {
                      if (window.confirm(`Remove ${m.name}’s sign-in? They won’t be able to log in any more.`)) {
                        run(() => agencyApi.revokeMember(m.id), team.retry);
                      }
                    }}
                    onRemove={() => {
                      if (window.confirm(`Remove ${m.name} from the team? Their shifts and sign-in are removed too.`)) {
                        run(() => agencyApi.removeMember(m.id), () => {
                          team.retry();
                          shifts.retry();
                          openTasks.retry();
                        });
                      }
                    }}
                  />
                ))}
              </tbody>
            </table>
          </div>
        )}
      </section>

      <div className={styles.twoCols}>
        <section className={styles.block} aria-labelledby="shifts-title">
          <h2 id="shifts-title" className={styles.blockTitle}>
            Shifts · now and next 14 days
          </h2>
          {canManage && active.length > 0 && <AddShift members={active} onAdded={refresh} />}
          {shifts.error ? (
            <LoadFailed message={shifts.error} onRetry={shifts.retry} />
          ) : !shifts.data ? (
            <Loading label="Loading shifts…" />
          ) : shifts.data.length === 0 ? (
            <p className={styles.note}>No shifts planned.</p>
          ) : (
            <ul className={styles.list}>
              {shifts.data.map((s) => {
                const running = new Date(s.starts_at).getTime() <= Date.now();
                return (
                  <li key={s.id}>
                    {running && <StatusBadge label="Now" tone="live" />}
                    <span className={styles.grow}>
                      <strong>{nameOf(s.member_id)}</strong> · {formatDateTime(s.starts_at)} – {formatTime(s.ends_at)}
                      {s.note && ` · ${s.note}`}
                    </span>
                    {canManage && (
                      <button
                        type="button"
                        className={styles.textButton}
                        data-tone="danger"
                        onClick={() => run(() => agencyApi.removeShift(s.id), refresh)}
                      >
                        Remove
                      </button>
                    )}
                  </li>
                );
              })}
            </ul>
          )}
        </section>

        <section className={styles.block} aria-labelledby="tasks-title">
          <h2 id="tasks-title" className={styles.blockTitle}>
            Tasks
          </h2>
          <p className={styles.note}>
            {openTasks.data ? `${openTasks.data.count} open tasks across the team. ` : ''}
            Tasks live in one place for every role, with priority, due dates and progress.
          </p>
          <div className={styles.actions}>
            <Link to={PATHS.agencyTasks} className={styles.button}>
              Open tasks
            </Link>
          </div>
        </section>
      </div>
    </Frame>
  );
}

function Frame({ children }: { children: ReactNode }) {
  return (
    <AgencyPage
      id="team-title"
      eyebrow="Manage team"
      title="Manage company"
      lead="Your company, the people who work in it, what each of them can access, and their shifts."
      permission={['team.view']}
    >
      {children}
    </AgencyPage>
  );
}

function Stat({ label, value, small = false }: { label: string; value: number | string; small?: boolean }) {
  return (
    <div className={styles.stat}>
      <span className={styles.kicker}>{label}</span>
      <span className={styles.statValue} data-missing={small || undefined}>
        {value}
      </span>
    </div>
  );
}

function MemberRows({
  member,
  options,
  openTasks,
  canManage,
  canAccess,
  editing,
  onEdit,
  onChange,
  onInvite,
  onRevoke,
  onRemove,
}: {
  member: TeamMember;
  options?: AgencyOptions;
  openTasks: number;
  canManage: boolean;
  canAccess: boolean;
  editing: boolean;
  onEdit: () => void;
  onChange: (changes: Parameters<typeof agencyApi.updateMember>[1]) => void;
  onInvite: () => void;
  onRevoke: () => void;
  onRemove: () => void;
}) {
  const { workspace } = useCommunity();
  const isMe = workspace?.member?.id === member.id;
  return (
    <>
      <tr>
        <td>
          <span className={styles.person}>
            <Avatar name={member.name} /> {member.name}
            {isMe && <StatusBadge label="You" />}
          </span>
          {member.email && <span className={styles.note}> {member.email}</span>}
          {member.department && <span className={styles.note}> · {member.department}</span>}
        </td>
        <td>
          {member.roles.map((r) => r.label).join(', ')}
          {member.granted_permissions.length > 0 && (
            <span className={styles.note}> + {member.granted_permissions.map((p) => PERMISSION_LABEL[p] ?? p).join(', ')}</span>
          )}
        </td>
        <td>
          {member.has_login ? (
            <StatusBadge label="Can sign in" tone="live" />
          ) : member.login_pending ? (
            <StatusBadge label="Invitation sent" tone="warn" />
          ) : (
            <StatusBadge label="No sign-in" tone="off" />
          )}
        </td>
        <td>
          {member.on_duty ? (
            <StatusBadge label="On duty" tone="live" />
          ) : member.is_active ? (
            <StatusBadge label="Active" />
          ) : (
            <StatusBadge label="Inactive" tone="off" />
          )}
        </td>
        <td className={styles.num}>{openTasks}</td>
        <td>
          {canManage && !isMe && (
            <span className={styles.actions} style={{ flexWrap: 'nowrap' }}>
              <button type="button" className={styles.textButton} onClick={onEdit} aria-expanded={editing}>
                {editing ? 'Close' : 'Edit access'}
              </button>
              <button type="button" className={styles.textButton} onClick={() => onChange({ is_active: !member.is_active })}>
                {member.is_active ? 'Deactivate' : 'Reactivate'}
              </button>
              <button type="button" className={styles.textButton} data-tone="danger" onClick={onRemove}>
                Remove
              </button>
            </span>
          )}
        </td>
      </tr>
      {editing && options && (
        <tr>
          <td colSpan={6}>
            <AccessEditor member={member} options={options} canAccess={canAccess} onChange={onChange} onInvite={onInvite} onRevoke={onRevoke} />
          </td>
        </tr>
      )}
    </>
  );
}

/** Roles, extra permissions and the sign-in of one member. */
function AccessEditor({
  member,
  options,
  canAccess,
  onChange,
  onInvite,
  onRevoke,
}: {
  member: TeamMember;
  options: AgencyOptions;
  canAccess: boolean;
  onChange: (changes: Parameters<typeof agencyApi.updateMember>[1]) => void;
  onInvite: () => void;
  onRevoke: () => void;
}) {
  const extra = new Set(member.additional_roles);
  const granted = new Set(member.granted_permissions);
  const toggle = <T,>(set: Set<T>, value: T, on: boolean) => {
    const next = new Set(set);
    if (on) next.add(value);
    else next.delete(value);
    return [...next];
  };
  return (
    <div className={`${styles.editPanel} ${styles.block}`}>
      <label className={styles.control} style={{ maxWidth: '22rem' }}>
        Main role
        <select value={member.role} onChange={(e) => onChange({ role: e.target.value as AgencyRole })}>
          {options.team_roles.map((r) => (
            <option key={r.value} value={r.value}>
              {r.label}
            </option>
          ))}
        </select>
      </label>
      <div className={styles.control}>
        <span>Also works as</span>
        <span className={styles.multi}>
          {options.team_roles
            .filter((r) => r.value !== member.role)
            .map((r) => (
              <label key={r.value} className={styles.checkControl}>
                <input
                  type="checkbox"
                  checked={extra.has(r.value as AgencyRole)}
                  onChange={(e) => onChange({ additional_roles: toggle(extra, r.value as AgencyRole, e.target.checked) })}
                />
                {r.label}
              </label>
            ))}
        </span>
      </div>
      {canAccess && (
        <div className={styles.control}>
          <span>Extra access, on top of the roles</span>
          <span className={styles.multi}>
            {options.grantable_permissions.map((p) => (
              <label key={p} className={styles.checkControl}>
                <input
                  type="checkbox"
                  checked={granted.has(p)}
                  onChange={(e) => onChange({ granted_permissions: toggle(granted, p as Permission, e.target.checked) })}
                />
                {PERMISSION_LABEL[p] ?? p}
              </label>
            ))}
          </span>
        </div>
      )}
      {canAccess && (
        <div className={styles.actions}>
          {member.has_login ? (
            <button type="button" className={styles.ghostButton} onClick={onRevoke}>
              Remove sign-in
            </button>
          ) : (
            <>
              <button type="button" className={styles.button} onClick={onInvite} disabled={!member.email || !member.is_active}>
                {member.login_pending ? 'Send the invitation again' : 'Give a sign-in'}
              </button>
              {member.login_pending && (
                <button type="button" className={styles.textButton} data-tone="danger" onClick={onRevoke}>
                  Cancel invitation
                </button>
              )}
              {!member.email && <span className={styles.note}>Add an email address first.</span>}
            </>
          )}
        </div>
      )}
    </div>
  );
}

function AddMember({ options, onAdded }: { options: AgencyOptions; onAdded: () => void }) {
  const fields: FieldSpec[] = [
    { name: 'name', label: 'Name', kind: 'text', required: true, max: 120 },
    { name: 'email', label: 'Email', kind: 'email', max: 254, hint: 'Needed to give them a sign-in.' },
    { name: 'role', label: 'Role', kind: 'select', required: true, options: options.team_roles },
    { name: 'department', label: 'Department', kind: 'text', max: 80 },
  ];
  return (
    <RecordForm
      label="Add a team member"
      fields={fields}
      initial={{ role: 'team_member' }}
      submitLabel="Add member"
      onSubmit={async (body) => {
        await agencyApi.addMember(body as Parameters<typeof agencyApi.addMember>[0]);
        onAdded();
      }}
    />
  );
}

function AddShift({ members, onAdded }: { members: TeamMember[]; onAdded: () => void }) {
  const fields: FieldSpec[] = [
    { name: 'member_id', label: 'Team member', kind: 'select', required: true, wide: true, options: members.map((m) => ({ value: m.id, label: m.name })) },
    { name: 'starts_at', label: 'Starts', kind: 'datetime', required: true },
    { name: 'ends_at', label: 'Ends', kind: 'datetime', required: true },
    { name: 'note', label: 'Note', kind: 'text', wide: true, max: 140 },
  ];
  return (
    <RecordForm
      label="Plan a shift"
      fields={fields}
      submitLabel="Add shift"
      onSubmit={async (body) => {
        await agencyApi.addShift(body as Parameters<typeof agencyApi.addShift>[0]);
        onAdded();
      }}
    />
  );
}
