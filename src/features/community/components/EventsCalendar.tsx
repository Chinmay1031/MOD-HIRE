import { ArrowRight, ChevronLeft, ChevronRight, Globe, MapPin } from 'lucide-react';
import { useEffect, useMemo, useRef, useState, type KeyboardEvent } from 'react';
import { Link } from 'react-router-dom';
import { eventPath, PATHS } from '@/routes/paths';
import { communityApi } from '../api';
import { formatTime } from '../format';
import type { EventCard } from '../types';
import { useLoad } from '../useLoad';
import { Loading, LoadFailed } from './States';
import styles from '../Community.module.css';

const LOCALE = 'en-GB';
const REFRESH_MS = 3 * 60 * 1000;
const AGENDA_DAYS = 60;
const MAX_SPAN_DAYS = 14; // marks at most two weeks of a long event
const WEEKDAYS = ['M', 'T', 'W', 'T', 'F', 'S', 'S'];

// Everything below works in the visitor's local time zone; the API stores UTC.
const startOfDay = (d: Date) => new Date(d.getFullYear(), d.getMonth(), d.getDate());
const addDays = (d: Date, n: number) => new Date(d.getFullYear(), d.getMonth(), d.getDate() + n);
const keyOf = (d: Date) => `${d.getFullYear()}-${String(d.getMonth() + 1).padStart(2, '0')}-${String(d.getDate()).padStart(2, '0')}`;
const fromKey = (key: string) => {
  const [y, m, d] = key.split('-').map(Number);
  return new Date(y, m - 1, d);
};

function monthGrid(month: Date) {
  const first = new Date(month.getFullYear(), month.getMonth(), 1);
  const offset = (first.getDay() + 6) % 7; // weeks start on Monday
  const days = new Date(month.getFullYear(), month.getMonth() + 1, 0).getDate();
  const cells = Math.ceil((offset + days) / 7) * 7;
  return Array.from({ length: cells }, (_, i) => addDays(first, i - offset));
}

function dayLabel(key: string, todayKey: string) {
  if (key === todayKey) return 'Today';
  if (key === keyOf(addDays(fromKey(todayKey), 1))) return 'Tomorrow';
  return new Intl.DateTimeFormat(LOCALE, { weekday: 'long', day: 'numeric', month: 'long' }).format(fromKey(key));
}

/**
 * Homepage events calendar: a compact month with today marked and a dot on
 * days with events, and an agenda of upcoming events grouped by day. Picking a
 * day shows just that day. Past events never appear (the API only returns
 * upcoming or still-running ones).
 */
