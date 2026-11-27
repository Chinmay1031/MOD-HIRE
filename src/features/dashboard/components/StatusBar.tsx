import { AlertTriangle, Check, CloudOff, Loader2, PenLine, UploadCloud } from 'lucide-react';
import { useState } from 'react';
import { Link } from 'react-router-dom';
import { dashboardPath } from '@/routes/paths';
import { useDashboard } from '../useDashboard';
import styles from '../Dashboard.module.css';

const SECTION_FOR: Record<string, Parameters<typeof dashboardPath>[0]> = {
  country: 'profile',
  city: 'profile',
  profile_photo: 'profile',
  specializations: 'career',
};

/**
 * Always-visible save state with SAVE DRAFT, DISCARD DRAFT and PUBLISH CHANGES.
 * Drafts autosave; only Publish changes what clients see.
 */
export function StatusBar() {
  const { state, status, statusMessage, saveNow, publish, discard, resolveConflict } = useDashboard();
  const [busy, setBusy] = useState<'publish' | 'discard' | 'save' | null>(null);
  const [problems, setProblems] = useState<Record<string, string> | null>(null);
  const [message, setMessage] = useState<string | null>(null);
  const [confirmDiscard, setConfirmDiscard] = useState(false);
  if (!state) return null;

  const pub = state.publication;
  const pending = status === 'unsaved' || status === 'saving' || status === 'error' || status === 'conflict';
  const allPublished = !pending && pub.is_published && !pub.has_unpublished_changes;

  let icon = <Check size={16} aria-hidden="true" />;
  let label = 'Draft saved';
  if (status === 'unsaved') [icon, label] = [<PenLine key="u" size={16} aria-hidden="true" />, 'Unsaved changes'];
  else if (status === 'saving') [icon, label] = [<Loader2 key="s" size={16} className={styles.spin} aria-hidden="true" />, 'Saving…'];
  else if (status === 'error') [icon, label] = [<CloudOff key="e" size={16} aria-hidden="true" />, 'Save failed'];
  else if (status === 'conflict') [icon, label] = [<AlertTriangle key="c" size={16} aria-hidden="true" />, 'Changed elsewhere'];
  else if (allPublished) label = 'All changes published';
  else if (!pub.has_unpublished_changes && !pub.is_published && pub.has_published_version) label = 'Profile hidden';

  async function onPublish() {
    setBusy('publish');
    setProblems(null);
    setMessage(null);
    const result = await publish();
    setBusy(null);
    if (result.ok) setMessage('Published. Clients now see your latest profile.');
    else {
      setProblems(result.problems ?? null);
      setMessage(result.message ?? 'Publishing failed. Your draft is safe.');
    }
  }

  async function onDiscard() {
    setBusy('discard');
    setConfirmDiscard(false);
    const ok = await discard();
    setBusy(null);
    setMessage(ok ? 'Draft discarded. You’re back to your published profile.' : null);
  }

  async function onSave() {
    setBusy('save');
    await saveNow();
    setBusy(null);
  }

  return (
    <div className={styles.statusBar} role="region" aria-label="Save and publish">
      <div className={styles.statusInner}>
        <p className={styles.status} data-status={allPublished ? 'published' : status} role="status" aria-live="polite">
          {icon} <span>{label}</span>
          {pub.has_unpublished_changes && !pending && pub.has_published_version && (
            <span className={styles.statusNote}>· not yet published</span>
          )}
        </p>

        <div className={styles.statusActions}>
          <button type="button" className={styles.ghostButton} onClick={onSave} disabled={busy !== null || status === 'conflict'}>
            {busy === 'save' ? 'Saving…' : 'Save draft'}
          </button>
          {pub.has_published_version && pub.has_unpublished_changes && (
            <button
              type="button"
              className={styles.ghostButton}
              onClick={() => setConfirmDiscard(true)}
              disabled={busy !== null}
            >
              Discard draft
            </button>
          )}
          <button
            type="button"
            className={styles.primaryButton}
            onClick={onPublish}
            disabled={busy !== null || status === 'conflict' || (!pub.has_unpublished_changes && pub.is_published)}
          >
            {busy === 'publish' ? (
              <>
                <Loader2 size={16} className={styles.spin} aria-hidden="true" /> Publishing…
              </>
            ) : (
              <>
                <UploadCloud size={16} aria-hidden="true" /> Publish changes
              </>
            )}
          </button>
        </div>
      </div>

      {confirmDiscard && (
        <div className={styles.statusPanel} role="alertdialog" aria-labelledby="discard-title">
          <p id="discard-title">
            Discard all unpublished changes? Your profile goes back to what clients see now. Published photos are kept.
          </p>
          <div className={styles.statusActions}>
            <button type="button" className={styles.ghostButton} onClick={() => setConfirmDiscard(false)} autoFocus>
              Keep editing
            </button>
            <button type="button" className={styles.dangerButton} onClick={onDiscard}>
              Discard draft
            </button>
          </div>
        </div>
      )}

      {status === 'conflict' && (
        <div className={styles.statusPanel} role="alert">
          <p>
            {statusMessage ?? 'Your profile was changed on another device or tab.'} Choose which version to keep — nothing
            is saved until you do.
          </p>
          <div className={styles.statusActions}>
            <button type="button" className={styles.ghostButton} onClick={() => void resolveConflict('reload')}>
              Load the latest version
            </button>
            <button type="button" className={styles.primaryButton} onClick={() => void resolveConflict('overwrite')}>
              Keep my changes
            </button>
          </div>
        </div>
      )}

      {status === 'error' && (
        <div className={styles.statusPanel} role="alert">
          <p>{statusMessage ?? 'Your changes could not be saved.'} Your edits are still here.</p>
          <div className={styles.statusActions}>
            <button type="button" className={styles.primaryButton} onClick={onSave}>
              Retry
            </button>
          </div>
        </div>
      )}

      {status === 'unsaved' && statusMessage && (
        <div className={styles.statusPanel} role="alert">
          <p>{statusMessage}</p>
        </div>
      )}

      {(message || problems) && (
        <div className={styles.statusPanel} role={problems ? 'alert' : 'status'}>
          {message && <p>{message}</p>}
          {problems && (
            <ul className={styles.problemList}>
              {Object.entries(problems).map(([key, text]) => (
                <li key={key}>
                  {/* Photographers fix everything on the Overview. */}
                  <Link to={dashboardPath(state?.role === 'model' ? (SECTION_FOR[key] ?? 'home') : 'home')}>{text}</Link>
                </li>
              ))}
            </ul>
          )}
          <button
            type="button"
            className={styles.textButton}
            onClick={() => {
              setMessage(null);
              setProblems(null);
            }}
          >
            Dismiss
          </button>
        </div>
      )}
    </div>
  );
}
