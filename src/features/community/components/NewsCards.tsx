import { ArrowRight } from 'lucide-react';
import { Link } from 'react-router-dom';
import { newsPath } from '@/routes/paths';
import { formatDate } from '../format';
import type { NewsCard } from '../types';
import { Cover } from './Cover';
import styles from '../Community.module.css';

function Byline({ article }: { article: NewsCard }) {
  return (
    <p className={styles.kicker}>
      {article.category_label} · <time dateTime={article.published_at}>{formatDate(article.published_at, true)}</time>
    </p>
  );
}

/** The lead story: large image, large headline. */
export function NewsFeature({ article }: { article: NewsCard }) {
  return (
    <article className={styles.newsFeature}>
      <Cover src={article.cover_url} ratio="16 / 10" eager />
      <div className={styles.newsFeatureText}>
        <Byline article={article} />
        <h3 className={styles.newsFeatureTitle}>
          <Link to={newsPath(article.id)} className={styles.cardLink}>
            {article.title}
          </Link>
        </h3>
        <p className={styles.newsSummary}>{article.summary}</p>
        <span className={styles.readMore} aria-hidden="true">
          Read article <ArrowRight size={15} />
        </span>
      </div>
    </article>
  );
}

/** A supporting story: thumbnail beside the headline. */
export function NewsItem({ article }: { article: NewsCard }) {
  return (
    <article className={styles.newsItem}>
      <Cover src={article.cover_url} ratio="1 / 1" />
      <div>
        <Byline article={article} />
        <h3 className={styles.newsItemTitle}>
          <Link to={newsPath(article.id)} className={styles.cardLink}>
            {article.title}
          </Link>
        </h3>
        <p className={styles.newsItemSummary}>{article.summary}</p>
      </div>
    </article>
  );
}
