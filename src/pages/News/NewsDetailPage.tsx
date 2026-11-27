import { ArrowLeft, ExternalLink } from 'lucide-react';
import { useEffect } from 'react';
import { Link, useParams } from 'react-router-dom';
import { communityApi } from '@/features/community/api';
import { Cover } from '@/features/community/components/Cover';
import { Empty, Loading, LoadFailed } from '@/features/community/components/States';
import { formatDate } from '@/features/community/format';
import { useLoad } from '@/features/community/useLoad';
import { PATHS } from '@/routes/paths';
import styles from '@/features/community/Community.module.css';

/** /news/:id — one published article. */
export function NewsDetailPage() {
  const { id = '' } = useParams<{ id: string }>();
  const article = useLoad(() => communityApi.article(id), [id]);

  useEffect(() => {
    if (article.data) document.title = `${article.data.title} · HIRE.MOD`;
  }, [article.data]);

  const back = (
    <Link to={PATHS.news} className={styles.backLink}>
      <ArrowLeft size={16} aria-hidden="true" /> All news
    </Link>
  );
  if (article.status === 404) {
    return (
      <div className={styles.pageStack}>
        {back}
        <div className={styles.article}>
          <Empty title="This article isn’t available" />
        </div>
      </div>
    );
  }
  if (article.error) return <LoadFailed message={article.error} onRetry={article.retry} />;
  if (!article.data) return <Loading label="Loading article…" />;
  const a = article.data;

  return (
    <div className={styles.pageStack}>
      {back}
      <article className={styles.article} aria-labelledby="article-title">
        <p className={styles.kicker}>
          {a.category_label} · <time dateTime={a.published_at}>{formatDate(a.published_at, true)}</time>
        </p>
        <h1 id="article-title" className={styles.articleTitle}>
          {a.title}
        </h1>
        <p className={styles.articleLead}>{a.summary}</p>
        {a.cover_url && <Cover src={a.cover_url} ratio="16 / 9" eager />}
        {a.body && <div className={styles.prose}>{a.body}</div>}
        {a.source_url && (
          <a className={styles.secondaryCta} href={a.source_url} target="_blank" rel="noopener noreferrer">
            Read the original article <ExternalLink size={15} aria-hidden="true" />
          </a>
        )}
      </article>
    </div>
  );
}
