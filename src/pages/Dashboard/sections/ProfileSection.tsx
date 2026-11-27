import { Link } from 'react-router-dom';
import { FieldGroup, SectionForm } from '@/features/dashboard/components/SectionForm';
import { ImageSlot } from '@/features/dashboard/components/ImageSlot';
import { PageHeader } from '@/features/dashboard/components/PageHeader';
import { contactSections, privateIdentityFields, publicIdentityFields } from '@/features/dashboard/fields';
import { useDashboard } from '@/features/dashboard/useDashboard';
import { dashboardPath } from '@/routes/paths';
import styles from '@/features/dashboard/Dashboard.module.css';

export function ProfileSection() {
  const { state } = useDashboard();
  if (!state) return null;
  const { account } = state;

  return (
    <div className={styles.stack}>
      <PageHeader
        title="My profile"
        lead="How clients recognise you: photos, name, location and biography. Changes save to your draft automatically."
      />

      <div className={styles.split}>
        <div className={styles.column}>
          <section className={styles.panel} aria-labelledby="photos-title">
            <div className={styles.panelHead}>
              <h2 id="photos-title" className={styles.panelTitle}>
                Profile photo & cover <span className={styles.publicTag}>Public</span>
              </h2>
            </div>
            <div className={styles.slots}>
              <ImageSlot kind="profile" label="Profile photo" help="Shown square on your profile card." ratio={1} />
              <ImageSlot kind="cover" label="Cover image" help="A wide image across the top of your profile." ratio={16 / 9} />
            </div>
          </section>

          <section className={styles.panel} aria-labelledby="public-title">
            <div className={styles.panelHead}>
              <h2 id="public-title" className={styles.panelTitle}>
                About you <span className={styles.publicTag}>Public</span>
              </h2>
            </div>
            <FieldGroup fields={publicIdentityFields} />
          </section>
        </div>

        <aside className={styles.column} aria-label="Private details">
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
                <dd>
                  {account.email} · <Link to={dashboardPath('account')}>change</Link>
                </dd>
              </div>
            </dl>
            <SectionForm sections={contactSections} />
          </section>
        </aside>
      </div>
    </div>
  );
}
