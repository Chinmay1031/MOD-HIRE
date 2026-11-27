import { ArrowUpRight } from 'lucide-react';
import type { ReactNode } from 'react';
import { Link } from 'react-router-dom';
import { useCommunity } from '@/features/community/context';
import { SectionHead } from '@/features/community/components/SectionHead';
import { LoadFailed, Loading } from '@/features/community/components/States';
import { useLoad } from '@/features/community/useLoad';
import community from '@/features/community/Community.module.css';
import { agencyApi } from '../api';
import { CARD_LINK, ROLE_CONFIG, type CardId } from '../roles';
import { useLiveRefresh } from '../useLiveRefresh';
import { CARD_TITLES } from '../labels';
import { CardBody } from './DashboardCards';
import { TodoCard } from './TodoCard';
import styles from '../Agency.module.css';

/**
 * The agency dashboard on /home, in place of the jobs list. One component for
 * all eight roles: the active role's configuration (roles.ts) picks the title,
 * the four primary cards, the secondary card, the To-Do list and the actions.
 */
export function AgencyDashboard() {
  const { workspace, can } = useCommunity();
  const role = workspace!.active_role;
  const config = ROLE_CONFIG[role];
  const ids: CardId[] = [...config.primary, config.secondary];
  const key = ids.join(',');
  const cards = useLoad(() => agencyApi.dashboard(ids), [key]);
  useLiveRefresh(cards.retry);
  const data = cards.data?.cards;
  const actions = config.actions.filter((a) => can(a.permission));

  return (
    <section id="hire-work" className={`${community.work} ${styles.dashboard}`} aria-labelledby="dashboard-title">
      <SectionHead id="dashboard-title" eyebrow={`Agency · ${config.label}`} title={config.title} />

      {actions.length > 0 && (
        <nav className={styles.quickActions} aria-label="Quick actions">
          {actions.map((a) => (
            <Link key={a.label} to={a.to}>
              {a.label}
            </Link>
          ))}
        </nav>
      )}

      {cards.error && !data ? (
        <LoadFailed message={cards.error} onRetry={cards.retry} />
      ) : !data ? (
        <Loading label="Loading your dashboard…" />
      ) : (
        <>
          <div className={styles.cards}>
            {config.primary.map((id, i) => (
              <DashboardCard key={id} id={id} number={i + 1} data={data[id]} />
            ))}
          </div>
          <div className={`${styles.cards} ${styles.secondaryRow}`}>
            <DashboardCard id={config.secondary} number={5} data={data[config.secondary]} />
            <TodoCard number="06" title={config.todoTitle} refreshKey={role} />
          </div>
        </>
      )}
    </section>
  );
}

function DashboardCard({ id, number, data }: { id: CardId; number: number; data: unknown }) {
  const link = CARD_LINK[id];
  const title = CARD_TITLES[id];
  const failed = !data || (typeof data === 'object' && 'error' in (data as object));
  return (
    <Card number={String(number).padStart(2, '0')} title={title} to={link.to} hint={link.hint}>
      {failed ? (
        // The server refused this card for the current role (it never sends data it shouldn't).
        <p className={styles.cardEmpty}>Not available for your role.</p>
      ) : (
        <CardBody id={id} data={data} />
      )}
    </Card>
  );
}

/** A whole-surface link: the title is the link, stretched over the card. */
function Card({ number, title, to, hint, children }: { number: string; title: string; to: string; hint: string; children: ReactNode }) {
  return (
    <article className={`${styles.card} ${styles.glassCard}`}>
      <header className={styles.cardHead}>
        <span className={styles.cardNumber}>{number}</span>
        <h3 className={styles.cardTitle}>
          <Link to={to} className={community.cardLink} aria-label={`${title} — ${hint}`}>
            {title}
          </Link>
        </h3>
        <ArrowUpRight size={18} className={styles.cardArrow} aria-hidden="true" />
      </header>
      <div className={styles.cardBody}>{children}</div>
    </article>
  );
}
