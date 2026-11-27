import { useEffect, useState } from 'react';
import { Link, useSearchParams } from 'react-router-dom';
import { ApiError, registrationApi } from '@/features/registration/api';
import { PATHS } from '@/routes/paths';
import styles from '@/pages/RegisterFlow/RegisterFlowPage.module.css';

type Result = { state: 'checking' } | { state: 'verified' } | { state: 'failed'; message: string };

/** /register/verify?token=… — the link from the verification email. */
export function VerifyEmailPage() {
  const [params] = useSearchParams();
  const token = params.get('token') ?? '';
  const [result, setResult] = useState<Result>(
    token ? { state: 'checking' } : { state: 'failed', message: 'This verification link is incomplete.' },
  );

  useEffect(() => {
    if (!token) return;
    let active = true;
    registrationApi
      .verifyEmail(token)
      .then(() => active && setResult({ state: 'verified' }))
      .catch(
        (err) =>
          active &&
          setResult({ state: 'failed', message: err instanceof ApiError ? err.message : 'Verification failed.' }),
      );
    return () => {
      active = false;
    };
  }, [token]);

  return (
    <main className={styles.page}>
      <header className={styles.top}>
        <Link to={PATHS.start} className={styles.brand} aria-label="HIRE.MOD home">
          HIRE<span className={styles.dot}>.</span>MOD
        </Link>
      </header>
      <section className={`${styles.panel} ${styles.done}`} aria-live="polite">
        <p className={styles.eyebrow}>Email verification</p>
        <h1 className={styles.title}>
          {result.state === 'checking' && 'Checking your link…'}
          {result.state === 'verified' && 'Email address verified'}
          {result.state === 'failed' && 'We couldn’t verify this link'}
        </h1>
        <p className={styles.intro}>
          {result.state === 'verified' && 'Thank you. You can continue setting up your profile.'}
          {result.state === 'failed' && `${result.message} You can request a new link from your registration page.`}
        </p>
        <div className={styles.nav}>
          <Link to={PATHS.register} className={styles.next}>
            Go to registration
          </Link>
        </div>
      </section>
    </main>
  );
}
