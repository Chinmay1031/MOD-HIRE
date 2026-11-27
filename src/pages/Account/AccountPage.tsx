import { ArrowRight, Loader2 } from 'lucide-react';
import { useEffect, useState } from 'react';
import { Link, useNavigate } from 'react-router-dom';
import { registrationApi } from '@/features/registration/api';
import type { AccountSummary } from '@/features/registration/types';
import { PATHS, registerAs } from '@/routes/paths';
import { SiteFooter } from '@/features/legal/components/SiteFooter';
import styles from '@/pages/RegisterFlow/RegisterFlowPage.module.css';

const ROLE_LABEL: Record<AccountSummary['role'], string> = {
  model: 'Model',
  photographer: 'Photographer',
  videomaker: 'Videomaker',
  agency: 'Agency',
  client: 'Client',
  staff: 'Agency team member',
};

/** /account — account summary for roles without a dashboard yet. */
export function AccountPage() {
  const navigate = useNavigate();
  const [account, setAccount] = useState<AccountSummary | null>(null);
  const [signingOut, setSigningOut] = useState(false);

  useEffect(() => {
    let active = true;
    registrationApi
      .account()
      .then((a) => {
        if (!active) return;
        // Models, photographers and videographers manage everything from their dashboard.
        if ((a.role === 'model' || a.role === 'photographer' || a.role === 'videomaker') && a.onboarding_completed) {
          navigate(PATHS.dashboard, { replace: true });
        }
        // Agencies edit their details on their own Overview.
        else if (a.role === 'agency' && a.onboarding_completed) navigate(PATHS.agencyProfile, { replace: true });
        else setAccount(a);
      })
      .catch(() => active && navigate(PATHS.login, { replace: true }));
    return () => {
      active = false;
    };
  }, [navigate]);

  async function signOut() {
    setSigningOut(true);
    try {
      await registrationApi.logout();
    } finally {
      navigate(PATHS.login, { replace: true });
    }
  }

  return (
    <main className={styles.page}>
      <header className={styles.top}>
        <Link to={PATHS.start} className={styles.brand} aria-label="HIRE.MOD home">
          HIRE<span className={styles.dot}>.</span>MOD
        </Link>
      </header>

      {!account ? (
        <div className={styles.center} role="status">
          <Loader2 className={styles.spin} aria-hidden="true" /> Loading…
        </div>
      ) : (
        <section className={`${styles.panel} ${styles.done}`} aria-labelledby="account-title">
          <p className={styles.eyebrow}>Signed in</p>
          <h1 id="account-title" className={styles.title}>
            Welcome, {account.display_name || account.first_name}
          </h1>

          <ul className={styles.statusList}>
            <li data-state={account.email_verified ? 'ok' : 'pending'}>
              <strong>Email</strong>
              <span>
                {account.email} — {account.email_verified ? 'verified' : 'not verified'}
              </span>
            </li>
            <li data-state="ok">
              <strong>Account</strong>
              <span>{ROLE_LABEL[account.role]}</span>
            </li>
            {account.phone && (
              <li data-state={account.phone_verified ? 'ok' : 'pending'}>
                <strong>Mobile</strong>
                <span>
                  {account.phone} — {account.phone_verified ? 'verified' : 'not verified'}
                </span>
              </li>
            )}
            <li data-state={account.onboarding_completed ? 'ok' : 'pending'}>
              <strong>Profile</strong>
              <span>{account.onboarding_completed ? 'Registration complete' : 'Registration in progress'}</span>
            </li>
          </ul>

          <div className={styles.nav}>
            <button type="button" className={styles.back} onClick={signOut} disabled={signingOut}>
              {signingOut ? 'Logging out…' : 'Log out'}
            </button>
            {account.onboarding_completed || account.role === 'staff' ? (
              <Link to={PATHS.home} className={styles.next}>
                Go to the homepage <ArrowRight size={16} aria-hidden="true" />
              </Link>
            ) : (
              <Link to={registerAs(account.role)} className={styles.next}>
                Continue registration <ArrowRight size={16} aria-hidden="true" />
              </Link>
            )}
          </div>
        </section>
      )}
      <SiteFooter />
    </main>
  );
}
