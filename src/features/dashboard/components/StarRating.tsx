import { Star } from 'lucide-react';
import styles from '../Dashboard.module.css';

const STARS = [1, 2, 3, 4, 5];

/**
 * Five stars, empty until clients and other users leave feedback; then
 * filled in proportion to the average (partly filled for e.g. 4.5).
 */
export function StarRating({ value, count }: { value: number | null; count: number }) {
  const rated = value !== null && count > 0;
  const percent = rated ? Math.min(100, Math.max(0, (value / 5) * 100)) : 0;
  const label = rated
    ? `Rated ${value.toFixed(1)} out of 5 from ${count} ${count === 1 ? 'review' : 'reviews'}`
    : 'No ratings yet';

  return (
    <span className={styles.starRating} role="img" aria-label={label}>
      <span className={styles.stars} aria-hidden="true">
        <span className={styles.starsEmpty}>
          {STARS.map((n) => (
            <Star key={n} size={18} />
          ))}
        </span>
        <span className={styles.starsFilled} style={{ width: `${percent}%` }}>
          {STARS.map((n) => (
            <Star key={n} size={18} />
          ))}
        </span>
      </span>
      <span className={styles.starsText} aria-hidden="true">
        {rated ? (
          <>
            <strong>{value.toFixed(1)}</strong> ({count})
          </>
        ) : (
          'No ratings yet'
        )}
      </span>
    </span>
  );
}
