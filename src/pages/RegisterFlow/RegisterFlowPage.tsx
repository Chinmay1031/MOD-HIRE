import { ArrowLeft, ArrowRight, Loader2 } from 'lucide-react';
import { useEffect, useRef, useState } from 'react';
import { Link, Navigate, useNavigate, useParams } from 'react-router-dom';
import { Field } from '@/features/registration/components/Fields';
import { InviteTalent } from '@/features/registration/components/InviteTalent';
import { MediaUploader } from '@/features/registration/components/MediaUploader';
import { PhoneVerification } from '@/features/registration/components/PhoneVerification';
import { Progress } from '@/features/registration/components/Progress';
import { ReviewSummary } from '@/features/registration/components/ReviewSummary';
import { VideoLinks } from '@/features/registration/components/VideoLinks';
import { resolveText } from '@/features/registration/flows';
import { registrationApi } from '@/features/registration/api';
import { useRegistrationFlow, type RegistrationFlowState } from '@/features/registration/useRegistrationFlow';
import { PATHS, registerAs } from '@/routes/paths';
import { isRegistrationRole, type RegistrationRole } from '@/types/user';
import { SiteFooter } from '@/features/legal/components/SiteFooter';
import styles from './RegisterFlowPage.module.css';

const ROLE_LABEL: Record<RegistrationRole, string> = {
  model: 'Model',
  photographer: 'Photographer',
  videomaker: 'Videomaker',
  agency: 'Agency',
  client: 'Client',
};

/** /register/:role — the multi-step registration for one role. */
export function RegisterFlowPage() {
  const { role } = useParams<{ role: string }>();
  if (!isRegistrationRole(role)) return <Navigate to={PATHS.register} replace />;
  // Keyed so switching role remounts with fresh state.
  return <RegisterFlow key={role} role={role} />;
}

function RegisterFlow({ role }: { role: RegistrationRole }) {
  const state = useRegistrationFlow(role);
  const { flow, phase, step, stepIndex } = state;
  const navigate = useNavigate();
  const headingRef = useRef<HTMLHeadingElement>(null);
  const firstRender = useRef(true);
  const [signingOut, setSigningOut] = useState(false);

  async function signOut() {
    setSigningOut(true);
    try {
      await registrationApi.logout();
    } finally {
      navigate(PATHS.login, { replace: true });
    }
  }

  // Each new step starts at the top, with focus on its heading for screen readers.
  useEffect(() => {
    if (firstRender.current) {
      firstRender.current = false;
      return;
    }
    window.scrollTo({ top: 0, behavior: 'smooth' });
    headingRef.current?.focus({ preventScroll: true });
  }, [stepIndex, phase]);

  // Careers count the career choice on /register as step 1.
  const labels = role === 'client' ? flow.steps.map((s) => s.short) : ['Career', ...flow.steps.map((s) => s.short)];
  const current = role === 'client' ? stepIndex : stepIndex + 1;

  return (
    <main className={styles.page}>
      <header className={styles.top}>
        <Link to={PATHS.start} className={styles.brand} aria-label="HIRE.MOD home">
          HIRE<span className={styles.dot}>.</span>MOD
        </Link>
        {state.server ? (
          <button type="button" className={styles.topLink} onClick={signOut} disabled={signingOut}>
            {signingOut ? 'Logging out…' : 'Log out'}
          </button>
        ) : (
          <Link to={PATHS.login} className={styles.topLink}>
            Log in
          </Link>
        )}
      </header>

      {phase === 'loading' && (
        <div className={styles.center} role="status">
          <Loader2 className={styles.spin} aria-hidden="true" /> Loading…
        </div>
      )}

      {phase === 'other-account' && state.server && <OtherAccount state={state} wanted={role} />}

      {phase === 'done' && state.server && <Done state={state} />}

      {phase === 'form' && (
        <div className={styles.layout}>
          <Progress labels={labels} current={current} />

          {state.offline && (
            <p className={styles.offline} role="status">
              The HIRE.MOD server can’t be reached right now. You can keep filling in the form — your answers (except
              passwords and date of birth) are saved in this browser — but your account can only be created once the
              server is back.
            </p>
          )}

          <section className={styles.panel} aria-labelledby="step-title" key={step.key}>
            <p className={styles.eyebrow}>{flow.name}</p>
            <h1 id="step-title" ref={headingRef} tabIndex={-1} className={styles.title}>
              {resolveText(step.title, state.values)}
            </h1>
            {step.intro && <p className={styles.intro}>{resolveText(step.intro, state.values)}</p>}

            {state.formError && (
              <p className={styles.formError} role="alert">
                {state.formError}
              </p>
            )}

            {step.key === 'verify-phone' && !state.locked ? (
              // Its own form and buttons; the server signs the user out after
              // verifying, and they continue by logging in.
              <PhoneVerification
                phone={state.server?.user.phone ?? ''}
                email={state.server?.user.email ?? ''}
                onVerified={(channel) => navigate(`${PATHS.login}?verified=${channel === 'email' ? 'email' : 'phone'}`)}
              />
            ) : (
            <form
              noValidate
              onSubmit={(e) => {
                e.preventDefault();
                void state.next();
              }}
            >
              <StepBody state={state} />

              <nav className={styles.nav} aria-label="Step navigation">
                {stepIndex > 0 ? (
                  <button type="button" className={styles.back} onClick={state.back} disabled={state.busy}>
                    <ArrowLeft size={16} aria-hidden="true" /> Back
                  </button>
                ) : (
                  <Link to={PATHS.register} className={styles.back}>
                    <ArrowLeft size={16} aria-hidden="true" /> {role === 'client' ? 'Back' : 'Change career'}
                  </Link>
                )}
                <button type="submit" className={styles.next} disabled={state.busy} aria-busy={state.busy}>
                  {state.busy ? (
                    <>
                      <Loader2 size={16} className={styles.spin} aria-hidden="true" /> Saving…
                    </>
                  ) : (
                    <>
                      {nextLabel(state)} <ArrowRight size={16} aria-hidden="true" />
                    </>
                  )}
                </button>
              </nav>
            </form>
            )}
          </section>
        </div>
      )}
      <SiteFooter />
    </main>
  );
}

