import { Check, ChevronDown, Circle, X } from 'lucide-react';
import { useEffect, useRef, useState } from 'react';
import { Link, useLocation } from 'react-router-dom';
import { dashboardPath } from '@/routes/paths';
import { completionChecks, completionPercent } from '../completion';
import { useDashboard } from '../useDashboard';
import styles from '../Dashboard.module.css';

const RING = 2 * Math.PI * 15;

/**
 * Profile completion as a notch on the right edge of the screen (an inline
 * bar on phones). Shows the percentage; opening it lists the steps left.
 */
export function CompletionTab() {
  const { state, values } = useDashboard();
  const [open, setOpen] = useState(false);
  const rootRef = useRef<HTMLDivElement>(null);
  const buttonRef = useRef<HTMLButtonElement>(null);
  const panelRef = useRef<HTMLDivElement>(null);
  const { pathname } = useLocation();

  // A step link was followed: get out of the way.
  useEffect(() => setOpen(false), [pathname]);

  useEffect(() => {
    if (!open) return;
    panelRef.current?.focus();
    const onKey = (e: KeyboardEvent) => {
      if (e.key !== 'Escape') return;
      setOpen(false);
      buttonRef.current?.focus();
    };
    const onPointer = (e: PointerEvent) => {
      if (!rootRef.current?.contains(e.target as Node)) setOpen(false);
    };
    document.addEventListener('keydown', onKey);
    document.addEventListener('pointerdown', onPointer);
    return () => {
      document.removeEventListener('keydown', onKey);
      document.removeEventListener('pointerdown', onPointer);
    };
  }, [open]);

  if (!state) return null;
  const checks = completionChecks(values, state.draft.media);
  const percent = completionPercent(checks);
  const todo = checks.filter((c) => !c.done);
  const done = checks.filter((c) => c.done);

  return (
    <div ref={rootRef} className={styles.completion} data-open={open || undefined}>
      <button
        ref={buttonRef}
        type="button"
        className={styles.completionTab}
        aria-expanded={open}
        aria-controls="completion-panel"
        onClick={() => setOpen((o) => !o)}
      >
        <svg className={styles.ring} viewBox="0 0 36 36" aria-hidden="true">
          <circle cx="18" cy="18" r="15" />
          <circle cx="18" cy="18" r="15" strokeDasharray={RING} strokeDashoffset={RING * (1 - percent / 100)} />
        </svg>
        <span className={styles.tabPercent}>{percent}%</span>
        <span className={styles.tabLabel}>
          Profile<span className={styles.tabLabelLong}> {percent}% complete</span>
        </span>
        <ChevronDown size={16} aria-hidden="true" className={styles.tabChevron} />
        <span className={styles.srOnly}>{open ? ' — hide remaining steps' : ' — show remaining steps'}</span>
      </button>

      <div
        ref={panelRef}
        id="completion-panel"
        className={styles.completionPanel}
        hidden={!open}
        role="region"
        aria-labelledby="completion-title"
        tabIndex={-1}
      >
        <div className={styles.completionHead}>
          <h2 id="completion-title" className={styles.panelTitle}>
            Profile completion
          </h2>
          <button type="button" className={styles.closeButton} onClick={() => setOpen(false)} aria-label="Close">
            <X size={18} aria-hidden="true" />
          </button>
        </div>
        <div className={styles.completionSummary}>
          <span className={styles.percent}>{percent}%</span>
          <span className={styles.small}>
            {todo.length === 0
              ? 'Your profile is complete.'
              : `${todo.length} ${todo.length === 1 ? 'step' : 'steps'} left — complete profiles are easier for clients to book.`}
          </span>
        </div>
        <div className={styles.meter} role="progressbar" aria-valuenow={percent} aria-valuemin={0} aria-valuemax={100} aria-labelledby="completion-title">
          <span style={{ width: `${percent}%` }} />
        </div>

        {todo.length > 0 && (
          <ul className={styles.checklist}>
            {todo.map((c) => (
              <li key={c.label}>
                <Circle size={16} aria-hidden="true" />
                <Link to={dashboardPath(c.section)}>{c.label}</Link>
              </li>
            ))}
          </ul>
        )}
        {done.length > 0 && (
          <details className={styles.doneList}>
            <summary>Completed ({done.length})</summary>
            <ul className={styles.checklist}>
              {done.map((c) => (
                <li key={c.label} data-done>
                  <Check size={16} aria-hidden="true" /> {c.label}
                </li>
              ))}
            </ul>
          </details>
        )}
      </div>
    </div>
  );
}
