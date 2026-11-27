import { Loader2 } from 'lucide-react';
import { useEffect, useState, type FormEvent, type ReactNode } from 'react';
import { Link, useLocation, useNavigate, useSearchParams } from 'react-router-dom';
import { SiteFooter } from '@/features/legal/components/SiteFooter';
import { ApiError, registrationApi } from '@/features/registration/api';
import { Field } from '@/features/registration/components/Fields';
import type { FieldDef } from '@/features/registration/flows';
import type { FormValues } from '@/features/registration/types';
import { checkEmail } from '@/features/registration/validation';
import { PATHS } from '@/routes/paths';
import styles from '@/pages/RegisterFlow/RegisterFlowPage.module.css';

const EMAIL_FIELD: FieldDef[] = [
  { kind: 'email', name: 'email', target: 'local', required: true, label: 'Email address', autoComplete: 'email', wide: true },
];

const PASSWORD_FIELDS: FieldDef[] = [
  {
    kind: 'password', name: 'password', target: 'local', required: true, label: 'New password',
    autoComplete: 'new-password', wide: true, help: 'At least 10 characters, not only numbers, not too common.',
  },
  { kind: 'password', name: 'repeat', target: 'local', required: true, label: 'Repeat the new password', autoComplete: 'new-password', wide: true },
];

const errorText = (err: unknown, fallback: string) =>
  err instanceof ApiError ? Object.values(err.fields)[0] || err.message : fallback;

function Frame({ eyebrow, title, children }: { eyebrow: string; title: string; children: ReactNode }) {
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
      <section className={`${styles.panel} ${styles.done}`} aria-labelledby="reset-title">
        <p className={styles.eyebrow}>{eyebrow}</p>
        <h1 id="reset-title" className={styles.title}>
          {title}
        </h1>
        {children}
      </section>
      <SiteFooter />
    </main>
  );
}

/** /forgot-password — ask for a reset link. Works for every kind of account. */
export function ForgotPasswordPage() {
  const location = useLocation();
  const initial = (location.state as { email?: string } | null)?.email ?? '';
  const [values, setValues] = useState<FormValues>({ email: initial });
  const [error, setError] = useState<string | null>(null);
  const [fieldError, setFieldError] = useState<string | undefined>();
  const [sent, setSent] = useState<string | null>(null);
  const [busy, setBusy] = useState(false);

  async function submit(e: FormEvent) {
    e.preventDefault();
    const email = String(values.email ?? '').trim();
    const problem = !email ? 'This field is required.' : checkEmail(email);
    setFieldError(problem || undefined);
    if (problem) return;
    setBusy(true);
    setError(null);
    try {
      setSent((await registrationApi.requestPasswordReset(email)).detail);
    } catch (err) {
      setError(errorText(err, 'Could not send the link. Please try again.'));
    } finally {
      setBusy(false);
    }
  }

  return (
    <Frame eyebrow="Account" title="Forgot your password?">
      {sent ? (
        <>
          <p className={styles.success} role="status">
            {sent}
          </p>
          <p>Check your inbox (and spam folder). The link expires in one hour and works once.</p>
          <div className={styles.nav}>
            <button type="button" className={styles.back} onClick={() => setSent(null)}>
              Send another link
            </button>
            <Link to={PATHS.login} className={styles.next}>
              Back to log in
            </Link>
          </div>
        </>
      ) : (
        <form onSubmit={submit} noValidate>
          <p>Enter the email address you sign in with. We’ll send you a link to choose a new password.</p>
          {error && (
            <p className={styles.formError} role="alert">
              {error}
            </p>
          )}
          <div className={`${styles.grid} ${styles.loginGrid}`}>
            {EMAIL_FIELD.map((field) => (
              <Field
                key={field.name}
                field={field}
                values={values}
                error={fieldError}
                options={{}}
                onChange={(name, value) => {
                  setValues((v) => ({ ...v, [name]: value }));
                  setFieldError(undefined);
                }}
              />
            ))}
          </div>
          <div className={styles.nav}>
            <Link to={PATHS.login} className={styles.back}>
              Back to log in
            </Link>
            <button type="submit" className={styles.next} disabled={busy} aria-busy={busy}>
              {busy ? (
                <>
                  <Loader2 size={16} className={styles.spin} aria-hidden="true" /> Sending…
                </>
              ) : (
                'Send reset link'
              )}
            </button>
          </div>
        </form>
      )}
    </Frame>
  );
}

