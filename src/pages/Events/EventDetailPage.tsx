import { ArrowLeft, Clock, ExternalLink, Globe, MapPin } from 'lucide-react';
import { useEffect } from 'react';
import { Link, useParams } from 'react-router-dom';
import { communityApi } from '@/features/community/api';
import { Cover } from '@/features/community/components/Cover';
import { Empty, Loading, LoadFailed } from '@/features/community/components/States';
import { formatDateTime, formatTime, place } from '@/features/community/format';
import { useLoad } from '@/features/community/useLoad';
import { PATHS } from '@/routes/paths';
import styles from '@/features/community/Community.module.css';

const sameDay = (a: string, b: string) => new Date(a).toDateString() === new Date(b).toDateString();

/** /events/:id — one event (upcoming or archived). */
export function EventDetailPage() {
  const { id = '' } = useParams<{ id: string }>();
  const event = useLoad(() => communityApi.event(id), [id]);

  useEffect(() => {
    if (event.data) document.title = `${event.data.title} · HIRE.MOD`;
  }, [event.data]);

  const back = (
    <Link to={PATHS.events} className={styles.backLink}>
      <ArrowLeft size={16} aria-hidden="true" /> All events
    </Link>
  );
  if (event.status === 404) {
    return (
      <div className={styles.pageStack}>
        {back}
        <div className={styles.article}>
          <Empty title="This event isn’t available" />
        </div>
      </div>
    );
  }
  if (event.error) return <LoadFailed message={event.error} onRetry={event.retry} />;
  if (!event.data) return <Loading label="Loading event…" />;
  const e = event.data;
  const finished = new Date(e.ends_at ?? e.starts_at).getTime() < Date.now();
  const when = e.ends_at
    ? sameDay(e.starts_at, e.ends_at)
      ? `${formatDateTime(e.starts_at)} – ${formatTime(e.ends_at)}`
      : `${formatDateTime(e.starts_at)} – ${formatDateTime(e.ends_at)}`
    : formatDateTime(e.starts_at);
  const where = e.is_online ? 'Online' : [e.venue, place(e)].filter(Boolean).join(' · ');

  return (
    <div className={styles.pageStack}>
      {back}
      <article className={styles.article} aria-labelledby="event-title">
        <p className={styles.kicker}>
          {e.category_label}
          {finished && ' · Past event'}
        </p>
        <h1 id="event-title" className={styles.articleTitle}>
          {e.title}
        </h1>
        <p className={styles.articleLead}>{e.summary}</p>
        <dl className={styles.facts}>
          <div>
            <dt>
              <Clock size={15} aria-hidden="true" /> When
            </dt>
            <dd>{when}</dd>
          </div>
          {where && (
            <div>
              <dt>
                {e.is_online ? <Globe size={15} aria-hidden="true" /> : <MapPin size={15} aria-hidden="true" />} Where
              </dt>
              <dd>{where}</dd>
            </div>
          )}
        </dl>
        {e.image_url && <Cover src={e.image_url} ratio="16 / 9" eager />}
        {e.description && <div className={styles.prose}>{e.description}</div>}
        {e.url && (
          <a className={styles.secondaryCta} href={e.url} target="_blank" rel="noopener noreferrer">
            Event website <ExternalLink size={15} aria-hidden="true" />
          </a>
        )}
      </article>
    </div>
  );
}
