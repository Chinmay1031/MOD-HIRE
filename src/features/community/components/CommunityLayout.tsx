import { Loader2, Plus } from 'lucide-react';
import { useCallback, useEffect, useState } from 'react';
import { Link, Navigate, NavLink, Outlet, useLocation, useNavigate } from 'react-router-dom';
import { agencyApi } from '@/features/agency/api';
import { RoleSwitcher } from '@/features/agency/components/RoleSwitcher';
import { navFor } from '@/features/agency/roles';
import type { AgencyRole, Permission, Workspace } from '@/features/agency/types';
import { ApiError, registrationApi } from '@/features/registration/api';
import type { AccountSummary } from '@/features/registration/types';
import { destinationFor } from '@/routes/destination';
import { PATHS } from '@/routes/paths';
import type { CommunityContext } from '../context';
import { SiteFooter } from '@/features/legal/components/SiteFooter';
import dash from '@/features/dashboard/Dashboard.module.css';
import styles from '../Community.module.css';

const NAV = [
  { to: PATHS.home, label: 'Home', end: true },
  { to: PATHS.work, label: 'Hire work', end: false },
  { to: PATHS.events, label: 'Events', end: false },
  { to: PATHS.news, label: 'News', end: false },
];

// Mirrors the backend rule (community.views.JOB_POSTER_ROLES).
const POSTER_ROLES: AccountSummary['role'][] = ['photographer', 'videomaker', 'agency', 'client'];

const hasAgencyWorkspace = (account: AccountSummary) =>
  (account.role === 'agency' || account.role === 'staff') && account.onboarding_completed;

/**
 * Frame of the shared, signed-in area (/home, /work, /events, /news): the
 * same for every role. Agency accounts and their team also get their role's
 * workspace: its navigation and the "Log in as" preview. Signed-out visitors
 * go to the login page.
 */
