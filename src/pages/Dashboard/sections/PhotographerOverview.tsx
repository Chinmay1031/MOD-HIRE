import { Eye } from 'lucide-react';
import { Link } from 'react-router-dom';
import { ImageSlot } from '@/features/dashboard/components/ImageSlot';
import { PageHeader } from '@/features/dashboard/components/PageHeader';
import { PortfolioManager } from '@/features/dashboard/components/PortfolioManager';
import { FieldGroup, SectionForm } from '@/features/dashboard/components/SectionForm';
import {
  photographerContactFields,
  photographerWorkSections,
  privateIdentityFields,
  publicIdentityFields,
  videographerWorkSections,
} from '@/features/dashboard/fields';
import { useDashboard } from '@/features/dashboard/useDashboard';
import { dashboardPath } from '@/routes/paths';
import styles from '@/features/dashboard/Dashboard.module.css';

/**
 * A photographer's or videographer's whole profile on one page. Everything
 * autosaves to the draft; Profile preview shows how it will look, the bar
 * below publishes it. Videographers' portfolio and exclusive content are videos.
 */
export function PhotographerOverview() {
  const { state } = useDashboard();
  if (!state) return null;
  const { account, publication } = state;
  const isVideo = state.role === 'videomaker';
  const items = isVideo ? 'videos' : 'photos';

  let status = 'Not published yet';
  if (publication.is_published) status = publication.has_unpublished_changes ? 'Published · changes not live yet' : 'Published';
  else if (publication.has_published_version) status = 'Hidden from clients';

  return (
    <div className={styles.stack}>
      <PageHeader
        title="Overview"
        lead="Everything on your profile, in one place. Changes save to your draft automatically; clients only see them after you publish."
        actions={
          <Link to={dashboardPath('preview')} className={styles.ghostButton}>
            <Eye size={16} aria-hidden="true" /> Preview profile
          </Link>
        }
      />

      <div className={styles.split}>
        <div className={styles.column}>
          <section className={styles.panel} aria-labelledby="identity-title">
            <div className={styles.panelHead}>
              <h2 id="identity-title" className={styles.panelTitle}>
                Profile photo & name <span className={styles.publicTag}>Public</span>
              </h2>
            </div>
            <div className={styles.slots}>
              <ImageSlot kind="profile" label="Profile photo" help="A photo of you or your studio logo." ratio={1} />
            </div>
            <FieldGroup fields={publicIdentityFields} />
          </section>

          <section className={styles.panel} aria-labelledby="work-title">
            <div className={styles.panelHead}>
              <h2 id="work-title" className={styles.panelTitle}>
                {isVideo ? 'Your video work' : 'Your photography'} <span className={styles.publicTag}>Public</span>
              </h2>
            </div>
            <SectionForm sections={isVideo ? videographerWorkSections : photographerWorkSections} />
          </section>

          <section className={styles.panel} aria-labelledby="portfolio-title">
            <div className={styles.panelHead}>
              <h2 id="portfolio-title" className={styles.panelTitle}>
                Portfolio <span className={styles.publicTag}>Public</span>
              </h2>
              <p className={styles.panelLead}>
                Your best work, in the order clients should see it. Private {items} are never shown.
              </p>
            </div>
            {isVideo ? (
              <PortfolioManager
                video
                noun="portfolio videos"
                emptyTitle="No portfolio videos yet"
                emptyText="Add your showreel and best projects. Drop videos above or choose them from your device."
              />
            ) : (
              <PortfolioManager />
            )}
          </section>

          <section className={styles.panel} aria-labelledby="exclusive-title">
            <div className={styles.panelHead}>
              <h2 id="exclusive-title" className={styles.panelTitle}>
                Exclusive content <span className={styles.publicTag}>Premium</span>
              </h2>
              <p className={styles.panelLead}>
                Shown blurred in the Exclusive tab next to your portfolio; only premium members will see them
                {isVideo ? ' and play them' : ' sharp'}. Premium membership isn’t available yet, so for now everyone
                sees them blurred.
              </p>
            </div>
            <PortfolioManager
              kind="exclusive"
              video={isVideo}
              noun={`exclusive ${items}`}
              emptyTitle="No exclusive content yet"
              emptyText="Add work you want to keep for premium members. Drop it above or choose it from your device."
            />
          </section>
        </div>

        <aside className={styles.column} aria-label="Contact, status and private details">
          <section className={styles.panel} aria-labelledby="status-title">
            <div className={styles.panelHead}>
              <h2 id="status-title" className={styles.panelTitle}>
                Profile status
              </h2>
            </div>
            <p>
              <span className={styles.pubState} data-state={publication.is_published ? 'ok' : 'pending'}>
                {status}
              </span>
            </p>
            {Object.keys(publication.problems).length > 0 && (
              <ul className={styles.problemList}>
                {Object.entries(publication.problems).map(([key, text]) => (
                  <li key={key}>{text}</li>
                ))}
              </ul>
            )}
          </section>

          <section className={styles.panel} aria-labelledby="contact-title">
            <div className={styles.panelHead}>
              <h2 id="contact-title" className={styles.panelTitle}>
                Location & contact <span className={styles.publicTag}>Public</span>
              </h2>
            </div>
            <FieldGroup fields={photographerContactFields} />
          </section>

          <section className={styles.panel} aria-labelledby="private-title">
            <div className={styles.panelHead}>
              <h2 id="private-title" className={styles.panelTitle}>
                Personal information <span className={styles.privateTag}>Private</span>
              </h2>
              <p className={styles.panelLead}>Never shown on your profile. Used for your account and bookings.</p>
            </div>
            <FieldGroup fields={privateIdentityFields} />
            <dl className={styles.readOnly}>
              <div>
                <dt>Date of birth</dt>
                <dd>{account.date_of_birth ? new Date(account.date_of_birth).toLocaleDateString() : '—'}</dd>
              </div>
              <div>
                <dt>Mobile number</dt>
                <dd>
                  {account.phone || '—'} {account.phone_verified && <span className={styles.small}>· verified</span>}
                </dd>
              </div>
              <div>
                <dt>Email</dt>
                <dd>{account.email}</dd>
              </div>
            </dl>
          </section>
        </aside>
      </div>
    </div>
  );
}
