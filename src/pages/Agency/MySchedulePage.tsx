import { useState } from 'react';
import { Link } from 'react-router-dom';
import { agencyApi } from '@/features/agency/api';
import { AgencyPage } from '@/features/agency/components/AgencyPage';
import { CardBody } from '@/features/agency/components/DashboardCards';
import { RecordForm, StatusBadge } from '@/features/agency/components/forms';
import { errorText, useAction, type FieldSpec } from '@/features/agency/formUtils';
import { useCommunity } from '@/features/community/context';
import { Loading, LoadFailed } from '@/features/community/components/States';
import { formatDateTime } from '@/features/community/format';
import { useLoad } from '@/features/community/useLoad';
import { PERMISSION_LABEL } from '@/features/agency/labels';
import { PATHS } from '@/routes/paths';
import styles from '@/features/agency/Agency.module.css';


/**
 * /agency/me — a team member's own account: roles, schedule, jobs,
 * availability and password. ("My account" for team sign-ins.)
 */
export function MySchedulePage() {
  const { workspace } = useCommunity();
  const me = useLoad(() => agencyApi.me(), []);
  const personal = useLoad(() => agencyApi.dashboard(['my_schedule', 'my_upcoming_jobs']), [workspace?.active_role]);

  return (
    <AgencyPage id="me-title" eyebrow="My account" title="My schedule" lead="Your roles, shifts, the jobs you’re on, and when you’re not available.">
      {me.error ? (
        <LoadFailed message={me.error} onRetry={me.retry} />
      ) : !me.data ? (
        <Loading label="Loading…" />
      ) : (
        <>
          <section className={styles.block} aria-labelledby="who-title">
            <h2 id="who-title" className={styles.blockTitle}>
              {me.data.member ? me.data.member.name : me.data.workspace.agency.name}
            </h2>
            {me.data.member ? (
              <div className={styles.stats}>
                <Stat label="Agency" value={me.data.workspace.agency.name} />
                <Stat label="Email" value={me.data.member.email} />
                <Stat label="Role" value={me.data.member.roles.map((r) => r.label).join(', ')} />
                {me.data.member.department && <Stat label="Department" value={me.data.member.department} />}
                {me.data.member.granted_permissions.length > 0 && (
                  <Stat label="Extra access" value={me.data.member.granted_permissions.map((p) => PERMISSION_LABEL[p] ?? p).join(', ')} />
                )}
              </div>
            ) : (
              <p className={styles.note}>
                You’re signed in as the agency account (company owner).{' '}
                <Link to={PATHS.agencyProfile}>Edit the agency’s details</Link>.
                {workspace?.preview_role && ` You’re previewing as ${workspace.active_roles[0].label}: the schedule below is that role’s.`}
              </p>
            )}
          </section>

          <div className={styles.twoCols}>
            <section className={styles.block} aria-labelledby="shifts-title">
              <h2 id="shifts-title" className={styles.blockTitle}>
                Shifts · next 7 days
              </h2>
              {personal.data ? (
                <div className={styles.lightCard}><CardBody id="my_schedule" data={personal.data.cards.my_schedule} /></div>
              ) : (
                <Loading label="Loading…" />
              )}
            </section>
            <section className={styles.block} aria-labelledby="jobs-title">
              <h2 id="jobs-title" className={styles.blockTitle}>
                My upcoming jobs
              </h2>
              {personal.data ? (
                <div className={styles.lightCard}><CardBody id="my_upcoming_jobs" data={personal.data.cards.my_upcoming_jobs} /></div>
              ) : (
                <Loading label="Loading…" />
              )}
            </section>
          </div>

          {me.data.member && !workspace?.preview_role && <MyAvailability memberId={me.data.member.id} />}
          {me.data.member && !workspace?.preview_role && <ChangePassword />}
        </>
      )}
    </AgencyPage>
  );
}

function Stat({ label, value }: { label: string; value: string }) {
  return (
    <div className={styles.stat}>
      <span className={styles.kicker}>{label}</span>
      <span className={styles.statValue} data-missing>
        {value}
      </span>
    </div>
  );
}

