import { Download, Loader2 } from 'lucide-react';
import { useState, type FormEvent } from 'react';
import { Link } from 'react-router-dom';
import { ApiError } from '@/features/registration/api';
import { checkEmail, checkPassword } from '@/features/registration/validation';
import { dashboardApi, EXPORT_URL } from '@/features/dashboard/api';
import type { NotificationKey } from '@/features/dashboard/types';
import { PageHeader } from '@/features/dashboard/components/PageHeader';
import { useDashboard } from '@/features/dashboard/useDashboard';
import { dashboardPath } from '@/routes/paths';
import styles from '@/features/dashboard/Dashboard.module.css';

const NOTIFICATIONS: { key: NotificationKey; label: string }[] = [
  { key: 'agency_invitations', label: 'Agency invitations' },
  { key: 'booking_requests', label: 'Booking and casting requests' },
  { key: 'profile_tips', label: 'Tips to improve my profile' },
];

/** The first matching field error, else the general message. */
const message = (err: unknown, ...fields: string[]) => {
  if (!(err instanceof ApiError)) return 'Something went wrong. Please try again.';
  const field = fields.find((f) => err.fields[f]);
  return field ? err.fields[field] : err.message;
};

export function AccountSection() {
  return (
    <div className={styles.stack}>
      <PageHeader
        title="Account & privacy"
        lead="Sign-in details, who can see what, the messages you receive and your data."
      />
      <div className={styles.split}>
        <div className={styles.column}>
          <EmailPanel />
          <PasswordPanel />
          <DataPanel />
        </div>
        <aside className={styles.column} aria-label="Privacy and notifications">
          <PrivacyPanel />
          <PreferencesPanel />
        </aside>
      </div>
    </div>
  );
}

function EmailPanel() {
  const { state, patchState } = useDashboard();
  const [stage, setStage] = useState<'idle' | 'form' | 'code'>('idle');
  const [newEmail, setNewEmail] = useState('');
  const [password, setPassword] = useState('');
  const [code, setCode] = useState('');
  const [error, setError] = useState<string | null>(null);
  const [notice, setNotice] = useState<string | null>(null);
  const [busy, setBusy] = useState(false);
  if (!state) return null;

  async function request(e: FormEvent) {
    e.preventDefault();
    const problem = checkEmail(newEmail.trim());
    if (problem) return setError(problem);
    setBusy(true);
    setError(null);
    try {
      const res = await dashboardApi.requestEmailChange(newEmail.trim(), password);
      setStage('code');
      setPassword('');
      setNotice(`We sent a 6-digit code to ${res.sent_to}.`);
    } catch (err) {
      setError(message(err, 'new_email', 'password'));
    } finally {
      setBusy(false);
    }
  }

  async function confirm(e: FormEvent) {
    e.preventDefault();
    setBusy(true);
    setError(null);
    try {
      const res = await dashboardApi.confirmEmailChange(code.trim());
      patchState((s) => ({ ...s, account: { ...s.account, email: res.email, email_verified: true } }));
      setStage('idle');
      setCode('');
      setNotice(`Your email is now ${res.email}.`);
    } catch (err) {
      setError(message(err, 'code'));
    } finally {
      setBusy(false);
    }
  }

  return (
    <section className={styles.panel} aria-labelledby="email-title">
      <h2 id="email-title" className={styles.panelTitle}>
        Email
      </h2>
      <p className={styles.keyValue}>
        <strong>{state.account.email}</strong>
        <span className={state.account.email_verified ? styles.stateOn : styles.stateOff}>
          {state.account.email_verified ? 'Verified' : 'Not verified'}
        </span>
      </p>
      {notice && (
        <p className={styles.successText} role="status">
          {notice}
        </p>
      )}
      {stage === 'idle' && (
        <div className={styles.rowActions}>
          <button type="button" className={styles.ghostButton} onClick={() => setStage('form')}>
            Change email
          </button>
        </div>
      )}
      {stage === 'form' && (
        <form className={styles.inlineForm} onSubmit={request} noValidate>
          <label className={styles.detailField}>
            <span>New email</span>
            <input type="email" autoComplete="email" value={newEmail} onChange={(e) => setNewEmail(e.target.value)} required />
          </label>
          <label className={styles.detailField}>
            <span>Current password</span>
            <input type="password" autoComplete="current-password" value={password} onChange={(e) => setPassword(e.target.value)} required />
          </label>
          <div className={styles.rowActions}>
            <button type="submit" className={styles.primaryButton} disabled={busy}>
              Send code
            </button>
            <button type="button" className={styles.ghostButton} onClick={() => setStage('idle')}>
              Cancel
            </button>
          </div>
        </form>
      )}
      {stage === 'code' && (
        <form className={styles.inlineForm} onSubmit={confirm} noValidate>
          <label className={styles.detailField}>
            <span>Code from the email</span>
            <input inputMode="numeric" autoComplete="one-time-code" maxLength={6} value={code} onChange={(e) => setCode(e.target.value.replace(/\D/g, ''))} />
          </label>
          <div className={styles.rowActions}>
            <button type="submit" className={styles.primaryButton} disabled={busy || code.length !== 6}>
              Confirm new email
            </button>
            <button type="button" className={styles.ghostButton} onClick={() => setStage('idle')}>
              Cancel
            </button>
          </div>
        </form>
      )}
      {error && (
        <p className={styles.errorText} role="alert">
          {error}
        </p>
      )}
    </section>
  );
}

