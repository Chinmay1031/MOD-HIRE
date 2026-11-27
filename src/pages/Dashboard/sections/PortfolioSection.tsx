import { ImageSlot } from '@/features/dashboard/components/ImageSlot';
import { PageHeader } from '@/features/dashboard/components/PageHeader';
import { PortfolioManager } from '@/features/dashboard/components/PortfolioManager';
import styles from '@/features/dashboard/Dashboard.module.css';

export function PortfolioSection() {
  return (
    <div className={styles.stack}>
      <PageHeader
        title="My portfolio"
        lead="Your work, in the order clients should see it. New uploads and changes stay in your draft until you publish; private photos are never shown."
      />

      <section className={styles.panel} aria-labelledby="portfolio-title">
        <div className={styles.panelHead}>
          <h2 id="portfolio-title" className={styles.panelTitle}>
            Portfolio photos
          </h2>
        </div>
        <PortfolioManager />
      </section>

      <section className={styles.panel} aria-labelledby="digitals-title">
        <div className={styles.panelHead}>
          <h2 id="digitals-title" className={styles.panelTitle}>
            Digitals
          </h2>
          <p className={styles.panelLead}>Unretouched shots agencies ask for: natural light, minimal make-up.</p>
        </div>
        <div className={styles.slotsEven}>
          <ImageSlot kind="headshot" label="Headshot" help="Face and shoulders." ratio={3 / 4} />
          <ImageSlot kind="full_body" label="Full body" help="Head to toe, fitted clothing." ratio={3 / 4} />
        </div>
      </section>
    </div>
  );
}
