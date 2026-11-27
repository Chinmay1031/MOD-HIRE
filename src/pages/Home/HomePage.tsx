import { ArrowRight, Plus } from 'lucide-react';
import { useMemo, useState } from 'react';
import { Link } from 'react-router-dom';
import { AgencyDashboard } from '@/features/agency/components/AgencyDashboard';
import { JobOffers } from '@/features/agency/components/JobOffers';
import { communityApi } from '@/features/community/api';
import { useCommunity } from '@/features/community/context';
import { EventsCalendar } from '@/features/community/components/EventsCalendar';
import { JobCard } from '@/features/community/components/JobCard';
import { JobFilters } from '@/features/community/components/JobFilters';
import { LiveNewsStrip } from '@/features/community/components/LiveNewsStrip';
import { NewsFeature, NewsItem } from '@/features/community/components/NewsCards';
import { SectionHead } from '@/features/community/components/SectionHead';
import { Empty, Loading, LoadFailed } from '@/features/community/components/States';
import { EMPTY_FILTERS, filtersToParams } from '@/features/community/format';
import { HireCards } from '@/features/hiring/components/HireCards';
import type { JobFilters as Filters } from '@/features/community/types';
import { useDebounced, useLoad } from '@/features/community/useLoad';
import { PATHS } from '@/routes/paths';
import styles from '@/features/community/Community.module.css';

const HOME_JOBS = 6;

/** /home — the shared homepage every signed-in user lands on, whatever their role. */
export function HomePage() {
  const { account, canPostJobs, workspace } = useCommunity();
  // The agency account and its signed-in team see their role's dashboard.
  const isAgency = workspace !== null;
  const isTalent = account.role === 'model' || account.role === 'photographer' || account.role === 'videomaker';
  const home = useLoad(() => communityApi.home(), []);
  const options = useLoad(() => communityApi.options(), []);

  const [filters, setFilters] = useState<Filters>(EMPTY_FILTERS);
  // Typing in location/budget waits a moment before asking the server.
  const query = useDebounced(filters);
  const filtered = Object.values(query).some(Boolean);
  const params = useMemo(() => Object.fromEntries(filtersToParams(query)), [query]);
  const jobs = useLoad(
    () => (filtered ? communityApi.jobs(params, 1, HOME_JOBS) : Promise.resolve(undefined)),
    [JSON.stringify(params)],
  );
  const jobList = filtered ? jobs.data?.results : home.data?.jobs.results;
  const jobCount = filtered ? jobs.data?.count : home.data?.jobs.count;
  const exploreParams = filtersToParams(filters).toString();

  const today = new Intl.DateTimeFormat('en-GB', { weekday: 'long', day: 'numeric', month: 'long' }).format(new Date());

  return (
    <div className={styles.home}>
      <header className={styles.greeting}>
        <p className={styles.eyebrow}>{today}</p>
        <div className={styles.greetingRow}>
          <h1 className={styles.greetingTitle}>
            {isAgency && account.agency_name
              ? account.agency_name
              : `Welcome back, ${account.display_name || account.first_name}.`}
          </h1>
          {isAgency && account.agency_logo && (
            <img className={styles.greetingLogo} src={account.agency_logo} alt={`${account.agency_name} logo`} />
          )}
        </div>
      </header>

      <LiveNewsStrip />

      {isTalent && <JobOffers />}

      {/* HIRE WORK (or an agency's dashboard) comes first in reading order. Wide screens: calendar in the left margin, news in the right. */}
      <div className={styles.homeColumns}>
        {isAgency ? (
          <AgencyDashboard />
        ) : account.role === 'client' ? (
          // Clients hire: two cards instead of the job list (which stays under "Hire work").
          <HireCards />
        ) : (
          <section id="hire-work" className={styles.work} aria-labelledby="hire-work-title">
            <SectionHead
              id="hire-work-title"
              eyebrow="Open opportunities"
              title="Hire work"
              tone="light"
              action={
                canPostJobs && (
                  <Link to={PATHS.postJob} className={styles.postButton} data-tone="light">
                    <Plus size={16} aria-hidden="true" /> Post a job
                  </Link>
                )
              }
              lead={
                jobCount !== undefined
                  ? `${jobCount} ${jobCount === 1 ? 'opportunity is' : 'opportunities are'} accepting applications${filtered ? ' for these filters' : ''}.`
                  : undefined
              }
            />
            <JobFilters
              value={filters}
              onChange={setFilters}
              categories={options.data?.job_categories ?? []}
              jobTypes={options.data?.job_types ?? []}
            />

            {(filtered ? jobs.error : home.error) ? (
              <LoadFailed message={(filtered ? jobs.error : home.error)!} onRetry={filtered ? jobs.retry : home.retry} />
            ) : !jobList ? (
              <Loading label="Loading opportunities…" />
            ) : jobList.length === 0 ? (
              <Empty title={filtered ? 'No opportunities match these filters' : 'No open opportunities right now'}>
                {filtered
                  ? 'Try fewer filters, or explore everything that’s open.'
                  : canPostJobs
                    ? 'New jobs appear here as soon as they’re published. You can post the first one.'
                    : 'New jobs appear here as soon as they’re published.'}
              </Empty>
            ) : (
              <div className={styles.jobGrid}>
                {jobList.map((job) => (
                  <JobCard key={job.id} job={job} />
                ))}
              </div>
            )}

            <div className={styles.sectionFoot}>
              <Link to={`${PATHS.work}${exploreParams ? `?${exploreParams}` : ''}`} className={styles.primaryCta}>
                View all hire work <ArrowRight size={16} aria-hidden="true" />
              </Link>
            </div>
          </section>
        )}
        <EventsCalendar />

        <section id="news" className={styles.newsPanel} aria-labelledby="news-title">
          <h2 id="news-title" className={styles.panelTitle}>
            News
          </h2>
          {home.error ? (
            <LoadFailed message={home.error} onRetry={home.retry} />
          ) : !home.data ? (
            <Loading label="Loading news…" />
          ) : home.data.news.length === 0 ? (
            <p className={styles.panelEmpty}>No news yet. Articles from the HIRE.MOD team will appear here once they’re published.</p>
          ) : (
            <div className={styles.newsLayout} data-single={home.data.news.length === 1 || undefined}>
              <NewsFeature article={home.data.news[0]} />
              {home.data.news.length > 1 && (
                <div className={styles.newsList}>
                  {home.data.news.slice(1).map((article) => (
                    <NewsItem key={article.id} article={article} />
                  ))}
                </div>
              )}
            </div>
          )}
          <Link to={PATHS.news} className={styles.calAll}>
            View all news <ArrowRight size={15} aria-hidden="true" />
          </Link>
        </section>
      </div>
    </div>
  );
}
