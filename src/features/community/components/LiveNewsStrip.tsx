import { Pause, Play } from 'lucide-react';
import { useCallback, useEffect, useLayoutEffect, useRef, useState } from 'react';
import { communityApi } from '../api';
import type { LiveHeadline, LiveNews } from '../types';
import styles from '../Community.module.css';

const REFRESH_MS = 3 * 60 * 1000;
const SPEED_PX_PER_SECOND = 45;

interface Shown {
  articles: (LiveHeadline & { ago: string })[];
  key: string;
}

const reducedMotion = () => window.matchMedia?.('(prefers-reduced-motion: reduce)').matches ?? false;

function ago(iso: string | null, now: number) {
  if (!iso) return '';
  const minutes = Math.max(0, Math.round((now - new Date(iso).getTime()) / 60_000));
  if (minutes < 1) return 'just now';
  if (minutes < 60) return `${minutes} min ago`;
  const hours = Math.round(minutes / 60);
  if (hours < 24) return `${hours} h ago`;
  return new Intl.DateTimeFormat('en-GB', { day: 'numeric', month: 'short' }).format(new Date(iso));
}

// Labels are frozen when headlines are swapped in, so text never changes width mid-scroll.
const toShown = (data: LiveNews): Shown => {
  const now = Date.now();
  return {
    articles: data.articles.map((a) => ({ ...a, ago: ago(a.published_at, now) })),
    key: data.articles.map((a) => a.id).join(','),
  };
};

/**
 * LIVE FASHION NEWS: headlines our backend aggregates from publishers. Reads
 * only our API; re-checks every 3 minutes while the tab is visible. New
 * headlines are swapped in at the end of a scroll loop, so the animation never
 * jumps and nobody loses the headline they're reading.
 */
export function LiveNewsStrip() {
  const [shown, setShown] = useState<Shown | null>(null);
  const [meta, setMeta] = useState<Pick<LiveNews, 'refreshed_at' | 'stale'> | null>(null);
  const [paused, setPaused] = useState(false);
  const pending = useRef<Shown | null>(null);
  const lastFetch = useRef(0);
  const trackRef = useRef<HTMLDivElement>(null);
  const listRef = useRef<HTMLUListElement>(null);

  const apply = useCallback((next: Shown) => {
    pending.current = null;
    setShown(next);
  }, []);

  const load = useCallback(async () => {
    lastFetch.current = Date.now();
    try {
      const data = await communityApi.liveNews();
      setMeta({ refreshed_at: data.refreshed_at, stale: data.stale });
      const next = toShown(data);
      setShown((current) => {
        if (!current || reducedMotion()) return next; // nothing scrolling: swap now
        if (current.key !== next.key) pending.current = next; // wait for the loop to end
        return current;
      });
    } catch {
      // Keep whatever is on screen; the next check tries again.
    }
  }, []);

  // First load, then every 3 minutes — but only while the tab is visible.
  useEffect(() => {
    void load();
    const timer = window.setInterval(() => {
      if (document.visibilityState === 'visible') void load();
    }, REFRESH_MS);
    const onVisible = () => {
      if (document.visibilityState === 'visible' && Date.now() - lastFetch.current >= REFRESH_MS) void load();
    };
    document.addEventListener('visibilitychange', onVisible);
    return () => {
      window.clearInterval(timer);
      document.removeEventListener('visibilitychange', onVisible);
    };
  }, [load]);

  // Constant reading speed whatever the number of headlines.
  useLayoutEffect(() => {
    const track = trackRef.current;
    const list = listRef.current;
    if (track && list) track.style.setProperty('--strip-duration', `${Math.max(20, list.scrollWidth / SPEED_PX_PER_SECOND)}s`);
  }, [shown]);

  if (!shown || shown.articles.length === 0) return null;

  const updated = meta?.refreshed_at
    ? new Intl.DateTimeFormat('en-GB', { hour: '2-digit', minute: '2-digit' }).format(new Date(meta.refreshed_at))
    : null;

  const items = (copy: boolean) =>
    shown.articles.map((a) => (
      <li key={`${copy ? 'b' : 'a'}-${a.id}`}>
        <a href={a.url} target="_blank" rel="noopener noreferrer" tabIndex={copy ? -1 : undefined}>
          <span className={styles.stripSource}>{a.source}</span>
          <span className={styles.stripTitle}>{a.title}</span>
          {a.ago && <span className={styles.stripTime}>{a.ago}</span>}
        </a>
      </li>
    ));

  return (
    <section className={styles.strip} aria-labelledby="live-news-title" data-paused={paused || undefined}>
      <div className={styles.stripLabel}>
        <h2 id="live-news-title">
          <span className={styles.stripDot} aria-hidden="true" /> Live fashion news
        </h2>
        {/* The sync time, deliberately separate from each headline's publication time. */}
        <p className={styles.stripUpdated}>
          {meta?.stale ? 'Saved headlines' : 'Updated'}
          {updated && ` ${updated}`}
        </p>
        <button
          type="button"
          className={styles.stripPause}
          onClick={() => setPaused((p) => !p)}
          aria-pressed={paused}
          aria-label={paused ? 'Resume scrolling headlines' : 'Pause scrolling headlines'}
        >
          {paused ? <Play size={14} aria-hidden="true" /> : <Pause size={14} aria-hidden="true" />}
        </button>
      </div>
      <div className={styles.stripViewport}>
        <div
          ref={trackRef}
          className={styles.stripTrack}
          // One full loop finished: the safe moment to swap in new headlines.
          onAnimationIteration={() => pending.current && apply(pending.current)}
        >
          <ul ref={listRef} aria-label="Latest headlines">
            {items(false)}
          </ul>
          {/* Second copy makes the loop seamless; hidden from assistive tech. */}
          <ul aria-hidden="true" className={styles.stripCopy}>
            {items(true)}
          </ul>
        </div>
      </div>
    </section>
  );
}
