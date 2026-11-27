import { ArrowRight, Clock, Globe, MapPin } from 'lucide-react';
import { Link } from 'react-router-dom';
import { eventPath } from '@/routes/paths';
import { formatTime, place } from '../format';
import type { EventCard as Event } from '../types';
import { Cover } from './Cover';
import styles from '../Community.module.css';

const day = (iso: string) => new Intl.DateTimeFormat('en-GB', { day: 'numeric' }).format(new Date(iso));
const month = (iso: string) => new Intl.DateTimeFormat('en-GB', { month: 'short' }).format(new Date(iso));
const longDate = (iso: string) =>
  new Intl.DateTimeFormat('en-GB', { weekday: 'long', day: 'numeric', month: 'long' }).format(new Date(iso));

export function EventCard({ event }: { event: Event }) {
  const where = event.is_online ? 'Online' : [event.venue, place(event)].filter(Boolean).join(' · ');
  return (
    <article className={styles.event}>
      <div className={styles.eventImage}>
        <Cover src={event.image_url} ratio="4 / 3" />
        <time className={styles.eventDate} dateTime={event.starts_at}>
          <strong>{day(event.starts_at)}</strong>
          <span>{month(event.starts_at)}</span>
        </time>
      </div>
      <div className={styles.eventBody}>
        <p className={styles.kicker}>{event.category_label}</p>
        <h3 className={styles.eventTitle}>
          <Link to={eventPath(event.id)} className={styles.cardLink}>
            {event.title}
          </Link>
        </h3>
        <ul className={styles.eventMeta}>
          <li>
            <Clock size={14} aria-hidden="true" /> {longDate(event.starts_at)}, {formatTime(event.starts_at)}
          </li>
          {where && (
            <li>
              {event.is_online ? <Globe size={14} aria-hidden="true" /> : <MapPin size={14} aria-hidden="true" />} {where}
            </li>
          )}
        </ul>
        <p className={styles.eventSummary}>{event.summary}</p>
        <span className={styles.jobMore} aria-hidden="true">
          View event <ArrowRight size={15} />
        </span>
      </div>
    </article>
  );
}