export function CommunityLayout() {
  const navigate = useNavigate();
  const { pathname } = useLocation();
  const [account, setAccount] = useState<AccountSummary | null>(null);
  const [workspace, setWorkspace] = useState<Workspace | null>(null);
  const [workspaceError, setWorkspaceError] = useState<string | null>(null);
  const [redirect, setRedirect] = useState<string | null>(null);
  const [error, setError] = useState<string | null>(null);
  const [signingOut, setSigningOut] = useState(false);

  useEffect(() => {
    let active = true;
    registrationApi
      .account()
      .then(async (a) => {
        if (!active) return;
        const destination = destinationFor(a);
        if (destination !== PATHS.home) {
          setRedirect(destination);
          return;
        }
        if (hasAgencyWorkspace(a)) {
          try {
            const ws = await agencyApi.workspace();
            if (active) setWorkspace(ws);
          } catch (err) {
            if (active) setWorkspaceError(err instanceof ApiError ? err.message : 'Could not load your workspace.');
          }
        }
        if (active) setAccount(a);
      })
      .catch((err) => {
        if (!active) return;
        if (err instanceof ApiError && (err.status === 401 || err.status === 403)) setRedirect(PATHS.login);
        else setError(err instanceof ApiError ? err.message : 'Could not load your account.');
      });
    return () => {
      active = false;
    };
  }, []);

  useEffect(() => {
    window.scrollTo({ top: 0 });
  }, [pathname]);

  // Back on Home: pick up a name or logo just changed on another page.
  const onHome = pathname === PATHS.home;
  const loaded = account !== null;
  useEffect(() => {
    if (!onHome || !loaded) return;
    let active = true;
    registrationApi
      .account()
      .then((a) => active && setAccount(a))
      .catch(() => undefined); // keep what we have
    return () => {
      active = false;
    };
    // `loaded` only gates the first run; reload on each return to Home.
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [onHome]);

  const can = useCallback(
    (perms?: Permission[]) => {
      if (!workspace) return false;
      if (!perms || perms.length === 0) return true;
      return perms.some((p) => workspace.permissions.includes(p));
    },
    [workspace],
  );

  const setPreview = useCallback(async (role: AgencyRole | null) => {
    // The server decides: it refuses anyone not allowed to preview and never
    // grants more than the person already has.
    setWorkspace(await agencyApi.preview(role));
  }, []);

  if (redirect) return <Navigate to={redirect} replace />;

  async function signOut() {
    setSigningOut(true);
    try {
      await registrationApi.logout();
    } finally {
      navigate(PATHS.login, { replace: true });
    }
  }

  const isStaff = account?.role === 'staff';
  const canPostJobs = !!account && POSTER_ROLES.includes(account.role) && (!workspace || can(['jobs.post']));
  // Models, photographers and videographers have a dashboard; other roles an account page.
  const hasDashboard = account?.role === 'model' || account?.role === 'photographer' || account?.role === 'videomaker';
  const accountLink = hasDashboard
    ? PATHS.dashboard
    : isStaff
      ? PATHS.agencyMe
      : account?.role === 'agency'
        ? PATHS.agencyProfile
        : PATHS.account;
  const agencyNav = workspace ? navFor(workspace.active_roles.map((r) => r.value), can) : [];

  const context: CommunityContext | null = account ? { account, canPostJobs, workspace, can, setPreview } : null;

  return (
    <div className={`${dash.page} ${styles.page}`}>
      <header className={dash.top}>
        <Link to={PATHS.home} className={dash.brand} aria-label="HIRE.MOD home">
          HIRE<span className={dash.dot}>.</span>MOD
        </Link>
        {account && (
          <div className={dash.topActions}>
            {workspace?.can_preview && <RoleSwitcher workspace={workspace} onChange={setPreview} />}
            {canPostJobs && (
              <Link to={PATHS.postJob} className={styles.postButton}>
                <Plus size={16} aria-hidden="true" /> Post a job
              </Link>
            )}
            <Link to={accountLink} className={dash.topLink}>
              {hasDashboard ? 'My dashboard' : 'My account'}
            </Link>
            <button type="button" className={dash.topLink} onClick={signOut} disabled={signingOut}>
              {signingOut ? 'Logging out…' : 'Log out'}
            </button>
          </div>
        )}
      </header>

      <nav className={dash.nav} aria-label="Main">
        <ul>
          {NAV.map((item) => (
            <li key={item.to}>
              <NavLink
                to={item.to}
                end={item.end}
                className={({ isActive }) =>
                  // "My job posts" lives under /work too but has its own tab.
                  isActive && !(item.to === PATHS.work && (pathname.startsWith(PATHS.myJobs) || pathname.startsWith(PATHS.myApplications)))
                    ? dash.navActive
                    : undefined
                }
              >
                {item.label}
              </NavLink>
            </li>
          ))}
          {account && (['model', 'photographer', 'videomaker'].includes(account.role) || (account.role === 'agency' && !workspace?.preview_role)) && (
            <li>
              <NavLink to={PATHS.myApplications} className={({ isActive }) => (isActive ? dash.navActive : undefined)}>
                My applications
              </NavLink>
            </li>
          )}
          {canPostJobs && (
            <li>
              <NavLink to={PATHS.myJobs} className={({ isActive }) => (isActive ? dash.navActive : undefined)}>
                My job posts
              </NavLink>
            </li>
          )}
          {/* The agency sections this role works in. */}
          {agencyNav.map((item) => (
            <li key={item.to}>
              <NavLink to={item.to} className={({ isActive }) => (isActive ? dash.navActive : undefined)}>
                {item.label}
              </NavLink>
            </li>
          ))}
        </ul>
      </nav>

      {workspace?.preview_role && (
        <p className={styles.previewBanner} role="status">
          Previewing as <strong>{workspace.active_roles[0].label}</strong>: you see what this role sees and can only do
          what it can.{' '}
          <button type="button" onClick={() => setPreview(null)}>
            Back to {workspace.roles[0].label}
          </button>
        </p>
      )}

      <main className={styles.main}>
        {context ? (
          workspaceError ? (
            <p className={dash.loadError} role="alert">
              {workspaceError}
            </p>
          ) : (
            <Outlet context={context} />
          )
        ) : error ? (
          <p className={dash.loadError} role="alert">
            {error}
          </p>
        ) : (
          <div className={dash.loading} role="status">
            <Loader2 className={dash.spin} aria-hidden="true" /> Loading…
          </div>
        )}
      </main>
      <SiteFooter />
    </div>
  );
}
