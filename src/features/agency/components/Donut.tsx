import styles from '../Agency.module.css';

export interface DonutSlice {
  key: string;
  label: string;
  value: number;
}

const SIZE = 96;
const STROKE = 14;
const R = (SIZE - STROKE) / 2;
const CIRCUMFERENCE = 2 * Math.PI * R;
// A 2px surface gap between slices, as an arc length.
const GAP = 2;

/**
 * Small donut for a part-to-whole split. Slices take the series colours in
 * fixed order (--series-1, --series-2), so a slice keeps its colour when the
 * other one is empty. The labels beside it carry the numbers.
 */
export function Donut({ slices, label }: { slices: DonutSlice[]; label: string }) {
  const total = slices.reduce((sum, s) => sum + s.value, 0);
  const visible = slices.filter((s) => s.value > 0).length;
  let offset = 0;

  return (
    <svg
      className={styles.donut}
      viewBox={`0 0 ${SIZE} ${SIZE}`}
      role="img"
      aria-label={`${label}: ${slices.map((s) => `${s.label} ${s.value}`).join(', ')}`}
    >
      <circle className={styles.donutTrack} cx={SIZE / 2} cy={SIZE / 2} r={R} strokeWidth={STROKE} />
      {total > 0 &&
        slices.map((s, i) => {
          if (s.value === 0) return null;
          const length = (s.value / total) * CIRCUMFERENCE;
          const dash = Math.max(length - (visible > 1 ? GAP : 0), 0);
          const circle = (
            <circle
              key={s.key}
              className={styles.donutSlice}
              data-series={i + 1}
              cx={SIZE / 2}
              cy={SIZE / 2}
              r={R}
              strokeWidth={STROKE}
              strokeDasharray={`${dash} ${CIRCUMFERENCE - dash}`}
              strokeDashoffset={-offset}
              transform={`rotate(-90 ${SIZE / 2} ${SIZE / 2})`}
            >
              <title>{`${s.label}: ${s.value} (${Math.round((s.value / total) * 100)}%)`}</title>
            </circle>
          );
          offset += length;
          return circle;
        })}
      <text className={styles.donutTotal} x="50%" y="50%" dominantBaseline="central" textAnchor="middle">
        {total}
      </text>
    </svg>
  );
}