function nextLabel(state: RegistrationFlowState) {
  if (state.locked) return 'Continue';
  if (state.step.key === 'account') return 'Create account';
  if (state.step.key === 'review') return 'Complete registration';
  return 'Save & continue';
}

function StepBody({ state }: { state: RegistrationFlowState }) {
  const { step, values, errors, options, setValue } = state;

  if (state.locked && step.key === 'verify-phone') {
    return (
      <div className={styles.locked}>
        <p>
          {state.server?.user.phone_verified ? (
            <>
              Your mobile number <strong>{state.server.user.phone}</strong> is verified.
            </>
          ) : (
            <>
              Your email <strong>{state.server?.user.email}</strong> is verified.
            </>
          )}
        </p>
      </div>
    );
  }

  if (state.locked) {
    return (
      <div className={styles.locked}>
        <p>
          Your account has been created for <strong>{state.server?.user.email}</strong>.
        </p>
        <p className={styles.muted}>
          Account details can be changed later from your account settings. Continue to complete your profile.
        </p>
      </div>
    );
  }

  if (step.key === 'review') return <ReviewSummary state={state} />;

  return (
    <div className={styles.body}>
      {step.sections?.map((section, i) => (
        <div key={i} className={styles.section}>
          {section.title && <h2 className={styles.sectionTitle}>{section.title}</h2>}
          <div className={styles.grid}>
            {section.fields
              .filter((f) => !f.showIf || f.showIf(values))
              .map((field) => (
                <Field
                  key={field.name}
                  field={field}
                  values={values}
                  error={errors[field.name]}
                  options={options}
                  onChange={setValue}
                />
              ))}
          </div>
        </div>
      ))}
      {step.media?.map((slot) => (
        <MediaUploader
          key={slot.kind}
          slot={slot}
          items={state.mediaByKind[slot.kind] ?? []}
          onChange={(items) => state.setMediaForKind(slot.kind, items)}
        />
      ))}
      {step.videos && <VideoLinks videos={state.videos} onChange={state.setVideos} />}
      {step.key === 'talent' && <InviteTalent invitations={state.invitations} onChange={state.setInvitations} />}
    </div>
  );
}

