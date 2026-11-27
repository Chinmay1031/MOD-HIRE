import { Loader2 } from 'lucide-react';
import { useState } from 'react';
import { PageHeader } from '@/features/dashboard/components/PageHeader';
import { communityApi } from '@/features/community/api';
import { EventCard } from '@/features/community/components/EventCard';
import { Empty, Loading, LoadFailed } from '@/features/community/components/States';
import type { EventCard as Event } from '@/features/community/types';
import { useLoad } from '@/features/community/useLoad';
import dash from '@/features/dashboard/Dashboard.module.css';
import styles from '@/features/community/Community.module.css';

type When = 'upcoming' | 'past';

/** /events — upcoming events, nearest first, with past ones in an archive tab. */
export function EventsPage() {
  const [when, setWhen] = useState<When>('upcoming');
  return (
    <div className={styles.pageStack}>
      <PageHeader
        title="Events"
        lead="Fashion weeks, castings, workshops and industry gatherings. Past events move to the archive automatically."
        actions={
          <div className={dash.segmented} role="tablist" aria-label="Which events">
            <button type="button" role="tab" aria-selected={when === 'upcoming'} onClick={() => setWhen('upcoming')}>
              Upcoming
            </button>
            <button type="button" role="tab" aria-selected={when === 'past'} onClick={() => setWhen('past')}>
              Archive
            </button>
          </div>
        }
      />
      <EventList key={when} when={when} />
    </div>
  );
}

function EventList({ when }: { when: When }) {
  const first = useLoad(() => communityApi.events(when, 1), [when]);
  const [more, setMore] = useState<{ page: number; items: Event[]; hasNext: boolean } | null>(null);
  const [loadingMore, setLoadingMore] = useState(false);
  const events = [...(first.data?.results ?? []), ...(more?.items ?? [])];
  const hasNext = more ? more.hasNext : first.data?.has_next;

  async function loadMore() {
    const page = (more?.page ?? 1) + 1;
    setLoadingMore(true);
    try {
      const res = await communityApi.events(when, page);
      setMore({ page, items: [...(more?.items ?? []), ...res.results], hasNext: res.has_next });
    } finally {
      setLoadingMore(false);
    }
  }

  if (first.error) return <LoadFailed message={first.error} onRetry={first.retry} />;
  if (!first.data) return <Loading label="Loading events…" />;
  if (events.length === 0) {
    return when === 'upcoming' ? (
      <Empty title="No upcoming events">New events will appear here as they’re announced.</Empty>
    ) : (
      <Empty title="The archive is empty">Events move here once they’ve finished.</Empty>
    );
  }
  return (
    <>
      <ul className={styles.eventGrid} aria-label={when === 'upcoming' ? 'Upcoming events' : 'Past events'}>
        {events.map((event) => (
          <li key={event.id}>
            <EventCard event={event} />
          </li>
        ))}
      </ul>
      {hasNext && (
        <div className={styles.sectionFoot}>
          <button type="button" className={styles.secondaryCta} data-tone="dark" onClick={loadMore} disabled={loadingMore}>
            {loadingMore && <Loader2 size={16} className={styles.spin} aria-hidden="true" />} Show more
          </button>
        </div>
      )}
    </>
  );
}
