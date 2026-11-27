import { Loader2 } from 'lucide-react';
import { useEffect, useState, type FormEvent } from 'react';
import { Link, useNavigate, useSearchParams } from 'react-router-dom';
import { agencyApi } from '@/features/agency/api';
import type { TeamInvite } from '@/features/agency/types';
import { SiteFooter } from '@/features/legal/components/SiteFooter';
import { ApiError } from '@/features/registration/api';
import { Field } from '@/features/registration/components/Fields';
import type { FieldDef } from '@/features/registration/flows';
import type { FormValues } from '@/features/registration/types';
import { PATHS } from '@/routes/paths';
import styles from '@/pages/RegisterFlow/RegisterFlowPage.module.css';

const FIELDS: FieldDef[] = [
  { kind: 'password', name: 'password', target: 'local', required: true, label: 'Choose a password', autoComplete: 'new-password', wide: true, help: 'At least 10 characters, not only numbers.' },
  { kind: 'password', name: 'repeat', target: 'local', required: true, label: 'Repeat the password', autoComplete: 'new-password', wide: true },
];

/**
 * /team/join?token=… — a team member opens the link their agency emailed,
 * chooses a password and lands on their role's workspace.
 */
export function TeamJoinPage() {
  const navigate = useNavigate();
  const [params] = useSearchParams();
  const token = params.get('token') ?? '';
  const [invite, setInvite] = useState<TeamInvite | null>(null);
  const [loadError, setLoadError] = useState<string | null>(token ? null : 'This invitation link is not complete.');
  const [values, setValues] = useState<FormValues>({});
  const password = String(values.password ?? '');
  const repeat = String(values.repeat ?? '');
  const [error, setError] = useState<string | null>(null);
  const [busy, setBusy] = useState(false);

  useEffect(() => {
    if (!token) return;
    let active = true;
    agencyApi
      .joinInfo(token)
      .then((i) => active && setInvite(i))
      .catch((err) => active && setLoadError(err instanceof ApiError ? err.message : 'Could not open this invitation.'));
    return () => {
      active = false;
    };
  }, [token]);

  async function submit(e: FormEvent) {
    e.preventDefault();
    if (password !== repeat) {
      setError('The two passwords don’t match.');
      return;
    }
    setBusy(true);
    setError(null);
    try {
      await agencyApi.join(token, password);
      navigate(PATHS.home, { replace: true });
    } catch (err) {
      setError(err instanceof ApiError ? Object.values(err.fields)[0] || err.message : 'Could not set your password. Try again.');
      setBusy(false);
    }
  }

  return (
    <main className={styles.page}>
      <header className={styles.top}>
        <Link to={PATHS.start} className={styles.brand} aria-label="HIRE.MOD home">
          HIRE<span className={styles.dot}>.</span>MOD
        </Link>
        <Link to={PATHS.login} className={styles.topLink}>
          Log in
        </Link>
      </header>

      <section className={`${styles.panel} ${styles.done}`} aria-labelledby="join-title">
        <p className={styles.eyebrow}>Team invitation</p>
        <h1 id="join-title" className={styles.title}>
          {invite ? `Join ${invite.agency_name}` : 'Join your agency'}
        </h1>

        {loadError ? (
          <p className={styles.formError} role="alert">
            {loadError}
          </p>
        ) : !invite ? (
          <p role="status">
            <Loader2 size={16} className={styles.spin} aria-hidden="true" /> Opening your invitation…
          </p>
        ) : (
          <form onSubmit={submit} noValidate>
            <p>
              Hello {invite.name}. You’ll sign in as <strong>{invite.email}</strong> with the role{' '}
              <strong>{invite.roles.map((r) => r.label).join(', ')}</strong>. Choose a password to continue.
            </p>
            {error && (
              <p className={styles.formError} role="alert">
                {error}
              </p>
            )}
            <div className={`${styles.grid} ${styles.loginGrid}`}>
              {FIELDS.map((field) => (
                <Field key={field.name} field={field} values={values} options={{}} onChange={(name, value) => setValues((v) => ({ ...v, [name]: value }))} />
              ))}
            </div>
            <div className={styles.nav}>
              <span />
              <button type="submit" className={styles.next} disabled={busy || !password || !repeat} aria-busy={busy}>
                {busy ? 'Saving…' : 'Set password and continue'}
              </button>
            </div>
          </form>
        )}
      </section>
      <SiteFooter />
    </main>
  );
}
