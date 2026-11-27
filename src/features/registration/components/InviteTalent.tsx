import { useState, type FormEvent } from 'react';
import { ApiError, registrationApi } from '../api';
import type { Invitation } from '../types';
import { checkEmail } from '../validation';
import styles from './Lists.module.css';

const ROLES: { value: Invitation['invited_role']; label: string }[] = [
  { value: 'model', label: 'Model' },
  { value: 'photographer', label: 'Photographer' },
  { value: 'videomaker', label: 'Videomaker' },
];

const STATUS: Record<Invitation['status'], string> = {
  pending: 'Pending — awaiting their acceptance',
  accepted: 'Accepted',
  declined: 'Declined',
  cancelled: 'Cancelled',
};

/**
 * Agencies invite professionals by their registered email. Every invitation
 * stays pending until the invited person accepts it from their own account.
 */
export function InviteTalent({
  invitations,
  onChange,
}: {
  invitations: Invitation[];
  onChange: (list: Invitation[]) => void;
}) {
  const [email, setEmail] = useState('');
  const [role, setRole] = useState<Invitation['invited_role']>('model');
  const [error, setError] = useState<string | null>(null);
  const [saving, setSaving] = useState(false);

  async function invite(e: FormEvent) {
    e.preventDefault();
    const problem = checkEmail(email);
    if (problem) return setError(problem);
    setSaving(true);
    setError(null);
    try {
      const created = await registrationApi.invite(email.trim(), role);
      onChange([created, ...invitations]);
      setEmail('');
    } catch (err) {
      setError(err instanceof ApiError ? (err.fields.email ?? err.message) : 'Could not send the invitation.');
    } finally {
      setSaving(false);
    }
  }

  return (
    <section className={styles.block} aria-labelledby="invite-title">
      <h3 id="invite-title" className={styles.title}>
        Invitations
      </h3>
      <form className={styles.form} onSubmit={invite} noValidate>
        <label className={styles.wide}>
          <span>Their registered email</span>
          <input type="email" value={email} onChange={(e) => setEmail(e.target.value)} autoComplete="off" />
        </label>
        <label>
          <span>Invite as</span>
          <select value={role} onChange={(e) => setRole(e.target.value as Invitation['invited_role'])}>
            {ROLES.map((r) => (
              <option key={r.value} value={r.value}>
                {r.label}
              </option>
            ))}
          </select>
        </label>
        <button type="submit" className={styles.add} disabled={saving}>
          {saving ? 'Sending…' : 'Send invitation'}
        </button>
      </form>
      {error && (
        <p className={styles.error} role="alert">
          {error}
        </p>
      )}
      {invitations.length > 0 ? (
        <ul className={styles.list}>
          {invitations.map((inv) => (
            <li key={inv.id} className={styles.row}>
              <div className={styles.rowText}>
                <strong>{inv.email}</strong>
                <span className={styles.muted}>
                  {ROLES.find((r) => r.value === inv.invited_role)?.label} · {STATUS[inv.status]}
                </span>
              </div>
            </li>
          ))}
        </ul>
      ) : (
        <p className={styles.muted}>No invitations yet. You can also do this later from your dashboard.</p>
      )}
    </section>
  );
}
