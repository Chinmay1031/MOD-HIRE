import { ExternalLink, Loader2 } from 'lucide-react';
import { useEffect, useState, type ComponentType } from 'react';
import { Link, NavLink, Navigate, useNavigate, useParams } from 'react-router-dom';
import { ApiError, registrationApi } from '@/features/registration/api';
import { CompletionTab } from '@/features/dashboard/components/CompletionTab';
import { StatusBar } from '@/features/dashboard/components/StatusBar';
import { SiteFooter } from '@/features/legal/components/SiteFooter';
import { DashboardProvider, useDashboard } from '@/features/dashboard/useDashboard';
import { dashboardPath, PATHS, publicProfilePath, registerAs, type DashboardSection } from '@/routes/paths';
import type { DashboardRole } from '@/features/dashboard/types';
import styles from '@/features/dashboard/Dashboard.module.css';
import { AccountSection } from './sections/AccountSection';
import { CareerSection } from './sections/CareerSection';
import { HomeSection } from './sections/HomeSection';
import { MeasurementsSection } from './sections/MeasurementsSection';
import { PhotographerOverview } from './sections/PhotographerOverview';
import { PortfolioSection } from './sections/PortfolioSection';
import { PreviewSection } from './sections/PreviewSection';
import { ProfileSection } from './sections/ProfileSection';

type Nav = { section: DashboardSection; label: string }[];

// Photographers and videographers edit everything on the Overview, then preview.
const NAV: Record<DashboardRole, Nav> = {
  model: [
    { section: 'home', label: 'Overview' },
    { section: 'profile', label: 'My profile' },
    { section: 'measurements', label: 'My measurements' },
    { section: 'portfolio', label: 'My portfolio' },
    { section: 'career', label: 'My career' },
    { section: 'account', label: 'Account & privacy' },
    { section: 'preview', label: 'Profile preview' },
  ],
  photographer: [
    { section: 'home', label: 'Overview' },
    { section: 'preview', label: 'Profile preview' },
  ],
  videomaker: [
    { section: 'home', label: 'Overview' },
    { section: 'preview', label: 'Profile preview' },
  ],
};

const SECTIONS: Record<DashboardRole, Partial<Record<DashboardSection, ComponentType>>> = {
  model: {
    home: HomeSection,
    profile: ProfileSection,
    measurements: MeasurementsSection,
    portfolio: PortfolioSection,
    career: CareerSection,
    account: AccountSection,
    preview: PreviewSection,
  },
  photographer: {
    home: PhotographerOverview,
    preview: PreviewSection,
  },
  videomaker: {
    home: PhotographerOverview,
    preview: PreviewSection,
  },
};

const DASHBOARD_ROLES = ['model', 'photographer', 'videomaker'];

/** /dashboard and /dashboard/:section — the private dashboard of a model, photographer or videographer. */
export function DashboardPage() {
  return (
    <DashboardProvider>
      <DashboardShell />
    </DashboardProvider>
  );
}

function DashboardShell() {
  const { section = 'home' } = useParams<{ section: DashboardSection }>();
  const { state, loadError, saveNow } = useDashboard();
  const navigate = useNavigate();
  const [signingOut, setSigningOut] = useState(false);
  const [redirect, setRedirect] = useState<string | null>(null);

  // Not a model, photographer or videographer with a finished registration: send them where they belong.
  useEffect(() => {
    if (state || !loadError) return;
    registrationApi
      .account()
      .then((account) => {
        if (account.role === 'staff' || !DASHBOARD_ROLES.includes(account.role)) setRedirect(PATHS.account);
        else if (!account.onboarding_completed || (account.phone_verification_required && !account.contact_verified)) {
          setRedirect(registerAs(account.role));
        }
      })
      .catch((err) => {
        if (err instanceof ApiError && err.status === 403) setRedirect(PATHS.login);
      });
  }, [state, loadError]);

  useEffect(() => {
    window.scrollTo({ top: 0 });
  }, [section]);

  const role: DashboardRole = state?.role ?? 'model';
  if (redirect) return <Navigate to={redirect} replace />;
  // Unknown section, or one this role doesn't have (once the role is known).
  if (!(section in SECTIONS.model) || (state && !(section in SECTIONS[role]))) {
    return <Navigate to={PATHS.dashboard} replace />;
  }
  const Section = SECTIONS[role][section as DashboardSection] ?? HomeSection;

  async function signOut() {
    setSigningOut(true);
    // Don't lose a pending autosave.
    await saveNow().catch(() => undefined);
    try {
      await registrationApi.logout();
    } finally {
      navigate(PATHS.login, { replace: true });
    }
  }

  return (
    <div className={styles.page} data-completion={state?.role === 'model' || undefined}>
      <header className={styles.top}>
        <Link to={PATHS.dashboard} className={styles.brand} aria-label="HIRE.MOD dashboard">
          HIRE<span className={styles.dot}>.</span>MOD
        </Link>
        <div className={styles.topActions}>
          <Link className={styles.topLink} to={PATHS.home}>
            Home
          </Link>
          {state?.publication.is_published && (
            <a className={styles.topLink} href={publicProfilePath(state.role, state.account.id)} target="_blank" rel="noreferrer">
              View public profile <ExternalLink size={14} aria-hidden="true" />
            </a>
          )}
          <button type="button" className={styles.topLink} onClick={signOut} disabled={signingOut}>
            {signingOut ? 'Logging out…' : 'Log out'}
          </button>
        </div>
      </header>

      <nav className={styles.nav} aria-label="Dashboard">
        <ul>
          {NAV[role].map((item) => (
            <li key={item.section}>
              <NavLink to={dashboardPath(item.section)} end className={({ isActive }) => (isActive ? styles.navActive : undefined)}>
                {item.label}
              </NavLink>
            </li>
          ))}
        </ul>
      </nav>

      {/* Profile-completion steps are written for models. */}
      {state?.role === 'model' && <CompletionTab />}

      <main className={styles.main}>
        {!state ? (
          loadError && !redirect ? (
            <p className={styles.loadError} role="alert">
              {loadError}
            </p>
          ) : (
            <div className={styles.loading} role="status">
              <Loader2 className={styles.spin} aria-hidden="true" /> Loading your dashboard…
            </div>
          )
        ) : (
          <Section />
        )}
      </main>

      <SiteFooter />

      {state && <StatusBar />}
    </div>
  );
}
