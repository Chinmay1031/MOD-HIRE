import { Check, Loader2 } from 'lucide-react';
import { useCallback, useEffect, useRef, useState } from 'react';
import { useNavigate } from 'react-router-dom';
import { ApiError, registrationApi } from '@/features/registration/api';
import { Field, type OptionLists } from '@/features/registration/components/Fields';
import { InviteTalent } from '@/features/registration/components/InviteTalent';
import { MediaUploader } from '@/features/registration/components/MediaUploader';
import { buildStepPayload, validateStep, valuesFromState } from '@/features/registration/engine';
import { FLOWS, type FieldDef, type MediaSlot, type Step } from '@/features/registration/flows';
import { DEFAULT_OPTIONS } from '@/features/registration/options';
import type { FieldErrors, FormValues, Invitation, MediaItem, MediaKind, OnboardingState } from '@/features/registration/types';
import { toOptionLists } from '@/features/registration/useRegistrationFlow';
import { useCommunity } from '@/features/community/context';
import { PageHeader } from '@/features/dashboard/components/PageHeader';
import { PATHS, registerAs } from '@/routes/paths';
import styles from '@/features/dashboard/Dashboard.module.css';

const SAVE_DELAY_MS = 800;

// The same field definitions as agency registration, so labels and checks match.
const steps = FLOWS.agency.steps;
const fieldsOf = (key: Step['key']) => (steps.find((s) => s.key === key)?.sections ?? []).flatMap((s) => s.fields);
const PRIVATE = new Set(['registration_number']);

const informationFields = fieldsOf('details').filter((f) => !PRIVATE.has(f.name));
const privateFields = fieldsOf('details').filter((f) => PRIVATE.has(f.name));
const profileFields = fieldsOf('professional').map((f) =>
  // There is no public agency page yet, so don't promise one.
  f.name === 'public_email' ? { ...f, help: 'For clients to contact you. Your login email stays private.' } : f,
);
const representativeFields: FieldDef[] = [
  { kind: 'text', name: 'representative_role', target: 'profile', required: true, label: 'Your role within the agency', maxLength: 100 },
];
const mediaSlots: MediaSlot[] = steps.find((s) => s.key === 'portfolio')?.media ?? [];

// Everything editable here, as one step for validation and the save request.
const ALL: Step = {
  key: 'details',
  short: '',
  title: '',
  sections: [{ fields: [...representativeFields, ...informationFields, ...privateFields, ...profileFields] }],
};

const VERIFICATION: Record<string, { label: string; state: 'ok' | 'pending' }> = {
  verified: { label: 'Verified agency', state: 'ok' },
  pending: { label: 'Verification pending', state: 'pending' },
  rejected: { label: 'Verification not approved', state: 'pending' },
};

type SaveState = 'idle' | 'saving' | 'saved' | 'error';

/**
 * /agency/profile — the agency's own Overview: every detail from
 * registration on one page. Changes save straight to the account a moment
 * after typing stops (agencies have no draft or public profile yet).
 */