function MyAvailability({ memberId }: { memberId: string }) {
  const blocks = useLoad(() => agencyApi.availability('me'), []);
  const [error, setError] = useState<string | null>(null);
  const run = useAction(setError);
  const fields: FieldSpec[] = [
    {
      name: 'kind',
      label: 'Type',
      kind: 'select',
      required: true,
      options: [
        { value: 'unavailable', label: 'Not available' },
        { value: 'hold', label: 'Tentative (on hold)' },
      ],
    },
    { name: 'starts_at', label: 'From', kind: 'datetime', required: true },
    { name: 'ends_at', label: 'Until', kind: 'datetime', required: true },
    { name: 'note', label: 'Note', kind: 'text', max: 140, wide: true },
  ];
  return (
    <section className={styles.block} aria-labelledby="availability-title">
      <h2 id="availability-title" className={styles.blockTitle}>
        My availability
      </h2>
      <p className={styles.note}>Let your managers know when you can’t work.</p>
      {error && (
        <p className={styles.formError} role="alert">
          {error}
        </p>
      )}
      <RecordForm
        label="Add time off"
        fields={fields}
        initial={{ kind: 'unavailable' }}
        submitLabel="Save"
        onSubmit={async (body) => {
          await agencyApi.addAvailability({ ...(body as Parameters<typeof agencyApi.addAvailability>[0]), member_id: memberId });
          blocks.retry();
        }}
      />
      {blocks.error ? (
        <LoadFailed message={blocks.error} onRetry={blocks.retry} />
      ) : !blocks.data ? (
        <Loading label="Loading…" />
      ) : blocks.data.length === 0 ? (
        <p className={styles.note}>You haven’t marked any time off.</p>
      ) : (
        <ul className={styles.list}>
          {blocks.data.map((b) => (
            <li key={b.id}>
              <StatusBadge label={b.kind === 'hold' ? 'On hold' : 'Not available'} tone={b.kind === 'hold' ? 'warn' : 'off'} />
              <span className={styles.grow}>
                {formatDateTime(b.starts_at)} – {formatDateTime(b.ends_at)}
                {b.note && ` · ${b.note}`}
              </span>
              <button type="button" className={styles.textButton} data-tone="danger" onClick={() => run(() => agencyApi.removeAvailability(b.id), blocks.retry)}>
                Remove
              </button>
            </li>
          ))}
        </ul>
      )}
    </section>
  );
}

function ChangePassword() {
  const [done, setDone] = useState(false);
  return (
    <section className={styles.block} aria-labelledby="password-title">
      <h2 id="password-title" className={styles.blockTitle}>
        Password
      </h2>
      {done && (
        <p className={styles.note} role="status">
          Password changed.
        </p>
      )}
      <PasswordForm
        onSubmit={async (current, next) => {
          setDone(false);
          await agencyApi.changePassword(current, next);
          setDone(true);
        }}
      />
    </section>
  );
}

/** Password inputs must be type="password", so this one form is written out. */
function PasswordForm({ onSubmit }: { onSubmit: (current: string, next: string) => Promise<void> }) {
  const [current, setCurrent] = useState('');
  const [next, setNext] = useState('');
  const [error, setError] = useState<string | null>(null);
  const [busy, setBusy] = useState(false);
  return (
    <form
      className={styles.form}
      aria-label="Change password"
      onSubmit={async (e) => {
        e.preventDefault();
        setBusy(true);
        setError(null);
        try {
          await onSubmit(current, next);
          setCurrent('');
          setNext('');
        } catch (err) {
          setError(errorText(err));
        } finally {
          setBusy(false);
        }
      }}
    >
      {error && (
        <p className={`${styles.wide} ${styles.formError}`} role="alert">
          {error}
        </p>
      )}
      <label className={styles.control}>
        Current password
        <input type="password" autoComplete="current-password" required value={current} onChange={(e) => setCurrent(e.target.value)} />
      </label>
      <label className={styles.control}>
        New password
        <input type="password" autoComplete="new-password" required minLength={10} value={next} onChange={(e) => setNext(e.target.value)} />
        <span className={styles.note}>At least 10 characters.</span>
      </label>
      <div className={styles.formActions}>
        <button type="submit" className={styles.button} disabled={busy || !current || !next}>
          {busy ? 'Saving…' : 'Change password'}
        </button>
      </div>
    </form>
  );
}