function PasswordPanel() {
  const [current, setCurrent] = useState('');
  const [next, setNext] = useState('');
  const [error, setError] = useState<string | null>(null);
  const [done, setDone] = useState(false);
  const [busy, setBusy] = useState(false);

  async function submit(e: FormEvent) {
    e.preventDefault();
    const problem = checkPassword(next);
    if (problem) return setError(problem);
    setBusy(true);
    setError(null);
    try {
      await dashboardApi.changePassword(current, next);
      setDone(true);
      setCurrent('');
      setNext('');
    } catch (err) {
      setError(message(err, 'current_password', 'new_password'));
    } finally {
      setBusy(false);
    }
  }

  return (
    <section className={styles.panel} aria-labelledby="password-title">
      <h2 id="password-title" className={styles.panelTitle}>
        Password & security
      </h2>
      <form className={styles.inlineForm} onSubmit={submit} noValidate>
        <label className={styles.detailField}>
          <span>Current password</span>
          <input type="password" autoComplete="current-password" value={current} onChange={(e) => setCurrent(e.target.value)} />
        </label>
        <label className={styles.detailField}>
          <span>New password</span>
          <input type="password" autoComplete="new-password" value={next} onChange={(e) => setNext(e.target.value)} />
        </label>
        <p className={styles.small}>At least 10 characters. Changing it signs you out on your other devices.</p>
        <div className={styles.rowActions}>
          <button type="submit" className={styles.primaryButton} disabled={busy || !current || !next}>
            {busy ? <Loader2 size={16} className={styles.spin} aria-hidden="true" /> : null} Change password
          </button>
        </div>
      </form>
      {done && (
        <p className={styles.successText} role="status">
          Password changed. Other devices have been signed out.
        </p>
      )}
      {error && (
        <p className={styles.errorText} role="alert">
          {error}
        </p>
      )}
    </section>
  );
}

function PrivacyPanel() {
  const { state, values, setValue, setVisible } = useDashboard();
  const [busy, setBusy] = useState(false);
  if (!state) return null;
  const pub = state.publication;
  const media = state.draft.media.filter((m) => m.kind === 'portfolio');

  return (
    <section className={styles.panel} aria-labelledby="privacy-title">
      <h2 id="privacy-title" className={styles.panelTitle}>
        Privacy
      </h2>
      <ul className={styles.toggleList}>
        <li>
          <div className={styles.switchRow}>
            <span className={styles.rowText}>
              <strong>Profile visibility</strong>
              <span className={styles.small}>
                {pub.is_published
                  ? 'Clients can see your published profile.'
                  : pub.has_published_version
                    ? 'Hidden: clients can’t see your profile.'
                    : 'Not published yet. Publish from the bar below.'}
              </span>
            </span>
            {pub.has_published_version && (
              <button
                type="button"
                className={styles.ghostButton}
                disabled={busy}
                onClick={async () => {
                  setBusy(true);
                  await setVisible(!pub.is_published).finally(() => setBusy(false));
                }}
              >
                {pub.is_published ? 'Hide profile' : 'Show profile'}
              </button>
            )}
          </div>
        </li>
        <li>
          <label className={styles.switchRow}>
            <input type="checkbox" checked={values.show_phone === true} onChange={(e) => setValue('show_phone', e.target.checked)} />
            <span>Show my mobile number</span>
            <span className={styles.small}>draft · publish to apply</span>
          </label>
        </li>
        <li>
          <label className={styles.switchRow}>
            <input type="checkbox" checked={values.show_nationality === true} onChange={(e) => setValue('show_nationality', e.target.checked)} />
            <span>Show my nationality</span>
            <span className={styles.small}>draft · publish to apply</span>
          </label>
        </li>
        <li>
          <label className={styles.switchRow}>
            <input type="checkbox" checked={values.is_public === true} onChange={(e) => setValue('is_public', e.target.checked)} />
            <span>Show my measurements</span>
            <Link className={styles.small} to={dashboardPath('measurements')}>
              choose which
            </Link>
          </label>
        </li>
        <li>
          <div className={styles.switchRow}>
            <span>Portfolio photos</span>
            <span className={styles.small}>
              {media.filter((m) => m.is_public).length} public · {media.filter((m) => !m.is_public).length} private ·{' '}
              <Link to={dashboardPath('portfolio')}>manage</Link>
            </span>
          </div>
        </li>
      </ul>
      <p className={styles.small}>
        Your email, date of birth and last name are never shown on your profile. Private photos have no public link.
      </p>
    </section>
  );
}

