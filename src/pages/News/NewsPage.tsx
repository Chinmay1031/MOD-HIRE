import { Loader2 } from 'lucide-react';
import { useState } from 'react';
import { PageHeader } from '@/features/dashboard/components/PageHeader';
import { communityApi } from '@/features/community/api';
import { NewsFeature, NewsItem } from '@/features/community/components/NewsCards';
import { Empty, Loading, LoadFailed } from '@/features/community/components/States';
import type { NewsCard } from '@/features/community/types';
import { useLoad } from '@/features/community/useLoad';
import styles from '@/features/community/Community.module.css';

/** /news — every published article, newest first. */
export function NewsPage() {
  const first = useLoad(() => communityApi.news(1), []);
  const [more, setMore] = useState<{ page: number; items: NewsCard[]; hasNext: boolean } | null>(null);
  const [loadingMore, setLoadingMore] = useState(false);
  const articles = [...(first.data?.results ?? []), ...(more?.items ?? [])];
  const hasNext = more ? more.hasNext : first.data?.has_next;

  async function loadMore() {
    const page = (more?.page ?? 1) + 1;
    setLoadingMore(true);
    try {
      const res = await communityApi.news(page);
      setMore({ page, items: [...(more?.items ?? []), ...res.results], hasNext: res.has_next });
    } finally {
      setLoadingMore(false);
    }
  }

  return (
    <div className={styles.pageStack}>
      <PageHeader title="News" lead="Fashion and creative-industry updates from the HIRE.MOD team." />
      {first.error ? (
        <LoadFailed message={first.error} onRetry={first.retry} />
      ) : !first.data ? (
        <Loading label="Loading news…" />
      ) : articles.length === 0 ? (
        <Empty title="No news yet">Articles will appear here once they’re published.</Empty>
      ) : (
        <>
          <NewsFeature article={articles[0]} />
          {articles.length > 1 && (
            <div className={styles.newsGrid}>
              {articles.slice(1).map((article) => (
                <NewsItem key={article.id} article={article} />
              ))}
            </div>
          )}
        </>
      )}
      {hasNext && (
        <div className={styles.sectionFoot}>
          <button type="button" className={styles.secondaryCta} data-tone="dark" onClick={loadMore} disabled={loadingMore}>
            {loadingMore && <Loader2 size={16} className={styles.spin} aria-hidden="true" />} Show more
          </button>
        </div>
      )}
    </div>
  );
}