/** Shown only from real backend results; nothing here claims verification it hasn't had. */
function Done({ state }: { state: RegistrationFlowState }) {
  const server = state.server!;
  const navigate = useNavigate();
  const [resent, setResent] = useState<'idle' | 'sending' | 'sent' | 'error'>('idle');
  const [signingOut, setSigningOut] = useState(false);
  const isAgency = server.user.role === 'agency';
  const verification = server.agency_verification_status ?? (server.profile.verification_status as string | undefined);

  const resend = async () => {
    setResent('sending');
    try {
      await registrationApi.resendVerification();
      setResent('sent');
    } catch {
      setResent('error');
    }
  };

  async function signOut() {
    setSigningOut(true);
    try {
      await registrationApi.logout();
    } finally {
      navigate(PATHS.login, { replace: true });
    }
  }

  return (
    <section className={`${styles.panel} ${styles.done}`} aria-labelledby="done-title">
      <p className={styles.eyebrow}>{state.flow.name}</p>
      <h1 id="done-title" tabIndex={-1} className={styles.title}>
        Registration complete
      </h1>
      <p className={styles.intro}>
        Your {ROLE_LABEL[server.user.role].toLowerCase()} account and profile have been saved.
      </p>

      <ul className={styles.statusList}>
        {server.user.phone_verification_required ? (
          <>
            <li data-state={server.user.phone_verified ? 'ok' : 'pending'}>
              <strong>Mobile</strong>
              <span>
                {server.user.phone} — {server.user.phone_verified ? 'verified' : 'not verified'}
              </span>
            </li>
            <li data-state={server.user.email_verified ? 'ok' : 'pending'}>
              <strong>Email</strong>
              <span>
                {server.user.email} — {server.user.email_verified ? 'verified' : 'not verified'}
              </span>
            </li>
          </>
        ) : (
        <li data-state={server.user.email_verified ? 'ok' : 'pending'}>
          <strong>Email</strong>
          {server.user.email_verified ? (
            <span>Verified</span>
          ) : (
            <span>
              Verification pending — we sent a link to <strong>{server.user.email}</strong>.{' '}
              <button type="button" className={styles.inlineLink} onClick={resend} disabled={resent === 'sending'}>
                {resent === 'sent' ? 'Sent again' : resent === 'sending' ? 'Sending…' : 'Resend link'}
              </button>
              {resent === 'error' && ' Could not resend; please try again later.'}
            </span>
          )}
        </li>
        )}
        {isAgency && (
          <li data-state={verification === 'verified' ? 'ok' : 'pending'}>
            <strong>Agency</strong>
            <span className={styles.badge}>
              {verification === 'verified' ? 'Verified' : 'AGENCY VERIFICATION PENDING'}
            </span>
          </li>
        )}
        <li data-state="pending">
          <strong>Profile</strong>
          <span>Private — publish it from your dashboard when you’re ready.</span>
        </li>
        {server.user.role === 'client' && (
          <li data-state="pending">
            <strong>Payments</strong>
            <span>Connect a payment method before publishing your first paid job.</span>
          </li>
        )}
      </ul>

      <div className={styles.nav}>
        <button type="button" className={styles.back} onClick={signOut} disabled={signingOut}>
          {signingOut ? 'Logging out…' : 'Log out'}
        </button>
        <Link to={server.user.role === 'model' ? PATHS.dashboard : PATHS.account} className={styles.next}>
          {server.user.role === 'model' ? 'Open my dashboard' : 'Go to my account'} <ArrowRight size={16} aria-hidden="true" />
        </Link>
      </div>
    </section>
  );
}

function OtherAccount({ state, wanted }: { state: RegistrationFlowState; wanted: RegistrationRole }) {
  const signedInRole = state.server!.user.role;
  return (
    <section className={`${styles.panel} ${styles.done}`} aria-labelledby="other-title">
      <h1 id="other-title" className={styles.title}>
        You’re signed in as a {ROLE_LABEL[signedInRole].toLowerCase()}
      </h1>
      <p className={styles.intro}>
        {state.server!.user.email} is a {ROLE_LABEL[signedInRole].toLowerCase()} account. To register as a{' '}
        {ROLE_LABEL[wanted].toLowerCase()}, log out first — or continue your {ROLE_LABEL[signedInRole].toLowerCase()}{' '}
        registration.
      </p>
      <div className={styles.nav}>
        <button type="button" className={styles.back} onClick={() => void state.signOut()}>
          Log out
        </button>
        <Link to={registerAs(signedInRole)} className={styles.next}>
          Continue as {ROLE_LABEL[signedInRole].toLowerCase()} <ArrowRight size={16} aria-hidden="true" />
        </Link>
      </div>
    </section>
  );
}