function PreferencesPanel() {
  const { state, patchState } = useDashboard();
  const [error, setError] = useState<string | null>(null);
  if (!state) return null;
  const { notifications, marketing_opt_in } = state.settings;

  async function update(changes: Parameters<typeof dashboardApi.updateSettings>[0]) {
    setError(null);
    try {
      const settings = await dashboardApi.updateSettings(changes);
      patchState((s) => ({ ...s, settings }));
    } catch (err) {
      setError(message(err));
    }
  }

  return (
    <section className={styles.panel} aria-labelledby="prefs-title">
      <div className={styles.panelHead}>
        <h2 id="prefs-title" className={styles.panelTitle}>
          Notifications & marketing
        </h2>
        <p className={styles.panelLead}>Saved straight away.</p>
      </div>
      <ul className={styles.toggleList}>
        {NOTIFICATIONS.map((n) => (
          <li key={n.key}>
            <label className={styles.switchRow}>
              <input
                type="checkbox"
                checked={notifications[n.key]}
                onChange={(e) => void update({ notifications: { ...notifications, [n.key]: e.target.checked } })}
              />
              <span>{n.label}</span>
            </label>
          </li>
        ))}
        <li>
          <label className={styles.switchRow}>
            <input type="checkbox" checked={marketing_opt_in} onChange={(e) => void update({ marketing_opt_in: e.target.checked })} />
            <span>News, casting highlights and offers from HIRE.MOD</span>
          </label>
        </li>
      </ul>
      {error && (
        <p className={styles.errorText} role="alert">
          {error}
        </p>
      )}
    </section>
  );
}

function DataPanel() {
  const { state, patchState } = useDashboard();
  const [asking, setAsking] = useState(false);
  const [password, setPassword] = useState('');
  const [reason, setReason] = useState('');
  const [error, setError] = useState<string | null>(null);
  if (!state) return null;

  async function requestDeletion(e: FormEvent) {
    e.preventDefault();
    setError(null);
    try {
      const res = await dashboardApi.requestDeletion(password, reason);
      patchState((s) => ({ ...s, deletion_requested_at: res.deletion_requested_at }));
      setAsking(false);
      setPassword('');
    } catch (err) {
      setError(message(err, 'password'));
    }
  }

  async function cancel() {
    await dashboardApi.cancelDeletion();
    patchState((s) => ({ ...s, deletion_requested_at: null }));
  }

  return (
    <section className={styles.panel} aria-labelledby="data-title">
      <h2 id="data-title" className={styles.panelTitle}>
        Your data
      </h2>
      <div className={styles.rowActions}>
        <a className={styles.ghostButton} href={EXPORT_URL} download>
          <Download size={16} aria-hidden="true" /> Download my data
        </a>
      </div>
      <p className={styles.small}>A JSON file with your account, profile, photo details and consents. No password.</p>

      <div className={styles.dangerZone}>
        {state.deletion_requested_at ? (
          <>
            <p>
              You asked to delete your account on {new Date(state.deletion_requested_at).toLocaleDateString()}. Our team
              will confirm by email.
            </p>
            <button type="button" className={styles.ghostButton} onClick={cancel}>
              Cancel deletion request
            </button>
          </>
        ) : asking ? (
          <form className={styles.inlineForm} onSubmit={requestDeletion} noValidate>
            <p>Your profile and photos will be removed once the request is processed. This can’t be undone afterwards.</p>
            <label className={styles.detailField}>
              <span>Reason (optional)</span>
              <input value={reason} maxLength={500} onChange={(e) => setReason(e.target.value)} />
            </label>
            <label className={styles.detailField}>
              <span>Password</span>
              <input type="password" autoComplete="current-password" value={password} onChange={(e) => setPassword(e.target.value)} />
            </label>
            <div className={styles.rowActions}>
              <button type="submit" className={styles.dangerButton} disabled={!password}>
                Request deletion
              </button>
              <button type="button" className={styles.ghostButton} onClick={() => setAsking(false)}>
                Cancel
              </button>
            </div>
          </form>
        ) : (
          <button type="button" className={styles.textButton} onClick={() => setAsking(true)}>
            Request account deletion
          </button>
        )}
        {error && (
          <p className={styles.errorText} role="alert">
            {error}
          </p>
        )}
      </div>
    </section>
  );
}
