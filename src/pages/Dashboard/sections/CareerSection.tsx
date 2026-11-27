import { BadgeCheck, Plus, Trash2 } from 'lucide-react';
import { PageHeader } from '@/features/dashboard/components/PageHeader';
import { SectionForm } from '@/features/dashboard/components/SectionForm';
import { careerSections } from '@/features/dashboard/fields';
import type { ProfileLink } from '@/features/dashboard/types';
import { useDashboard } from '@/features/dashboard/useDashboard';
import styles from '@/features/dashboard/Dashboard.module.css';

const MAX_LINKS = 6;

export function CareerSection() {
  const { state, values, errors, setValue } = useDashboard();
  if (!state) return null;
  const links = Array.isArray(values.links) ? (values.links as ProfileLink[]) : [];
  const setLinks = (next: ProfileLink[]) => setValue('links', next);

  return (
    <div className={styles.stack}>
      <PageHeader
        title="My career"
        lead="What you do and when you’re available — the details clients filter by when they search."
      />

      <div className={styles.split}>
        <section className={styles.panel} aria-labelledby="career-title">
          <div className={styles.panelHead}>
            <h2 id="career-title" className={styles.panelTitle}>
              Work details
            </h2>
          </div>
          <SectionForm sections={careerSections} />
        </section>

        <aside className={styles.column} aria-label="Agencies and links">
          <section className={styles.panel} aria-labelledby="agencies-title">
            <div className={styles.panelHead}>
              <h2 id="agencies-title" className={styles.panelTitle}>
                Confirmed agencies
              </h2>
            </div>
            {state.confirmed_agencies.length > 0 ? (
              <ul className={styles.plainList}>
                {state.confirmed_agencies.map((a) => (
                  <li key={a} className={styles.confirmed}>
                    <BadgeCheck size={16} aria-hidden="true" /> {a}
                  </li>
                ))}
              </ul>
            ) : (
              <p className={styles.groupHelp}>
                None yet. When an agency invites you and you accept, it appears here and on your profile as confirmed.
              </p>
            )}
          </section>

          <section className={styles.panel} aria-labelledby="links-title">
            <div className={styles.panelHead}>
              <h2 id="links-title" className={styles.panelTitle}>
                Professional links
              </h2>
              <p className={styles.panelLead}>Instagram, a personal site, an agency page — up to {MAX_LINKS}.</p>
            </div>
            {links.length > 0 && (
              <ul className={styles.linkRows}>
                {links.map((link, i) => (
                  <li key={i}>
                    <input
                      aria-label={`Link ${i + 1} label`}
                      placeholder="Label, e.g. Instagram"
                      value={link.label}
                      maxLength={60}
                      onChange={(e) => setLinks(links.map((l, j) => (j === i ? { ...l, label: e.target.value } : l)))}
                    />
                    <input
                      aria-label={`Link ${i + 1} address`}
                      placeholder="https://"
                      type="url"
                      inputMode="url"
                      value={link.url}
                      maxLength={300}
                      onChange={(e) => setLinks(links.map((l, j) => (j === i ? { ...l, url: e.target.value } : l)))}
                    />
                    <button
                      type="button"
                      className={styles.iconOnly}
                      aria-label={`Remove link ${i + 1}`}
                      onClick={() => setLinks(links.filter((_, j) => j !== i))}
                    >
                      <Trash2 size={16} aria-hidden="true" />
                    </button>
                  </li>
                ))}
              </ul>
            )}
            {errors.links && (
              <p className={styles.errorText} role="alert">
                {errors.links}
              </p>
            )}
            {links.length < MAX_LINKS && (
              <button
                type="button"
                className={styles.ghostButton}
                onClick={() => setLinks([...links, { label: '', url: '' }])}
              >
                <Plus size={16} aria-hidden="true" /> Add link
              </button>
            )}
          </section>
        </aside>
      </div>
    </div>
  );
}
