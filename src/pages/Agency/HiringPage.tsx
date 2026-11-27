import { useCommunity } from '@/features/community/context';
import { ExternalLink } from 'lucide-react';
import { useCallback, useState } from 'react';
import { Link, useSearchParams } from 'react-router-dom';
import { agencyApi } from '@/features/agency/api';
import { AgencyPage } from '@/features/agency/components/AgencyPage';
import { AssignmentTable } from '@/features/agency/components/AssignmentTable';
import { Avatar } from '@/features/agency/components/Avatar';
import { OfferForm } from '@/features/agency/components/OfferForm';
import type { Assignment, TalentCard, TalentGroup } from '@/features/agency/types';
import { useLiveRefresh } from '@/features/agency/useLiveRefresh';
import { Empty, Loading, LoadFailed } from '@/features/community/components/States';
import { place } from '@/features/community/format';
import { useDebounced, useLoad } from '@/features/community/useLoad';
import { publicProfilePath } from '@/routes/paths';
import styles from '@/features/agency/Agency.module.css';

const TABS = [
  { key: 'all', label: 'All' },
  { key: 'available', label: 'Available' },
  { key: 'working', label: 'Working' },
  { key: 'upcoming', label: 'Upcoming' },
  { key: 'completed', label: 'Completed' },
  { key: 'offers', label: 'Offers' },
] as const;
type Tab = (typeof TABS)[number]['key'];

const COPY = {
  models: {
    eyebrow: 'Hire model',
    title: 'Model hiring & management',
    lead: 'Find models, send job offers and follow every booking from offer to payment.',
    all: 'All models',
    noun: 'models',
  },
  creatives: {
    eyebrow: 'Hire PH/VM',
    title: 'Photographer & videomaker hiring',
    lead: 'Find photographers and videomakers, send job offers and manage confirmed assignments.',
    all: 'All professionals',
    noun: 'photographers or videomakers',
  },
} as const;

const PAGE_SIZE = 24;

/** /agency/models and /agency/creatives: one page, two talent groups. */
export function HiringPage({ group }: { group: TalentGroup }) {
  const copy = COPY[group];
  const [tab, setTab] = useState<Tab>('all');
  const options = useLoad(() => agencyApi.options(), []);

  return (
    <AgencyPage
      id="hiring-title"
      eyebrow={copy.eyebrow}
      title={copy.title}
      lead={copy.lead}
      permission={group === 'creatives' ? ['talent.view', 'bookings.view', 'productions.view'] : ['talent.view', 'bookings.view']}
    >
      <div className={styles.tabs} role="tablist" aria-label="Show">
        {TABS.map((t) => (
          <button
            key={t.key}
            type="button"
            role="tab"
            id={`tab-${t.key}`}
            aria-selected={tab === t.key}
            aria-controls="hiring-panel"
            className={styles.tab}
            onClick={() => setTab(t.key)}
          >
            {t.key === 'all' ? copy.all : t.label}
          </button>
        ))}
      </div>
      <div id="hiring-panel" role="tabpanel" aria-labelledby={`tab-${tab}`} className={styles.block}>
        {tab === 'all' || tab === 'available' ? (
          <Directory key={tab} group={group} scope={tab} noun={copy.noun} options={options.data} />
        ) : (
          <Bookings key={tab} group={group} state={tab} noun={copy.noun} options={options.data} />
        )}
      </div>
    </AgencyPage>
  );
}

