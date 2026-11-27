import type { CSSProperties } from 'react';
import { PLACEHOLDER_COUNT, type Photo } from './photos';
import styles from './StartPage.module.css';

interface CarouselProps {
  /** This row's photos; when empty, tinted placeholder frames are shown. */
  photos: Photo[];
  /** `left` scrolls right-to-left, `right` scrolls left-to-right. */
  direction: 'left' | 'right';
  /** Shifts the placeholder tones so stacked rows don't line up. */
  toneOffset?: number;
}

/**
 * Enough frames per loop that one copy is wider than the screen. 11 lets the
 * first row show its 11 photos once each; on screens wider than ~3300px the
 * loop's end can come into view.
 */
const MIN_FRAMES_PER_LOOP = 11;
/** Scroll speed: seconds for one frame to travel its own width. */
const SECONDS_PER_FRAME = 4;

/**
 * Endless photo strip. The track holds the sequence twice and slides by
 * exactly one copy (-50%), so the loop point is invisible.
 */
export function Carousel({ photos, direction, toneOffset = 0 }: CarouselProps) {
  const sources: (Photo | null)[] =
    photos.length > 0 ? photos : Array.from({ length: PLACEHOLDER_COUNT }, () => null);

  const repeats = Math.ceil(MIN_FRAMES_PER_LOOP / sources.length);
  const loop = Array.from({ length: repeats }, () => sources).flat();
  const frames = [...loop, ...loop];

  const style = { '--duration': `${loop.length * SECONDS_PER_FRAME}s` } as CSSProperties;

  return (
    <div className={styles.row}>
      <div
        className={`${styles.track} ${direction === 'right' ? styles.toRight : ''}`}
        style={style}
      >
        {frames.map((photo, i) => (
          <div
            key={i}
            className={styles.frame}
            data-tone={((i % sources.length) + toneOffset) % 4}
            aria-hidden={i >= loop.length || undefined}
          >
            {photo && (
              <>
                <img src={photo.src} alt={photo.model ?? ''} className={styles.photo} draggable={false} />
                {(photo.model || photo.agency) && (
                  <dl className={styles.overlay}>
                    {photo.model && (
                      <div>
                        <dt>Model</dt>
                        <dd>{photo.model}</dd>
                      </div>
                    )}
                    {photo.agency && (
                      <div>
                        <dt>Agency</dt>
                        <dd>{photo.agency}</dd>
                      </div>
                    )}
                  </dl>
                )}
              </>
            )}
          </div>
        ))}
      </div>
    </div>
  );
}
