import { useState } from 'react';
import { ApiError } from '@/features/registration/api';
import type { AgencyRole, Workspace } from '../types';
import styles from '../Agency.module.css';

/**
 * "Log in as:" — preview the platform as another agency role. Only shown when
 * the server says this account may preview; the server also applies the
 * previewed role's permissions, so this is never a way to gain access.
 */
export function RoleSwitcher({ workspace, onChange }: { workspace: Workspace; onChange: (role: AgencyRole | null) => Promise<void> }) {
  const [busy, setBusy] = useState(false);
  const [error, setError] = useState<string | null>(null);
  const own = workspace.roles[0].value;

  async function choose(role: AgencyRole) {
    setBusy(true);
    setError(null);
    try {
      await onChange(role === own ? null : role);
    } catch (err) {
      setError(err instanceof ApiError ? err.message : 'Could not switch role.');
    } finally {
      setBusy(false);
    }
  }

  return (
    <label className={styles.roleSwitch} title={error ?? 'Preview the platform as another role'}>
      <span>Log in as:</span>
      <select
        value={workspace.active_role}
        onChange={(e) => choose(e.target.value as AgencyRole)}
        disabled={busy}
        aria-describedby={error ? 'role-switch-error' : undefined}
      >
        {workspace.preview_roles.map((r) => (
          <option key={r.value} value={r.value}>
            {r.label}
          </option>
        ))}
      </select>
      {error && (
        <span id="role-switch-error" className={styles.srOnly} role="alert">
          {error}
        </span>
      )}
    </label>
  );
}
