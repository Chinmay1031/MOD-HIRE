import { ArrowLeft } from 'lucide-react';
import { useState } from 'react';
import { Link, useParams } from 'react-router-dom';
import { money } from '@/features/agency/format';
import { Empty, Loading, LoadFailed } from '@/features/community/components/States';
import { useLoad } from '@/features/community/useLoad';
import { hiringApi } from '@/features/hiring/api';
import { NegotiationPanel } from '@/features/hiring/components/NegotiationPanel';
import type { Application } from '@/features/hiring/types';
import { jobPath, publicProfilePath } from '@/routes/paths';
import community from '@/features/community/Community.module.css';
import styles from '@/features/hiring/Hiring.module.css';

type Filter = 'all' | 'you' | 'waitlisted' | 'hired' | 'closed';
const FILTERS: { key: Filter; label: string; test: (a: Application) => boolean }[] = [
  { key: 'all', label: 'All', test: () => true },
  { key: 'you', label: 'Awaiting you', test: (a) => a.awaiting === 'client' && a.status !== 'waitlisted' },
  { key: 'waitlisted', label: 'Waiting list', test: (a) => a.status === 'waitlisted' },
  { key: 'hired', label: 'Hired', test: (a) => a.status === 'hired' },
  { key: 'closed', label: 'Declined / not selected', test: (a) => a.status === 'declined' || a.status === 'not_selected' },
];

/**
 * /work/:id/candidates — everyone who applied (or was invited), side by side,
 * each with their own negotiation. Only the poster decides who is hired.
 */
export function CandidatesPage() {
  const { id = '' } = useParams<{ id: string }>();
  const data = useLoad(() => hiringApi.candidates(id), [id]);
  const [filter, setFilter] = useState<Filter>('all');
  const [open, setOpen] = useState<string | null>(null);

  const back = (
    <Link to={jobPath(id)} className={community.backLink}>
      <ArrowLeft size={16} aria-hidden="true" /> Back to the job
    </Link>
  );
  if (data.error) return <div className={community.pageStack}>{back}<LoadFailed message={data.error} onRetry={data.retry} /></div>;
  if (!data.data) return <Loading label="Loading candidates…" />;
  const { job, results } = data.data;
  const shown = results.filter(FILTERS.find((f) => f.key === filter)!.test);
  const hired = results.filter((a) => a.status === 'hired').length;
  const fmt = (a: Application, amount: string | null) => (amount ? money(amount, a.job.currency) : '—');
  const replace = (next: Application) =>
    data.setData((d) => d && { ...d, results: d.results.map((a) => (a.id === next.id ? next : a)) });

  return (
    <div className={community.pageStack}>
      {back}
      <header className={community.sectionHead} data-tone="dark">
        <div>
          <p className={community.eyebrow}>Candidates</p>
          <h1 className={community.sectionTitle}>{job.title}</h1>
          <p className={community.sectionLead}>
            {hired} of {job.positions} hired · {results.length} {results.length === 1 ? 'candidate' : 'candidates'}
            {job.pricing === 'urgent' && ' · urgent job, fixed price'}. You make the final decision: agreeing on a price never hires
            anyone.
          </p>
        </div>
      </header>

      <div className={styles.sheet}>
        <div className={styles.filters} role="tablist" aria-label="Show">
          {FILTERS.map((f) => (
            <button key={f.key} type="button" role="tab" aria-selected={filter === f.key} onClick={() => setFilter(f.key)}>
              {f.label} ({results.filter(f.test).length})
            </button>
          ))}
        </div>

        {shown.length === 0 ? (
          <Empty title="No candidates here">
            {results.length === 0 ? 'Professionals who apply, or whom you invite, appear here.' : 'Try another filter.'}
          </Empty>
        ) : (
          <div className={styles.tableWrap}>
            <table className={styles.table}>
              <caption className={styles.srOnly}>Candidates and their negotiations</caption>
              <thead>
                <tr>
                  <th scope="col">Professional</th>
                  <th scope="col">Initial</th>
                  <th scope="col">Requested</th>
                  <th scope="col">Latest</th>
                  <th scope="col">Rounds</th>
                  <th scope="col">Status</th>
                  <th scope="col">
                    <span className={styles.srOnly}>Open</span>
                  </th>
                </tr>
              </thead>
              <tbody>
                {shown.map((a) => (
                  <CandidateRows
                    key={a.id}
                    app={a}
                    open={open === a.id}
                    onToggle={() => setOpen(open === a.id ? null : a.id)}
                    fmt={fmt}
                    onChange={replace}
                  />
                ))}
              </tbody>
            </table>
          </div>
        )}
      </div>
    </div>
  );
}

function CandidateRows({
  app,
  open,
  onToggle,
  fmt,
  onChange,
}: {
  app: Application;
  open: boolean;
  onToggle: () => void;
  fmt: (a: Application, amount: string | null) => string;
  onChange: (app: Application) => void;
}) {
  const p = app.professional;
  return (
    <>
      <tr data-awaiting={app.awaiting === 'client' || undefined}>
        <td>
          <span className={styles.person}>
            {p.photo ? <img src={p.photo} alt="" className={styles.avatar} /> : <span className={styles.avatar} aria-hidden="true" />}
            <span>
              {p.is_published ? <Link to={publicProfilePath(p.role, p.id)}>{p.name}</Link> : p.name}
              <span className={styles.sub}>
                {[p.city, p.availability_label].filter(Boolean).join(' · ') || p.role}
              </span>
            </span>
          </span>
        </td>
        <td>{fmt(app, app.initial_price)}</td>
        <td>{fmt(app, app.requested_price)}</td>
        <td>
          <strong>{fmt(app, app.agreed_price ?? app.current_price)}</strong>
        </td>
        <td>
          {app.client_counteroffers}/{app.max_counteroffers}
        </td>
        <td>
          <span className={styles.status} data-status={app.status}>
            {app.status_label}
          </span>
        </td>
        <td>
          <button type="button" className={styles.secondary} onClick={onToggle} aria-expanded={open}>
            {open ? 'Close' : app.actions.length ? 'Review & act' : 'View'}
          </button>
        </td>
      </tr>
      {open && (
        <tr>
          <td colSpan={7}>
            <NegotiationPanel app={app} side="client" onChange={onChange} />
          </td>
        </tr>
      )}
    </>
  );
}
