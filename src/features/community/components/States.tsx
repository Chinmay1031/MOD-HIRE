import { Loader2, RotateCcw } from 'lucide-react';
import type { ReactNode } from 'react';
import styles from '../Community.module.css';

/** Loading, error and empty states shared by the homepage sections. */
export function Loading({ label }: { label: string }) {
  return (
    <div className={styles.state} role="status">
      <Loader2 size={18} className={styles.spin} aria-hidden="true" /> {label}
    </div>
  );
}

export function LoadFailed({ message, onRetry }: { message: string; onRetry: () => void }) {
  return (
    <div className={styles.state} role="alert">
      <span>{message}</span>
      <button type="button" className={styles.retry} onClick={onRetry}>
        <RotateCcw size={14} aria-hidden="true" /> Try again
      </button>
    </div>
  );
}

export function Empty({ title, children }: { title: string; children?: ReactNode }) {
  return (
    <div className={styles.empty}>
      <p className={styles.emptyTitle}>{title}</p>
      {children && <p className={styles.emptyText}>{children}</p>}
    </div>
  );
}
