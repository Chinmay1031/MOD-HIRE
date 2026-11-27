import { ImageOff } from 'lucide-react';
import styles from '../Community.module.css';

/** An editorial image, or a quiet branded block when none was uploaded. */
export function Cover({ src, ratio = '16 / 10', eager = false }: { src: string | null; ratio?: string; eager?: boolean }) {
  return (
    <div className={styles.cover} style={{ aspectRatio: ratio }}>
      {src ? (
        <img src={src} alt="" loading={eager ? 'eager' : 'lazy'} decoding="async" />
      ) : (
        <span className={styles.coverEmpty} aria-hidden="true">
          <ImageOff size={20} />
        </span>
      )}
    </div>
  );
}
