import { Loader2, Plus } from 'lucide-react';
import { useEffect, useMemo, useState } from 'react';
import { Link, useSearchParams } from 'react-router-dom';
import { PageHeader } from '@/features/dashboard/components/PageHeader';
import { communityApi } from '@/features/community/api';
import { useCommunity } from '@/features/community/context';
import { JobCard } from '@/features/community/components/JobCard';
import { JobFilters } from '@/features/community/components/JobFilters';
import { Empty, Loading, LoadFailed } from '@/features/community/components/States';
import { filtersFrom, filtersToParams } from '@/features/community/format';
import type { JobCard as Job, JobFilters as Filters } from '@/features/community/types';
import { useDebounced, useLoad } from '@/features/community/useLoad';
import { PATHS } from '@/routes/paths';
import styles from '@/features/community/Community.module.css';

/** /work — every open opportunity, ranked by the server, with filters kept in the URL. */
export function WorkPage() {
  const { canPostJobs } = useCommunity();
  const [searchParams, setSearchParams] = useSearchParams();
  const [filters, setFilters] = useState<Filters>(() => filtersFrom(searchParams));
  const query = useDebounced(filters);
  const params = useMemo(() => Object.fromEntries(filtersToParams(query)), [query]);
  const options = useLoad(() => communityApi.options(), []);
  const first = useLoad(() => communityApi.jobs(params, 1), [JSON.stringify(params)]);
  const [more, setMore] = useState<{ page: number; items: Job[]; hasNext: boolean } | null>(null);
  const [loadingMore, setLoadingMore] = useState(false);
  const [moreError, setMoreError] = useState(false);

  // Keep the URL shareable, and start over when the filters change.
  useEffect(() => {
    setSearchParams(filtersToParams(query), { replace: true });
    setMore(null);
  }, [query, setSearchParams]);

  const jobs = [...(first.data?.results ?? []), ...(more?.items ?? [])];
  const hasNext = more ? more.hasNext : first.data?.has_next;

  async function loadMore() {
    const page = (more?.page ?? 1) + 1;
    setLoadingMore(true);
    setMoreError(false);
    try {
      const res = await communityApi.jobs(params, page);
      setMore({ page, items: [...(more?.items ?? []), ...res.results], hasNext: res.has_next });
    } catch {
      setMoreError(true);
    } finally {
      setLoadingMore(false);
    }
  }

  return (
    <div className={styles.pageStack}>
      <PageHeader
        title="Hire work"
        lead="Open castings, shoots and productions. Closing-soon jobs come first, then promoted ones, then the newest."
        actions={
          canPostJobs ? (
            <Link to={PATHS.postJob} className={styles.postButton}>
              <Plus size={16} aria-hidden="true" /> Post a job
            </Link>
          ) : undefined
        }
      />
      <section className={styles.work} aria-label="Opportunities">
        <JobFilters
          value={filters}
          onChange={setFilters}
          categories={options.data?.job_categories ?? []}
          jobTypes={options.data?.job_types ?? []}
        />
        {first.data && (
          <p className={styles.resultCount} aria-live="polite">
            {first.data.count} {first.data.count === 1 ? 'opportunity' : 'opportunities'}
          </p>
        )}
        {first.error ? (
          <LoadFailed message={first.error} onRetry={first.retry} />
        ) : !first.data ? (
          <Loading label="Loading opportunities…" />
        ) : jobs.length === 0 ? (
          <Empty title="No opportunities match">Try other filters or check back soon — new jobs appear as soon as they’re published.</Empty>
        ) : (
          <div className={styles.jobGrid}>
            {jobs.map((job) => (
              <JobCard key={job.id} job={job} />
            ))}
          </div>
        )}
        {hasNext && (
          <div className={styles.sectionFoot}>
            <button type="button" className={styles.secondaryCta} onClick={loadMore} disabled={loadingMore}>
              {loadingMore && <Loader2 size={16} className={styles.spin} aria-hidden="true" />}
              {moreError ? 'Couldn’t load more — try again' : 'Show more'}
            </button>
          </div>
        )}
      </section>
    </div>
  );
}
