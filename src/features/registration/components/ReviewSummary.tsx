import { validateStep } from '../engine';
import { resolveText, visibleFields, type FieldDef } from '../flows';
import { labelFor } from '../options';
import type { RegistrationFlowState } from '../useRegistrationFlow';
import { isBlank } from '../validation';
import type { OptionLists } from './Fields';
import styles from './ReviewSummary.module.css';

// Never shown back, even masked.
const HIDDEN = new Set(['password', 'password_confirm']);

function display(field: FieldDef, value: unknown, options: OptionLists): string {
  if (field.kind === 'checkbox') return value === true ? 'Yes' : 'No';
  if (isBlank(value)) return '—';
  switch (field.kind) {
    case 'chips':
    case 'multiselect':
      return (value as string[]).map((v) => labelFor(options[field.options], v)).join(', ');
    case 'tags':
      return (value as string[]).join(', ');
    case 'select':
    case 'cards':
      return labelFor(options[field.options], value);
    case 'country':
      return labelFor(options.countries, value);
    case 'length':
    case 'height':
      return `${value} cm`;
    case 'shoe':
      return `EU ${value}`;
    case 'number':
      return `${value}${field.suffix ? ` ${field.suffix}` : ''}`;
    case 'date':
      return new Date(`${value}T00:00:00`).toLocaleDateString('en-GB', { dateStyle: 'long' });
    default:
      return String(value);
  }
}

/** Read-back of every step with an Edit link; flags anything required that's missing. */
export function ReviewSummary({ state }: { state: RegistrationFlowState }) {
  const { flow, values, options, mediaByKind, videos, invitations, goTo } = state;
  // The verify step has nothing to edit; the number shows under the account step.
  const steps = flow.steps.filter((s) => s.key !== 'review' && s.key !== 'verify-phone');

  return (
    <div className={styles.review}>
      {steps.map((step) => {
        const fields = visibleFields(step, values).filter((f) => !HIDDEN.has(f.name));
        const problems = validateStep(step, values);
        const hasProblems = Object.keys(problems).some((k) => !HIDDEN.has(k));
        const preAccount = step.key === 'account' || step.key === 'client-type';
        const mediaCount = (step.media ?? []).reduce((n, slot) => n + (mediaByKind[slot.kind]?.length ?? 0), 0);

        return (
          <section key={step.key} className={styles.section} aria-labelledby={`review-${step.key}`}>
            <header className={styles.head}>
              <h3 id={`review-${step.key}`} className={styles.title}>
                {resolveText(step.title, values)}
                {step.optional && <span className={styles.optional}>Optional</span>}
              </h3>
              {!preAccount && (
                <button type="button" className={styles.edit} onClick={() => goTo(step.key)}>
                  Edit
                </button>
              )}
            </header>

            {hasProblems && !preAccount && (
              <p className={styles.warning}>Required information is missing in this section.</p>
            )}

            {fields.length > 0 && (
              <dl className={styles.list}>
                {fields.map((field) => (
                  <div key={field.name} className={styles.row}>
                    <dt>{resolveText(field.label, values).replace(/ \(optional\)$/, '')}</dt>
                    <dd>{display(field, values[field.name], options)}</dd>
                  </div>
                ))}
              </dl>
            )}

            {step.media && (
              <div className={styles.media}>
                {mediaCount === 0 ? (
                  <p className={styles.muted}>No images yet — you can add them later.</p>
                ) : (
                  <ul className={styles.thumbs}>
                    {step.media.flatMap((slot) =>
                      (mediaByKind[slot.kind] ?? []).map((item) => (
                        <li key={item.id}>
                          <img src={item.url} alt={`${slot.label}`} loading="lazy" />
                        </li>
                      )),
                    )}
                  </ul>
                )}
              </div>
            )}
            {step.videos && (
              <p className={styles.muted}>
                {videos.length === 0 ? 'No project videos yet.' : `${videos.length} project video${videos.length > 1 ? 's' : ''}.`}
              </p>
            )}
            {step.key === 'talent' && (
              <p className={styles.muted}>
                {invitations.length === 0
                  ? 'No invitations sent.'
                  : `${invitations.length} invitation${invitations.length > 1 ? 's' : ''} sent — each stays pending until accepted.`}
              </p>
            )}
            {preAccount && step.key === 'account' && (
              <p className={styles.muted}>Account details can be changed later from your account settings.</p>
            )}
          </section>
        );
      })}

      {flow.role === 'client' && (
        <aside className={styles.note}>
          <strong>Payments</strong>
          <p>
            No payment details are needed to register. Before you publish a paid job, you will be asked to connect an
            eligible payment method.
          </p>
        </aside>
      )}
      {flow.role === 'agency' && (
        <aside className={styles.note}>
          <strong>Agency verification</strong>
          <p>
            After you complete registration, your agency is reviewed by the HIRE.MOD team. Until then it is shown as{' '}
            <em>verification pending</em>.
          </p>
        </aside>
      )}
      <p className={styles.muted}>
        Your profile stays private. It is published only when you choose to publish it from your dashboard.
      </p>
    </div>
  );
}
