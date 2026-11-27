import { ArrowRight } from 'lucide-react';
import { Fragment, type CSSProperties } from 'react';
import { Link } from 'react-router-dom';
import { PATHS, registerAs } from '@/routes/paths';
import { CAREERS, type Career } from '@/types/user';
import { SiteFooter } from '@/features/legal/components/SiteFooter';
import styles from './RegisterPage.module.css';

const HEADING = 'START YOUR CAREER!';

/** One image per card: `src/assets/careers/<career>.jpg|jpeg|png|webp|avif`. Missing ones show a placeholder. */
const careerImages = import.meta.glob<string>('/src/assets/careers/*.{jpg,jpeg,png,webp,avif}', {
  eager: true,
  import: 'default',
});
const CAREER_IMAGES: Partial<Record<Career, string>> = Object.fromEntries(
  Object.entries(careerImages).map(([path, src]) => [path.split('/').pop()!.replace(/\.\w+$/, ''), src]),
);

const CAREER_LABELS: Record<Career, string> = {
  model: 'MODEL',
  photographer: 'PHOTOGRAPHER',
  agency: 'AGENCY',
  videomaker: 'VIDEOMAKER',
};

/**
 * /register — step 1: choose a career. Each card opens that career's flow.
 * Clients have their own, separate entry below the cards.
 */
export function RegisterPage() {
  return (
    <main className={styles.page}>
      <h1 className={styles.heading} aria-label={HEADING}>
        {HEADING.split(' ').map((word, i) => (
          // Real spaces between the words, so copied text reads correctly.
          <Fragment key={i}>
            {i > 0 && ' '}
            <span className={styles.wordMask} aria-hidden="true">
              <span className={styles.word} style={{ '--i': i } as CSSProperties}>
                {word}
              </span>
            </span>
          </Fragment>
        ))}
      </h1>

      <nav className={styles.careers} aria-label="Choose your career">
        {CAREERS.map((career, i) => {
          const image = CAREER_IMAGES[career];
          return (
            <Link
              key={career}
              to={registerAs(career)}
              className={styles.career}
              style={{ '--i': i } as CSSProperties}
              data-tone={i}
              data-career={career}
            >
              <span className={styles.media} aria-hidden="true">
                {image ? (
                  <img src={image} alt="" loading={i < 2 ? 'eager' : 'lazy'} decoding="async" />
                ) : (
                  <span className={styles.placeholderTag}>Placeholder image</span>
                )}
              </span>
              <span className={styles.shade} aria-hidden="true" />
              <span className={styles.careerLabel}>
                {CAREER_LABELS[career]}
                <ArrowRight className={styles.arrow} size={18} aria-hidden="true" />
              </span>
            </Link>
          );
        })}
      </nav>

      <section className={styles.client} aria-labelledby="client-title">
        <h2 id="client-title" className={styles.clientTitle}>
          LOOKING TO HIRE TALENT?
        </h2>
        <Link to={registerAs('client')} className={styles.clientCta}>
          REGISTER AS CLIENT
        </Link>
      </section>

      <p className={styles.footer}>
        ALREADY HAVE AN ACCOUNT?{' '}
        <Link to={PATHS.login} className={styles.link}>
          LOG IN
        </Link>
      </p>
      <SiteFooter />
    </main>
  );
}
