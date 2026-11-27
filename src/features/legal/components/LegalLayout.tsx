import { useEffect } from 'react';
import { Link, Outlet, useLocation } from 'react-router-dom';
import { PATHS } from '@/routes/paths';
import { SiteFooter } from './SiteFooter';
import styles from '../Legal.module.css';

/** Frame of /legal and /legal/:slug: public, black on white, built for reading. */
export function LegalLayout() {
  const { pathname } = useLocation();
  useEffect(() => {
    if (!window.location.hash) window.scrollTo({ top: 0 });
  }, [pathname]);

  return (
    <div className={styles.page} lang="en">
      <a href="#legal-main" className={styles.skip}>
        Skip to content
      </a>
      <header className={styles.header}>
        <Link to={PATHS.start} className={styles.brand} aria-label="HIRE.MOD">
          HIRE<span>.</span>MOD
        </Link>
        <Link to={PATHS.legal} className={styles.headerLink}>
          Legal Center
        </Link>
      </header>
      <main id="legal-main" className={styles.main}>
        <Outlet />
      </main>
      <SiteFooter tone="light" />
    </div>
  );
}