export function AgencyProfilePage() {
  const { account } = useCommunity();
  const navigate = useNavigate();
  const [state, setState] = useState<OnboardingState | null>(null);
  const [loadError, setLoadError] = useState<string | null>(null);
  const [values, setValues] = useState<FormValues>({});
  const [errors, setErrors] = useState<FieldErrors>({});
  const [options, setOptions] = useState<OptionLists>(() => toOptionLists('agency', DEFAULT_OPTIONS));
  const [media, setMedia] = useState<MediaItem[]>([]);
  const [invitations, setInvitations] = useState<Invitation[]>([]);
  const [save, setSave] = useState<SaveState>('idle');
  const [saveError, setSaveError] = useState<string | null>(null);
  const timer = useRef<ReturnType<typeof setTimeout> | null>(null);
  const valuesRef = useRef(values);
  valuesRef.current = values;

  useEffect(() => {
    if (account.role !== 'agency') {
      // Team members have their own account page; the agency's details are the owner's.
      navigate(account.role === 'staff' ? PATHS.agencyMe : PATHS.account, { replace: true });
      return;
    }
    if (!account.onboarding_completed) {
      navigate(registerAs('agency'), { replace: true });
      return;
    }
    registrationApi
      .options()
      .then((o) => setOptions(toOptionLists('agency', o)))
      .catch(() => undefined); // keep the built-in lists
    registrationApi
      .me()
      .then((s) => {
        setState(s);
        setValues(valuesFromState(s));
        setMedia(s.media);
        setInvitations(s.invitations ?? []);
      })
      .catch((err) => setLoadError(err instanceof ApiError ? err.message : 'Could not load your agency details.'));
  }, [account, navigate]);

  const saveNow = useCallback(async () => {
    timer.current = null;
    const current = valuesRef.current;
    const problems = validateStep(ALL, current);
    setErrors(problems);
    if (Object.keys(problems).length > 0) {
      setSave('error');
      setSaveError('Fix the highlighted fields to save.');
      return;
    }
    setSave('saving');
    setSaveError(null);
    try {
      const next = await registrationApi.saveStep(buildStepPayload(ALL, current));
      setState(next);
      // Only mark saved if nothing was typed while the request was out.
      if (valuesRef.current === current) setSave('saved');
    } catch (err) {
      setSave('error');
      if (err instanceof ApiError) {
        setErrors(err.fields);
        setSaveError(err.message);
      } else setSaveError('Could not save. Check your connection and try again.');
    }
  }, []);

  const setValue = useCallback(
    (name: string, value: unknown) => {
      setValues((v) => ({ ...v, [name]: value }));
      setErrors((e) => {
        if (!(name in e)) return e;
        const rest = { ...e };
        delete rest[name];
        return rest;
      });
      setSave('saving');
      if (timer.current) clearTimeout(timer.current);
      timer.current = setTimeout(() => void saveNow(), SAVE_DELAY_MS);
    },
    [saveNow],
  );

  // Save a pending change when leaving the page.
  useEffect(
    () => () => {
      if (timer.current) {
        clearTimeout(timer.current);
        void registrationApi.saveStep(buildStepPayload(ALL, valuesRef.current)).catch(() => undefined);
      }
    },
    [],
  );

  const setMediaForKind = (kind: MediaKind, items: MediaItem[]) =>
    setMedia((all) => [...all.filter((m) => m.kind !== kind), ...items]);

  if (!state) {
    return loadError ? (
      <p className={styles.errorText} role="alert">
        {loadError}
      </p>
    ) : (
      <div className={styles.loading} role="status">
        <Loader2 className={styles.spin} aria-hidden="true" /> Loading your agency…
      </div>
    );
  }

  const status = String(state.profile.verification_status ?? 'pending');
  const verification = VERIFICATION[status] ?? VERIFICATION.pending;
  const group = (fields: FieldDef[]) => (
    <div className={styles.grid}>
      {fields
        .filter((f) => !f.showIf || f.showIf(values))
        .map((field) => (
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
  );

  return (
    <div className={styles.stack}>
      <PageHeader
        title="Overview"
        lead="Everything about your agency, in one place. Changes save automatically."
        actions={<SaveStatus save={save} />}
      />
      {saveError && (
        <p className={styles.errorText} role="alert">
          {saveError}
        </p>
      )}

      <div className={styles.split}>
        <div className={styles.column}>
          <section className={styles.panel} aria-labelledby="images-title">
            <div className={styles.panelHead}>
              <h2 id="images-title" className={styles.panelTitle}>
                Logo & cover
              </h2>
            </div>
            {mediaSlots.map((slot) => (
              <MediaUploader
                key={slot.kind}
                slot={slot}
                items={media.filter((m) => m.kind === slot.kind)}
                onChange={(items) => setMediaForKind(slot.kind, items)}
              />
            ))}
          </section>

          <section className={styles.panel} aria-labelledby="info-title">
            <div className={styles.panelHead}>
              <h2 id="info-title" className={styles.panelTitle}>
                Agency information
              </h2>
            </div>
            {group(informationFields)}
          </section>

          <section className={styles.panel} aria-labelledby="profile-title">
            <div className={styles.panelHead}>
              <h2 id="profile-title" className={styles.panelTitle}>
                Agency profile
              </h2>
              <p className={styles.panelLead}>What you do and where you work.</p>
            </div>
            {group(profileFields)}
          </section>
        </div>

        <aside className={styles.column} aria-label="Verification, representative and talent">
          <section className={styles.panel} aria-labelledby="status-title">
            <div className={styles.panelHead}>
              <h2 id="status-title" className={styles.panelTitle}>
                Verification
              </h2>
              <p className={styles.panelLead}>Set by the HIRE.MOD team after checking your agency.</p>
            </div>
            <p>
              <span className={styles.pubState} data-state={verification.state}>
                {verification.label}
              </span>
            </p>
          </section>

          <section className={styles.panel} aria-labelledby="rep-title">
            <div className={styles.panelHead}>
              <h2 id="rep-title" className={styles.panelTitle}>
                Account representative <span className={styles.privateTag}>Private</span>
              </h2>
              <p className={styles.panelLead}>The person who manages this account.</p>
            </div>
            {group(representativeFields)}
            <dl className={styles.readOnly}>
              <div>
                <dt>Name</dt>
                <dd>{[state.user.first_name, state.user.last_name].filter(Boolean).join(' ') || '—'}</dd>
              </div>
              <div>
                <dt>Mobile number</dt>
                <dd>
                  {state.user.phone || '—'} {state.user.phone_verified && <span className={styles.small}>· verified</span>}
                </dd>
              </div>
              <div>
                <dt>Login email</dt>
                <dd>{state.user.email}</dd>
              </div>
            </dl>
          </section>

          <section className={styles.panel} aria-labelledby="private-title">
            <div className={styles.panelHead}>
              <h2 id="private-title" className={styles.panelTitle}>
                Verification details <span className={styles.privateTag}>Private</span>
              </h2>
              <p className={styles.panelLead}>Never shown to anyone outside the HIRE.MOD team.</p>
            </div>
            {group(privateFields)}
          </section>

          <section className={styles.panel} aria-labelledby="talent-title">
            <div className={styles.panelHead}>
              <h2 id="talent-title" className={styles.panelTitle}>
                Invite your talent
              </h2>
              <p className={styles.panelLead}>
                Invite models and creatives by the email they registered with. They join your roster once they accept.
              </p>
            </div>
            <InviteTalent invitations={invitations} onChange={setInvitations} />
          </section>
        </aside>
      </div>
    </div>
  );
}

function SaveStatus({ save }: { save: SaveState }) {
  if (save === 'idle') return null;
  return (
    <span className={styles.small} role="status">
      {save === 'saving' ? (
        'Saving…'
      ) : save === 'saved' ? (
        <>
          <Check size={14} aria-hidden="true" /> All changes saved
        </>
      ) : (
        'Not saved'
      )}
    </span>
  );
}