export function EventsCalendar() {
  const today = startOfDay(new Date());
  const todayKey = keyOf(today);
  const [month, setMonth] = useState(() => new Date(today.getFullYear(), today.getMonth(), 1));
  const [selected, setSelected] = useState<string | null>(null);
  const [focusKey, setFocusKey] = useState(todayKey);
  const [tick, setTick] = useState(0);
  const gridRef = useRef<HTMLTableElement>(null);

  const grid = useMemo(() => monthGrid(month), [month]);
  const rangeStart = grid[0] < today ? today : grid[0];
  const rangeEnd = addDays(new Date(month.getFullYear(), month.getMonth() + 1, 1), AGENDA_DAYS);
  const events = useLoad(() => communityApi.eventCalendar(rangeStart, rangeEnd), [keyOf(month), tick]);

  // Picks up newly added events while the page stays open (visible tabs only).
  useEffect(() => {
    const timer = window.setInterval(() => document.visibilityState === 'visible' && setTick((t) => t + 1), REFRESH_MS);
    return () => window.clearInterval(timer);
  }, []);

  // Day → events on it. A multi-day event marks each of its days; agenda
  // entries sit on their first upcoming day.
  const { marked, agenda } = useMemo(() => {
    const marked = new Map<string, number>();
    const agenda = new Map<string, EventCard[]>();
    for (const event of events.data?.results ?? []) {
      const start = startOfDay(new Date(event.starts_at));
      const end = startOfDay(new Date(event.ends_at ?? event.starts_at));
      for (let d = start < today ? today : start, n = 0; d <= end && n < MAX_SPAN_DAYS; d = addDays(d, 1), n++) {
        marked.set(keyOf(d), (marked.get(keyOf(d)) ?? 0) + 1);
      }
      const day = keyOf(start < today ? today : start);
      agenda.set(day, [...(agenda.get(day) ?? []), event]);
    }
    return { marked, agenda };
    // `today` only changes with the date, which todayKey tracks.
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [events.data, todayKey]);

  const firstShown = keyOf(new Date(month.getFullYear(), month.getMonth(), 1) < today ? today : new Date(month.getFullYear(), month.getMonth(), 1));
  const days = selected
    ? [[selected, (events.data?.results ?? []).filter((e) => isOn(e, selected))] as const]
    : [...agenda.entries()].filter(([key]) => key >= firstShown).sort(([a], [b]) => a.localeCompare(b));

  const changeMonth = (step: number) => {
    const next = new Date(month.getFullYear(), month.getMonth() + step, 1);
    setMonth(next);
    setSelected(null);
    setFocusKey(keyOf(next.getMonth() === today.getMonth() && next.getFullYear() === today.getFullYear() ? today : next));
  };

  // Arrow keys move between days (and across months), like a native date picker.
  function onKeyDown(e: KeyboardEvent<HTMLTableElement>) {
    const step = { ArrowLeft: -1, ArrowRight: 1, ArrowUp: -7, ArrowDown: 7 }[e.key];
    if (!step) return;
    e.preventDefault();
    const next = addDays(fromKey(focusKey), step);
    setFocusKey(keyOf(next));
    if (next.getMonth() !== month.getMonth()) setMonth(new Date(next.getFullYear(), next.getMonth(), 1));
    requestAnimationFrame(() => gridRef.current?.querySelector<HTMLButtonElement>(`[data-day="${keyOf(next)}"]`)?.focus());
  }

  const monthName = new Intl.DateTimeFormat(LOCALE, { month: 'long', year: 'numeric' }).format(month);

  return (
    <section id="events" className={styles.calendar} aria-labelledby="calendar-title">
      <div className={styles.calHead}>
        <h2 id="calendar-title" className={styles.calTitle}>
          Events
        </h2>
        <div className={styles.calMonth}>
          <button type="button" onClick={() => changeMonth(-1)} aria-label="Previous month" disabled={month <= new Date(today.getFullYear(), today.getMonth(), 1)}>
            <ChevronLeft size={16} aria-hidden="true" />
          </button>
          <p aria-live="polite">{monthName}</p>
          <button type="button" onClick={() => changeMonth(1)} aria-label="Next month">
            <ChevronRight size={16} aria-hidden="true" />
          </button>
        </div>
      </div>

      <table ref={gridRef} className={styles.calGrid} onKeyDown={onKeyDown}>
        <caption className={styles.srOnly}>{monthName}. Days with events are marked.</caption>
        <thead>
          <tr>
            {WEEKDAYS.map((d, i) => (
              <th key={i} scope="col" abbr={new Intl.DateTimeFormat(LOCALE, { weekday: 'long' }).format(addDays(grid[0], i))}>
                {d}
              </th>
            ))}
          </tr>
        </thead>
        <tbody>
          {Array.from({ length: grid.length / 7 }, (_, week) => (
            <tr key={week}>
              {grid.slice(week * 7, week * 7 + 7).map((day) => {
                const key = keyOf(day);
                const count = marked.get(key) ?? 0;
                const outside = day.getMonth() !== month.getMonth();
                const label = new Intl.DateTimeFormat(LOCALE, { weekday: 'long', day: 'numeric', month: 'long' }).format(day);
                return (
                  <td key={key}>
                    <button
                      type="button"
                      data-day={key}
                      className={styles.calDay}
                      data-outside={outside || undefined}
                      data-past={day < today || undefined}
                      data-events={count > 0 || undefined}
                      aria-current={key === todayKey ? 'date' : undefined}
                      aria-pressed={selected === key}
                      aria-label={`${label}${count ? `, ${count} ${count === 1 ? 'event' : 'events'}` : ''}`}
                      tabIndex={key === focusKey ? 0 : -1}
                      onFocus={() => setFocusKey(key)}
                      onClick={() => setSelected((s) => (s === key ? null : key))}
                    >
                      {day.getDate()}
                    </button>
                  </td>
                );
              })}
            </tr>
          ))}
        </tbody>
      </table>

      <div className={styles.agenda} aria-live="polite">
        {selected && (
          <button type="button" className={styles.agendaReset} onClick={() => setSelected(null)}>
            Show all upcoming
          </button>
        )}
        {events.error ? (
          <LoadFailed message={events.error} onRetry={events.retry} />
        ) : !events.data ? (
          <Loading label="Loading events…" />
        ) : selected ? (
          // A picked day: picture cards for its events, nothing when it has none.
          <DayPreview events={days[0]?.[1] ?? []} />
        ) : days.length === 0 ? null : (
          days.map(([key, list]) => (
            <section key={key} className={styles.agendaDay} aria-label={dayLabel(key, todayKey)}>
              <h3 className={styles.agendaDate} data-today={key === todayKey || undefined}>
                {dayLabel(key, todayKey)}
              </h3>
              <ul>
                {list.map((event) => (
                  <li key={event.id} className={styles.agendaItem}>
                    <time dateTime={event.starts_at} className={styles.agendaTime}>
                      {new Date(event.starts_at) < fromKey(key) ? 'Ongoing' : formatTime(event.starts_at)}
                    </time>
                    <div>
                      <Link to={eventPath(event.id)} className={styles.agendaTitle}>
                        {event.title}
                      </Link>
                      <p className={styles.agendaMeta}>
                        {event.is_online ? (
                          <Globe size={12} aria-hidden="true" />
                        ) : (
                          event.city && <MapPin size={12} aria-hidden="true" />
                        )}
                        {[event.is_online ? 'Online' : event.city, event.category_label].filter(Boolean).join(' · ')}
                      </p>
                    </div>
                  </li>
                ))}
              </ul>
            </section>
          ))
        )}
      </div>

      <Link to={PATHS.events} className={styles.calAll}>
        View all events <ArrowRight size={15} aria-hidden="true" />
      </Link>
    </section>
  );
}

const PREVIEW_LIMIT = 2;

/**
 * Events of the selected day as picture cards: one event fills a large card
 * with its title over the image; two (or more) show the first two side by
 * side, with a note for the rest.
 */
function DayPreview({ events }: { events: readonly EventCard[] }) {
  if (events.length === 0) return null;
  const shown = events.slice(0, PREVIEW_LIMIT);
  const more = events.length - shown.length;
  const single = shown.length === 1;

  return (
    <div className={styles.dayPreview}>
      <ul className={styles.previewCards} data-count={shown.length}>
        {shown.map((event) => {
          const where = event.is_online ? 'Online' : event.city;
          return (
            <li key={event.id}>
              <Link to={eventPath(event.id)} className={styles.previewCard} data-size={single ? 'large' : 'small'}>
                <span className={styles.previewImage}>
                  {event.image_url ? <img src={event.image_url} alt="" loading="lazy" decoding="async" /> : null}
                </span>
                <span className={styles.previewText}>
                  <span className={styles.previewTitle}>{event.title}</span>
                  {single && (
                    <span className={styles.previewMeta}>
                      {[formatTime(event.starts_at), where].filter(Boolean).join(' · ')}
                    </span>
                  )}
                </span>
              </Link>
            </li>
          );
        })}
      </ul>
      {more > 0 && (
        <Link to={PATHS.events} className={styles.previewMore}>
          +{more} more {more === 1 ? 'event' : 'events'} this day
        </Link>
      )}
    </div>
  );
}

/** Whether an event takes place (at least partly) on a local day. */
function isOn(event: EventCard, key: string) {
  const day = fromKey(key);
  const start = new Date(event.starts_at);
  const end = new Date(event.ends_at ?? event.starts_at);
  return start < addDays(day, 1) && end >= day;
}
