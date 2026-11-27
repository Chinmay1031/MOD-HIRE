import { useOutletContext } from 'react-router-dom';
import type { AgencyRole, Permission, Workspace } from '@/features/agency/types';
import type { AccountSummary } from '@/features/registration/types';

export interface CommunityContext {
  account: AccountSummary;
  canPostJobs: boolean;
  /** The agency workspace (agency accounts and their team); null for everyone else. */
  workspace: Workspace | null;
  /** True when the workspace holds any of `perms` (or `perms` is empty). Always false outside an agency. */
  can: (perms?: Permission[]) => boolean;
  /** "Log in as": preview another role (null returns to one's own). */
  setPreview: (role: AgencyRole | null) => Promise<void>;
}

/** The signed-in account, provided by CommunityLayout to every shared page. */
export const useCommunity = () => useOutletContext<CommunityContext>();