/** /reset-password?uid=…&token=… — choose a new password from the emailed link. */
export function ResetPasswordPage() {
  const navigate = useNavigate();
  const [params] = useSearchParams();
  const uid = params.get('uid') ?? '';
  const token = params.get('token') ?? '';
  const [email, setEmail] = useState<string | null>(null);
  const [linkError, setLinkError] = useState<string | null>(uid && token ? null : 'This reset link is not complete.');
  const [values, setValues] = useState<FormValues>({});
  const [errors, setErrors] = useState<Record<string, string>>({});
  const [error, setError] = useState<string | null>(null);
  const [busy, setBusy] = useState(false);

  useEffect(() => {
    if (!uid || !token) return;
    let active = true;
    registrationApi
      .checkResetLink(uid, token)
      .then((r) => active && setEmail(r.email))
      .catch((err) => active && setLinkError(errorText(err, 'This reset link is not valid.')));
    return () => {
      active = false;
    };
  }, [uid, token]);

  async function submit(e: FormEvent) {
    e.preventDefault();
    const password = String(values.password ?? '');
    const repeat = String(values.repeat ?? '');
    const found: Record<string, string> = {};
    if (!password) found.password = 'This field is required.';
    if (password && repeat !== password) found.repeat = 'The two passwords don’t match.';
    setErrors(found);
    if (Object.keys(found).length) return;
    setBusy(true);
    setError(null);
    try {
      await registrationApi.resetPassword(uid, token, password);
      navigate(`${PATHS.login}?reset=1`, { replace: true });
    } catch (err) {
      if (err instanceof ApiError && err.fields.password) setErrors({ password: err.fields.password });
      else setError(errorText(err, 'Could not change your password. Please try again.'));
      setBusy(false);
    }
  }

  return (
    <Frame eyebrow="Account" title="Choose a new password">
      {linkError ? (
        <>
          <p className={styles.formError} role="alert">
            {linkError}
          </p>
          <div className={styles.nav}>
            <Link to={PATHS.login} className={styles.back}>
              Back to log in
            </Link>
            <Link to={PATHS.forgotPassword} className={styles.next}>
              Get a new link
            </Link>
          </div>
        </>
      ) : !email ? (
        <p role="status">
          <Loader2 size={16} className={styles.spin} aria-hidden="true" /> Checking your link…
        </p>
      ) : (
        <form onSubmit={submit} noValidate>
          <p>
            For <strong>{email}</strong>. You’ll be signed out everywhere and can log in with the new password.
          </p>
          {error && (
            <p className={styles.formError} role="alert">
              {error}
            </p>
          )}
          <div className={`${styles.grid} ${styles.loginGrid}`}>
            {PASSWORD_FIELDS.map((field) => (
              <Field
                key={field.name}
                field={field}
                values={values}
                error={errors[field.name] || undefined}
                options={{}}
                onChange={(name, value) => {
                  setValues((v) => ({ ...v, [name]: value }));
                  setErrors((er) => ({ ...er, [name]: '' }));
                }}
              />
            ))}
          </div>
          <div className={styles.nav}>
            <span />
            <button type="submit" className={styles.next} disabled={busy} aria-busy={busy}>
              {busy ? 'Saving…' : 'Change password'}
            </button>
          </div>
        </form>
      )}
    </Frame>
  );
}
