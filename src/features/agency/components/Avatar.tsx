import styles from '../Agency.module.css';

const initials = (name: string) =>
  name
    .split(/\s+/)
    .filter(Boolean)
    .slice(0, 2)
    .map((part) => part[0]!.toUpperCase())
    .join('');

/** Profile photo when there is a published one, initials otherwise. */
export function Avatar({ name, photo, size = 'sm' }: { name: string; photo?: string | null; size?: 'sm' | 'md' }) {
  return (
    <span className={styles.avatar} data-size={size} title={name}>
      {photo ? <img src={photo} alt="" loading="lazy" /> : <span aria-hidden="true">{initials(name) || '?'}</span>}
    </span>
  );
}