function Directory({
  group,
  scope,
  noun,
  options,
}: {
  group: TalentGroup;
  scope: 'all' | 'available';
  noun: string;
  options: Parameters<typeof OfferForm>[0]['options'];
}) {
  const [search, setSearch] = useState({ q: '', city: '', rosterOnly: false });
  const query = useDebounced(search);
  const [page, setPage] = useState(1);
  const [offering, setOffering] = useState<TalentCard | null>(null);
  // Opened from a production ("Book PH/VM"): the offer is linked to it.
  const [params] = useSearchParams();
  const productionId = params.get('production');
  const { can } = useCommunity();
  // Same rule as the server: booking roles, or production roles for photographers/videomakers.
  const canOffer = can(['bookings.manage']) || (group === 'creatives' && can(['productions.manage']));
  const [sent, setSent] = useState<Assignment | null>(null);
  const talent = useLoad(
    () =>
      agencyApi.talent({
        group,
        q: query.q.trim(),
        city: query.city.trim(),
        scope: query.rosterOnly ? 'roster' : scope === 'available' ? 'available' : '',
        page,
        size: PAGE_SIZE,
      }),
    [group, scope, query.q, query.city, query.rosterOnly, page],
  );
  useLiveRefresh(talent.retry);
  const update = (changes: Partial<typeof search>) => {
    setSearch((s) => ({ ...s, ...changes }));
    setPage(1);
  };

  return (
    <>
      <div className={styles.filters} role="search">
        <label className={styles.control}>
          Search by name
          <input type="search" value={search.q} onChange={(e) => update({ q: e.target.value })} />
        </label>
        <label className={styles.control}>
          City
          <input value={search.city} onChange={(e) => update({ city: e.target.value })} />
        </label>
        <label className={styles.checkControl}>
          <input type="checkbox" checked={search.rosterOnly} onChange={(e) => update({ rosterOnly: e.target.checked })} />
          Only my roster
        </label>
      </div>
      <p className={styles.note}>
        {scope === 'available'
          ? 'People who aren’t on one of your bookings right now. Bookings they have with other agencies aren’t visible to you.'
          : 'Everyone with a published profile, plus your own roster.'}
      </p>

      {sent && (
        <p className={styles.badge} data-tone="live" role="status">
          Offer sent to {sent.talent.name}. It appears under Offers until they reply.
        </p>
      )}
      {offering && (
        <OfferForm
          talent={offering}
          productionId={productionId}
          options={options}
          onCancel={() => setOffering(null)}
          onSent={(a) => {
            setOffering(null);
            setSent(a);
          }}
        />
      )}

      {talent.error ? (
        <LoadFailed message={talent.error} onRetry={talent.retry} />
      ) : !talent.data ? (
        <Loading label="Loading directory…" />
      ) : talent.data.results.length === 0 ? (
        <Empty title={`No ${noun} found`}>
          {query.q || query.city || query.rosterOnly
            ? 'Try a different name or city, or clear the filters.'
            : `${noun[0]!.toUpperCase()}${noun.slice(1)} appear here once they publish their profile or join your roster.`}
        </Empty>
      ) : (
        <>
          <p className={styles.note}>{talent.data.count} found</p>
          <div className={styles.directory}>
            {talent.data.results.map((person) => (
              <article key={person.id} className={styles.talent}>
                <div className={styles.talentHead}>
                  <Avatar name={person.name} photo={person.photo} size="md" />
                  <div>
                    <p className={styles.talentName}>{person.name}</p>
                    <p className={styles.talentMeta}>
                      {[person.role_label, place(person)].filter(Boolean).join(' · ')}
                    </p>
                  </div>
                </div>
                <div className={styles.badges}>
                  {person.current_assignment ? (
                    <span className={styles.badge} data-tone="live">
                      Working · {person.current_assignment.title}
                    </span>
                  ) : person.availability_label ? (
                    <span className={styles.badge} data-tone={person.availability === 'available' ? undefined : 'off'}>
                      {person.availability_label}
                    </span>
                  ) : null}
                  {person.on_roster && <span className={styles.badge}>On your roster</span>}
                  {!person.is_published && (
                    <span className={styles.badge} data-tone="off">
                      Profile not published
                    </span>
                  )}
                </div>
                {person.specializations.length > 0 && (
                  <p className={styles.talentMeta}>{person.specializations.slice(0, 4).join(', ')}</p>
                )}
                <div className={styles.actions}>
                  {canOffer && (
                    <button
                      type="button"
                      className={`${styles.button} ${styles.small}`}
                      onClick={() => {
                        setSent(null);
                        setOffering(person);
                        window.scrollTo({ top: 0, behavior: 'smooth' });
                      }}
                    >
                      Offer a job
                    </button>
                  )}
                  {person.is_published && (
                    <Link to={publicProfilePath(person.role, person.id)} className={`${styles.ghostButton} ${styles.small}`}>
                      Profile & portfolio <ExternalLink size={14} aria-hidden="true" />
                    </Link>
                  )}
                </div>
              </article>
            ))}
          </div>
          <Pager page={page} hasNext={talent.data.has_next} onPage={setPage} />
        </>
      )}
    </>
  );
}

const STATE_COPY: Record<'working' | 'upcoming' | 'completed' | 'offers', { empty: string; caption: string }> = {
  working: { empty: 'currently on assignment', caption: 'Bookings running now' },
  upcoming: { empty: 'booked for upcoming work', caption: 'Accepted bookings that haven’t started' },
  completed: { empty: 'with completed bookings', caption: 'Finished bookings, newest first' },
  offers: { empty: 'with open or answered offers', caption: 'Offers: awaiting reply, declined or cancelled' },
};

/** Bookings in one state; also used by the Bookings page (group "all"). */
export function Bookings({
  group,
  state,
  noun,
  options,
}: {
  group: TalentGroup | 'all';
  state: 'working' | 'upcoming' | 'completed' | 'offers';
  noun: string;
  options: Parameters<typeof AssignmentTable>[0]['options'];
}) {
  const [page, setPage] = useState(1);
  const rows = useLoad(() => agencyApi.assignments({ state, group, page }), [state, group, page]);
  useLiveRefresh(rows.retry);
  const { setData } = rows;
  const onChanged = useCallback(
    (updated: Assignment) => setData((d) => d && { ...d, results: d.results.map((r) => (r.id === updated.id ? updated : r)) }),
    [setData],
  );

  if (rows.error) return <LoadFailed message={rows.error} onRetry={rows.retry} />;
  if (!rows.data) return <Loading label="Loading bookings…" />;
  if (rows.data.results.length === 0) {
    return (
      <Empty title={`No ${noun} ${STATE_COPY[state].empty}`}>
        {state === 'offers' ? 'Offers you send from the directory appear here until they’re answered.' : undefined}
      </Empty>
    );
  }
  return (
    <>
      <p className={styles.note}>
        {rows.data.count} {rows.data.count === 1 ? 'booking' : 'bookings'}
      </p>
      <AssignmentTable
        rows={rows.data.results}
        options={options}
        onChanged={onChanged}
        showRole={group !== 'models'}
        caption={STATE_COPY[state].caption}
      />
      <Pager page={page} hasNext={rows.data.has_next} onPage={setPage} />
    </>
  );
}

export function Pager({ page, hasNext, onPage }: { page: number; hasNext: boolean; onPage: (page: number) => void }) {
  if (page === 1 && !hasNext) return null;
  return (
    <div className={styles.actions}>
      <button type="button" className={`${styles.ghostButton} ${styles.small}`} disabled={page === 1} onClick={() => onPage(page - 1)}>
        Previous
      </button>
      <button type="button" className={`${styles.ghostButton} ${styles.small}`} disabled={!hasNext} onClick={() => onPage(page + 1)}>
        Next
      </button>
    </div>
  );
}
