import { Field } from '@/features/registration/components/Fields';
import type { FieldDef, Section } from '@/features/registration/flows';
import { useDashboard } from '../useDashboard';
import styles from '../Dashboard.module.css';

/** Renders field sections bound to the dashboard draft; every change autosaves. */
export function SectionForm({ sections }: { sections: Section[] }) {
  return (
    <>
      {sections.map((section, i) => (
        <FieldGroup key={section.title ?? i} title={section.title} description={section.description} fields={section.fields} />
      ))}
    </>
  );
}

export function FieldGroup({ title, description, fields }: { title?: string; description?: string; fields: FieldDef[] }) {
  const { values, errors, options, setValue } = useDashboard();
  const shown = fields.filter((f) => !f.showIf || f.showIf(values));
  return (
    <fieldset className={styles.group}>
      {title && <legend className={styles.groupTitle}>{title}</legend>}
      {description && <p className={styles.groupHelp}>{description}</p>}
      <div className={styles.grid}>
        {shown.map((field) => (
          <Field
            key={field.name}
            field={field}
            values={values}
            error={errors[field.name]}
            options={options}
            onChange={setValue}
            tone="calm"
          />
        ))}
      </div>
    </fieldset>
  );
}
