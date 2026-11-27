import { ArrowUpRight, Search, Wallet } from 'lucide-react';
import { Link } from 'react-router-dom';
import { PATHS } from '@/routes/paths';
import community from '@/features/community/Community.module.css';
import styles from '../Hiring.module.css';

const CARDS = [
  {
    number: '01',
    title: 'Find & Hire',
    text: 'Discover, select, and hire the right professionals for your projects.',
    to: PATHS.findHire,
    icon: <Search size={22} aria-hidden="true" />,
  },
  {
    number: '02',
    title: 'Work & Payments',
    text: 'Track payments, review completed projects, and access your professional network.',
    to: PATHS.workPayments,
    icon: <Wallet size={22} aria-hidden="true" />,
  },
];

/** A client's Hire Work on /home: two cards, one above the other. */
export function HireCards() {
  return (
    <section id="hire-work" className={`${community.work} ${styles.hireCards}`} aria-labelledby="hire-work-title">
      <div className={community.sectionHead} data-tone="dark">
        <div>
          <p className={community.eyebrow}>Hire work</p>
          <h2 id="hire-work-title" className={community.sectionTitle}>
            Hire Work
          </h2>
        </div>
      </div>
      {CARDS.map((c) => (
        <article key={c.number} className={styles.hireCard}>
          <span className={styles.hireIcon}>{c.icon}</span>
          <div className={styles.hireText}>
            <span className={styles.hireNumber}>{c.number}</span>
            <h3 className={styles.hireTitle}>
              <Link to={c.to} className={community.cardLink}>
                {c.title}
              </Link>
            </h3>
            <p className={styles.hireLead}>{c.text}</p>
          </div>
          <ArrowUpRight size={22} className={styles.hireArrow} aria-hidden="true" />
        </article>
      ))}
    </section>
  );
}
