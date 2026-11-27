import { Loader2 } from 'lucide-react';
import { useEffect, useState } from 'react';
import { Link, useParams } from 'react-router-dom';
import { ApiError } from '@/features/registration/api';
import { dashboardApi } from '@/features/dashboard/api';
import { PublicProfileView } from '@/features/dashboard/components/PublicProfileView';
import type { PublicProfile } from '@/features/dashboard/types';
import { SiteFooter } from '@/features/legal/components/SiteFooter';
import { PATHS } from '@/routes/paths';
import styles from '@/features/dashboard/Dashboard.module.css';

/** /models/:id — a model's published profile, as any visitor sees it. */
export function PublicProfilePage() {
  const { id = '' } = useParams<{ id: string }>();
  const [profile, setProfile] = useState<PublicProfile | null>(null);
  const [error, setError] = useState<string | null>(null);

  useEffect(() => {
    let active = true;
    dashboardApi
      .publicProfile(id)
      .then((p) => {
        if (!active) return;
        setProfile(p);
        document.title = `${p.name} · HIRE.MOD`;
      })
      .catch((err) => {
        if (!active) return;
        setError(err instanceof ApiError && err.status === 404 ? 'This profile isn’t available.' : 'Could not load this profile.');
      });
    return () => {
      active = false;
    };
  }, [id]);

  return (
    <div className={styles.page}>
      <header className={styles.top}>
        <Link to={PATHS.start} className={styles.brand} aria-label="HIRE.MOD home">
          HIRE<span className={styles.dot}>.</span>MOD
        </Link>
      </header>
      <main className={styles.main}>
        {error ? (
          <p className={styles.loadError}>{error}</p>
        ) : profile ? (
          <PublicProfileView profile={profile} />
        ) : (
          <div className={styles.loading} role="status">
            <Loader2 className={styles.spin} aria-hidden="true" /> Loading…
          </div>
        )}
      </main>
      <SiteFooter />
    </div>
  );
}
