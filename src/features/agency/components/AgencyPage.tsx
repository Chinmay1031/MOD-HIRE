import { ArrowLeft } from 'lucide-react';
import type { ReactNode } from 'react';
import { Link } from 'react-router-dom';
import { useCommunity } from '@/features/community/context';
import { SectionHead } from '@/features/community/components/SectionHead';
import { PATHS } from '@/routes/paths';
import community from '@/features/community/Community.module.css';
import type { Permission } from '../types';
import styles from '../Agency.module.css';

/**
 * Frame of every /agency/… page: back to the dashboard, a heading, one light
 * panel. `permission` (any of) is the area's entry requirement; the API
 * enforces it too, this only says so plainly instead of showing errors.
 */
export function AgencyPage({
  id,
  eyebrow,
  title,
  lead,
  permission,
  children,
}: {
  id: string;
  eyebrow: string;
  title: string;
  lead: string;
  permission?: Permission[];
  children: ReactNode;
}) {
  const { workspace, can } = useCommunity();
  const allowed = workspace !== null && can(permission);
  return (
    <div className={community.pageStack}>
      <Link to={PATHS.home} className={community.backLink}>
        <ArrowLeft size={16} aria-hidden="true" /> Back to dashboard
      </Link>
      <SectionHead id={id} eyebrow={eyebrow} title={title} lead={lead} />
      <div className={styles.panel}>
        {allowed ? (
          children
        ) : workspace === null ? (
          <p>This area is for agencies and their team.</p>
        ) : (
          <p>
            Your role ({workspace.active_roles.map((r) => r.label).join(', ')}) doesn’t include this area. Ask the company
            owner if you need access.
          </p>
        )}
      </div>
    </div>
  );
}
