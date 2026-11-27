import { FieldGroup } from '@/features/dashboard/components/SectionForm';
import { PageHeader } from '@/features/dashboard/components/PageHeader';
import { measurementFields, measurementsVisibilityField } from '@/features/dashboard/fields';
import { useDashboard } from '@/features/dashboard/useDashboard';
import styles from '@/features/dashboard/Dashboard.module.css';

export function MeasurementsSection() {
  const { values, setValue } = useDashboard();
  const hidden = Array.isArray(values.hidden_fields) ? (values.hidden_fields as string[]) : [];
  const isPublic = values.is_public === true;

  const toggleHidden = (name: string) =>
    setValue('hidden_fields', hidden.includes(name) ? hidden.filter((h) => h !== name) : [...hidden, name]);

  return (
    <div className={styles.stack}>
      <PageHeader
        title="My measurements"
        lead="Sizes and colouring that casting directors check first. Switch units on each field; everything is stored in centimetres and EU sizes."
      />

      <div className={styles.split}>
        <section className={styles.panel} aria-labelledby="measurements-title">
          <div className={styles.panelHead}>
            <h2 id="measurements-title" className={styles.panelTitle}>
              Measurements
            </h2>
          </div>
          <FieldGroup fields={measurementFields} />
        </section>

        <aside className={styles.column} aria-label="Visibility">
          <section className={styles.panel} aria-labelledby="measurement-privacy-title">
            <div className={styles.panelHead}>
              <h2 id="measurement-privacy-title" className={styles.panelTitle}>
                What clients see
              </h2>
              <p className={styles.panelLead}>Measurements are private until you choose to show them.</p>
            </div>
            <FieldGroup fields={[measurementsVisibilityField]} />
            {isPublic && (
              <fieldset className={styles.group}>
                <legend className={styles.groupTitle}>Shown on your profile</legend>
                <ul className={styles.toggleList}>
                  {measurementFields.map((f) => {
                    const label = typeof f.label === 'string' ? f.label : f.name;
                    const shown = !hidden.includes(f.name);
                    return (
                      <li key={f.name}>
                        <label className={styles.switchRow}>
                          <input type="checkbox" checked={shown} onChange={() => toggleHidden(f.name)} />
                          <span>{label}</span>
                          <span className={shown ? styles.stateOn : styles.stateOff}>{shown ? 'Public' : 'Hidden'}</span>
                        </label>
                      </li>
                    );
                  })}
                </ul>
              </fieldset>
            )}
          </section>
        </aside>
      </div>
    </div>
  );
}
