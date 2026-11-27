import { Loader2 } from 'lucide-react';
import { useEffect, useState, type FormEvent } from 'react';
import { Link, useNavigate, useSearchParams } from 'react-router-dom';
import { agencyApi } from '@/features/agency/api';
import { ROLE_CONFIG } from '@/features/agency/roles';
import type { AgencyRole } from '@/features/agency/types';
import { ApiError, registrationApi } from '@/features/registration/api';
import { Field } from '@/features/registration/components/Fields';
import type { FieldDef } from '@/features/registration/flows';
import type { FormValues } from '@/features/registration/types';
import { checkEmail } from '@/features/registration/validation';
import { destinationFor } from '@/routes/destination';
import { PATHS } from '@/routes/paths';
import { SiteFooter } from '@/features/legal/components/SiteFooter';
import styles from '@/pages/RegisterFlow/RegisterFlowPage.module.css';

const FIELDS: FieldDef[] = [
  { kind: 'email', name: 'email', target: 'local', required: true, label: 'Email address', autoComplete: 'email', wide: true },
  { kind: 'password', name: 'password', target: 'local', required: true, label: 'Password', autoComplete: 'current-password', wide: true },
];

/**
 * "Log in as" is a development preview of the agency role workspaces. It is
 * only offered in development builds, and the server applies it only for
 * accounts allowed to preview (the company owner); a preview can never add
 * access. In production everyone lands on their own role's workspace.
 */
const ROLE_PREVIEW = import.meta.env.DEV;
const PREVIEW_ROLES = Object.entries(ROLE_CONFIG) as [AgencyRole, { label: string }][];

/** /login — email + password. */
export function LoginPage() {
  const navigate = useNavigate();
  const [params] = useSearchParams();
  const justVerified = params.get('verified');
  const justReset = params.get('reset') === '1';
  const [values, setValues] = useState<FormValues>({});
  const [errors, setErrors] = useState<Record<string, string>>({});
  const [formError, setFormError] = useState<string | null>(null);
  const [busy, setBusy] = useState(false);
  const [previewRole, setPreviewRole] = useState<AgencyRole | ''>('');

  // Already signed in: skip the form.
  useEffect(() => {
    let active = true;
    registrationApi
      .account()
      .then((account) => active && navigate(destinationFor(account), { replace: true }))
      .catch(() => {
        // Not signed in — show the form.
      });
    return () => {
      active = false;
    };
  }, [navigate]);

  const setValue = (name: string, value: unknown) => {
    setValues((v) => ({ ...v, [name]: value }));
    setErrors((e) => ({ ...e, [name]: '' }));
  };

  async function submit(e: FormEvent) {
    e.preventDefault();
    const email = String(values.email ?? '').trim();
    const password = String(values.password ?? '');
    const found: Record<string, string> = {};
    if (!email) found.email = 'This field is required.';
    else if (checkEmail(email)) found.email = checkEmail(email)!;
    if (!password) found.password = 'This field is required.';
    setErrors(found);
    if (Object.keys(found).length) return;

    setBusy(true);
    setFormError(null);
    try {
      const account = await registrationApi.login(email, password);
      if (previewRole && (account.role === 'agency' || account.role === 'staff') && account.onboarding_completed) {
        // The server decides whether this account may preview; if not, it keeps its own role.
        await agencyApi.preview(previewRole === 'company_owner' ? null : previewRole).catch(() => undefined);
      }
      navigate(destinationFor(account), { replace: true });
    } catch (err) {
      setFormError(err instanceof ApiError ? err.message : 'Could not log in. Please try again.');
      setBusy(false);
    }
  }

  return (
    <main className={styles.page}>
      <header className={styles.top}>
        <Link to={PATHS.start} className={styles.brand} aria-label="HIRE.MOD home">
          HIRE<span className={styles.dot}>.</span>MOD
        </Link>
        <Link to={PATHS.register} className={styles.topLink}>
          Register
        </Link>
      </header>

      <section className={`${styles.panel} ${styles.done}`} aria-labelledby="login-title">
        <p className={styles.eyebrow}>Welcome back</p>
        <h1 id="login-title" className={styles.title}>
          Log in
        </h1>

        {justVerified && (
          <p className={styles.success} role="status">
            Your {justVerified === 'email' ? 'email address' : 'mobile number'} is verified. Log in to continue your
            registration.
          </p>
        )}
        {justReset && (
          <p className={styles.success} role="status">
            Your password has been changed. Log in with your new password.
          </p>
        )}
        {formError && (
          <p className={styles.formError} role="alert">
            {formError}
          </p>
        )}

        <form onSubmit={submit} noValidate>
          <div className={`${styles.grid} ${styles.loginGrid}`}>
            {FIELDS.map((field) => (
              <Field key={field.name} field={field} values={values} error={errors[field.name] || undefined} options={{}} onChange={setValue} />
            ))}
          </div>
          <p className={styles.forgot}>
            <Link to={PATHS.forgotPassword} state={{ email: values.email }}>
              Forgot your password?
            </Link>
          </p>
          {ROLE_PREVIEW && (
            <label className={styles.previewRole}>
              <span>Log in as:</span>
              <select value={previewRole} onChange={(e) => setPreviewRole(e.target.value as AgencyRole | '')}>
                <option value="">My own role</option>
                {PREVIEW_ROLES.map(([value, config]) => (
                  <option key={value} value={value}>
                    {config.label}
                  </option>
                ))}
              </select>
              <small>Development preview for agency accounts. Only the company owner can preview other roles.</small>
            </label>
          )}
          <div className={styles.nav}>
            <Link to={PATHS.register} className={styles.back}>
              Create an account
            </Link>
            <button type="submit" className={styles.next} disabled={busy} aria-busy={busy}>
              {busy ? (
                <>
                  <Loader2 size={16} className={styles.spin} aria-hidden="true" /> Logging in…
                </>
              ) : (
                'Log in'
              )}
            </button>
          </div>
        </form>
      </section>
      <SiteFooter />
    </main>
  );
}
