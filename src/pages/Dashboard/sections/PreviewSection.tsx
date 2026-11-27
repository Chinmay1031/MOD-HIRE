import { EyeOff, Loader2 } from 'lucide-react';
import { useEffect, useState } from 'react';
import { ApiError } from '@/features/registration/api';
import { dashboardApi } from '@/features/dashboard/api';
import { EmptyState } from '@/features/dashboard/components/EmptyState';
import { PageHeader } from '@/features/dashboard/components/PageHeader';
import { PublicProfileView } from '@/features/dashboard/components/PublicProfileView';
import type { PublicProfile } from '@/features/dashboard/types';
import { useDashboard } from '@/features/dashboard/useDashboard';
import styles from '@/features/dashboard/Dashboard.module.css';

type Mode = 'draft' | 'published';

export function PreviewSection() {
  const { state, saveNow } = useDashboard();
  const [mode, setMode] = useState<Mode>('draft');
  const [profile, setProfile] = useState<PublicProfile | null | undefined>(undefined);
  const [error, setError] = useState<string | null>(null);
  const version = state?.version;

  useEffect(() => {
    let active = true;
    setProfile(undefined);
    setError(null);
    // The draft preview should include edits made a moment ago.
    (mode === 'draft' ? saveNow() : Promise.resolve(true))
      .then(() => dashboardApi.preview(mode))
      .then((res) => active && setProfile(res.profile))
      .catch((err) => active && setError(err instanceof ApiError ? err.message : 'Could not load the preview.'));
    return () => {
      active = false;
    };
    // Reload when the mode changes or the draft is saved again.
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [mode, version]);

  return (
    <div className={styles.stack}>
      <PageHeader
        title="Profile preview"
        lead={
          mode === 'draft'
            ? 'How your profile will look once you publish your current draft.'
            : state?.publication.is_published
              ? 'What clients see right now.'
              : 'Your profile is not visible to clients right now.'
        }
        actions={
          <div className={styles.segmented} role="tablist" aria-label="Preview mode">
            <button type="button" role="tab" aria-selected={mode === 'draft'} onClick={() => setMode('draft')}>
              Draft
            </button>
            <button type="button" role="tab" aria-selected={mode === 'published'} onClick={() => setMode('published')}>
              Live profile
            </button>
          </div>
        }
      />

      {error && (
        <p className={styles.errorText} role="alert">
          {error}
        </p>
      )}
      {profile === undefined && !error && (
        <div className={styles.loading} role="status">
          <Loader2 className={styles.spin} aria-hidden="true" /> Loading preview…
        </div>
      )}
      {profile === null && (
        <div className={styles.panel}>
          <EmptyState
            icon={<EyeOff size={22} aria-hidden="true" />}
            title="Your profile isn’t published yet"
            action={
              <button type="button" className={styles.ghostButton} onClick={() => setMode('draft')}>
                Preview your draft
              </button>
            }
          >
            Clients can’t see anything until you publish. Use Publish changes in the bar at the bottom when you’re ready.
          </EmptyState>
        </div>
      )}
      {profile && (
        <PublicProfileView
          profile={profile}
          // Reserved for content still to be defined (models only); preview only, so clients never see an empty block.
          extraSection={
            profile.role === 'model' && (
              <section className={styles.igSection} aria-hidden="true">
                <div className={styles.igSlot} />
              </section>
            )
          }
        />
      )}
    </div>
  );
}
