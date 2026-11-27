import { Check } from 'lucide-react';
import styles from './Progress.module.css';

interface Props {
  labels: string[];
  /** Index of the current step. */
  current: number;
}

/** Step indicator: done steps get a tick, the current one is highlighted. */
export function Progress({ labels, current }: Props) {
  const ratio = labels.length > 1 ? current / (labels.length - 1) : 1;
  return (
    <nav className={styles.progress} aria-label="Registration progress">
      <p className={styles.count}>
        Step {current + 1} of {labels.length}
        <span className={styles.srOnly}>: {labels[current]}</span>
      </p>
      <div className={styles.track} aria-hidden="true">
        <span style={{ transform: `scaleX(${ratio})` }} />
      </div>
      <ol className={styles.steps}>
        {labels.map((label, i) => (
          <li
            key={label}
            className={styles.step}
            data-state={i < current ? 'done' : i === current ? 'current' : 'todo'}
            aria-current={i === current ? 'step' : undefined}
          >
            <span className={styles.marker} aria-hidden="true">
              {i < current ? <Check size={12} strokeWidth={3} /> : i + 1}
            </span>
            <span className={styles.label}>{label}</span>
          </li>
        ))}
      </ol>
    </nav>
  );
}
