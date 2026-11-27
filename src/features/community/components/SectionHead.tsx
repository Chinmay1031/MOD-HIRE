import { ArrowRight } from 'lucide-react';
import type { ReactNode } from 'react';
import { Link } from 'react-router-dom';
import styles from '../Community.module.css';

/** Magazine-style section heading with an optional "view all" link. */
export function SectionHead({
  id,
  eyebrow,
  title,
  lead,
  link,
  action,
  tone = 'dark',
}: {
  id: string;
  eyebrow: string;
  title: string;
  lead?: ReactNode;
  link?: { to: string; label: string };
  /** A button in place of the link, e.g. "Post a job". */
  action?: ReactNode;
  tone?: 'dark' | 'light';
}) {
  return (
    <div className={styles.sectionHead} data-tone={tone}>
      <div>
        <p className={styles.eyebrow}>{eyebrow}</p>
        <h2 id={id} className={styles.sectionTitle}>
          {title}
        </h2>
        {lead && <p className={styles.sectionLead}>{lead}</p>}
      </div>
      {action}
      {link && (
        <Link to={link.to} className={styles.viewAll}>
          {link.label} <ArrowRight size={16} aria-hidden="true" />
        </Link>
      )}
    </div>
  );
}
