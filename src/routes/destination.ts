import type { AccountSummary } from '@/features/registration/types';
import { PATHS, registerAs } from './paths';

/**
 * Where a signed-in user belongs: anyone still verifying finishes that first,
 * finished registrations land on the shared homepage, the rest on /account.
 */
export function destinationFor(account: AccountSummary) {
  // Team members are invited into a finished agency: straight to its workspace.
  if (account.role === 'staff') return PATHS.home;
  if (account.phone_verification_required && !account.contact_verified) return registerAs(account.role);
  if (account.onboarding_completed) return PATHS.home;
  return PATHS.account;
}
