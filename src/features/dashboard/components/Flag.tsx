import styles from '../Dashboard.module.css';

// One URL per flag; `no-inline` keeps the SVGs out of the JS bundle so only the shown flag is fetched.
const FLAGS = import.meta.glob<string>('/node_modules/flag-icons/flags/4x3/*.svg', {
  eager: true,
  query: '?no-inline',
  import: 'default',
});

/**
 * A country's flag as a rounded tile; hovering or focusing it shows the
 * country name in a speech-bubble tooltip.
 */
export function Flag({ code, name }: { code: string; name: string }) {
  const url = FLAGS[`/node_modules/flag-icons/flags/4x3/${code.toLowerCase()}.svg`];
  if (!url) return null;
  return (
    // Focusable so keyboard users get the same tooltip as a mouse hover.
    <span className={styles.igFlag} role="img" aria-label={name} data-tip={name} tabIndex={0}>
      <img src={url} alt="" />
    </span>
  );
}
