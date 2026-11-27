import { CheckCircle2, Loader2, Mail, MessageSquare } from 'lucide-react';
import { useEffect, useId, useRef, useState, type FormEvent } from 'react';
import { ApiError, registrationApi } from '../api';
import type { CodeChannel } from '../types';
import { checkMobile } from '../validation';
import styles from './PhoneVerification.module.css';

const RESEND_SECONDS = 60;
/** How long the success message stays up before moving on to the login page. */
const SUCCESS_DELAY_MS = 2000;

interface Props {
  /** Masked number, e.g. "+39 ••• ••• 4567". */
  phone: string;
  email: string;
  onVerified: (channel: CodeChannel) => void;
}

/**
 * The model picks SMS or email, then enters the 6-digit code. Wrong codes,
 * expiry and resend limits come from the server.
 */
export function PhoneVerification({ phone, email, onVerified }: Props) {
  const id = useId();
  // null until the model chooses how to receive the code.
  const [channel, setChannel] = useState<CodeChannel | null>(null);
  const [sentTo, setSentTo] = useState('');
  const [code, setCode] = useState('');
  const [error, setError] = useState<string | null>(null);
  const [notice, setNotice] = useState<string | null>(null);
  const [verifying, setVerifying] = useState(false);
  const [verified, setVerified] = useState(false);
  const [sending, setSending] = useState<CodeChannel | null>(null);
  const [cooldown, setCooldown] = useState(0);
  const [shownPhone, setShownPhone] = useState(phone);
  // Entering a new number (no number on file, or a typo).
  const [editing, setEditing] = useState(false);
  const [newPhone, setNewPhone] = useState('');

  useEffect(() => {
    if (cooldown <= 0) return;
    const timer = window.setTimeout(() => setCooldown((s) => s - 1), 1000);
    return () => window.clearTimeout(timer);
  }, [cooldown]);

  // The parent passes a fresh callback each render; keep the latest without restarting the timer.
  const onVerifiedRef = useRef(onVerified);
  onVerifiedRef.current = onVerified;
  useEffect(() => {
    if (!verified || !channel) return;
    const timer = window.setTimeout(() => onVerifiedRef.current(channel), SUCCESS_DELAY_MS);
    return () => window.clearTimeout(timer);
  }, [verified, channel]);

  async function verify(e: FormEvent) {
    e.preventDefault();
    if (!/^\d{6}$/.test(code)) {
      setError(`Enter the 6-digit code from the ${channel === 'email' ? 'email' : 'text message'}.`);
      return;
    }
    setVerifying(true);
    setError(null);
    try {
      await registrationApi.verifyCode(code);
      setVerified(true);
    } catch (err) {
      setError(err instanceof ApiError ? (err.fields.code ?? err.message) : 'Verification failed. Please try again.');
      setVerifying(false);
    }
  }

  async function send(via: CodeChannel, replacement?: string) {
    if (replacement !== undefined) {
      const problem = checkMobile(replacement);
      if (problem) {
        setError(problem);
        return;
      }
    }
    setSending(via);
    setError(null);
    setNotice(null);
    try {
      const res = await registrationApi.sendCode(via, replacement);
      const to = res.sent_to ?? (via === 'email' ? email : shownPhone);
      if (via === 'sms' && res.sent_to) setShownPhone(res.sent_to);
      setChannel(via);
      setSentTo(to);
      setNotice(channel === null ? null : `We sent a new code to ${to}.`);
      setEditing(false);
      setCode('');
      setCooldown(res.resend_in ?? RESEND_SECONDS);
    } catch (err) {
      if (err instanceof ApiError) {
        setError(err.fields.phone ?? err.fields.channel ?? err.message);
        const wait = Number(err.data.resend_in);
        if (wait > 0) {
          // A code already went out this way: let them enter it.
          setChannel(via);
          setSentTo(via === 'email' ? email : shownPhone);
          setCooldown(wait);
        }
      } else {
        setError('Could not send a code.');
      }
    } finally {
      setSending(null);
    }
  }

  if (verified) {
    return (
      <div className={styles.verify}>
        <p className={styles.success} role="status">
          <CheckCircle2 size={18} aria-hidden="true" /> You are verified successfully.
        </p>
        <p className={styles.small}>Taking you to the login page — log in with your email and password to continue.</p>
      </div>
    );
  }

  if (editing) {
    return (
      <form
        className={styles.verify}
        onSubmit={(e) => {
          e.preventDefault();
          void send('sms', newPhone);
        }}
        noValidate
      >
        <label className={styles.label} htmlFor={`${id}-phone`}>
          Mobile number
        </label>
        <input
          id={`${id}-phone`}
          className={styles.phone}
          type="tel"
          inputMode="tel"
          autoComplete="tel"
          placeholder="+39 333 123 4567"
          value={newPhone}
          onChange={(e) => {
            setNewPhone(e.target.value);
            setError(null);
          }}
          aria-invalid={error ? true : undefined}
          autoFocus
        />
        <p className={styles.small}>Include the country code. We’ll text a 6-digit code to this number.</p>
        {error && (
          <p className={styles.error} role="alert">
            {error}
          </p>
        )}
        <button type="submit" className={styles.submit} disabled={sending !== null}>
          {sending ? 'Sending…' : 'Send code'}
        </button>
        <p className={styles.resend}>
          <button type="button" onClick={() => setEditing(false)}>
            Cancel
          </button>
        </p>
      </form>
    );
  }

  if (channel === null) {
    return (
      <div className={styles.verify}>
        <p className={styles.lead}>Choose how you’d like to receive your 6-digit code.</p>
        <div className={styles.choices}>
          <button
            type="button"
            className={styles.choice}
            onClick={() => (shownPhone ? void send('sms') : setEditing(true))}
            disabled={sending !== null}
          >
            {sending === 'sms' ? (
              <Loader2 size={20} className={styles.spin} aria-hidden="true" />
            ) : (
              <MessageSquare size={20} aria-hidden="true" />
            )}
            <span>
              <span className={styles.choiceTitle}>Text message</span>
              <span className={styles.choiceDetail}>{shownPhone || 'Add your mobile number'}</span>
            </span>
          </button>
          <button
            type="button"
            className={styles.choice}
            onClick={() => void send('email')}
            disabled={sending !== null}
          >
            {sending === 'email' ? (
              <Loader2 size={20} className={styles.spin} aria-hidden="true" />
            ) : (
              <Mail size={20} aria-hidden="true" />
            )}
            <span>
              <span className={styles.choiceTitle}>Email</span>
              <span className={styles.choiceDetail}>{email}</span>
            </span>
          </button>
        </div>
        {error && (
          <p className={styles.error} role="alert">
            {error}
          </p>
        )}
        <p className={styles.small}>
          After verifying, you’ll log in with your email and password to continue your registration.
        </p>
      </div>
    );
  }

  const other: CodeChannel = channel === 'sms' ? 'email' : 'sms';

  return (
    <form className={styles.verify} onSubmit={verify} noValidate>
      <p className={styles.lead}>
        We sent a 6-digit code by {channel === 'sms' ? 'text message' : 'email'} to <strong>{sentTo}</strong>.{' '}
        {channel === 'sms' && (
          <button type="button" className={styles.inline} onClick={() => setEditing(true)}>
            Change number
          </button>
        )}
      </p>

      <label className={styles.label} htmlFor={id}>
        Verification code
      </label>
      <input
        id={id}
        className={styles.code}
        value={code}
        onChange={(e) => {
          setCode(e.target.value.replace(/\D/g, '').slice(0, 6));
          setError(null);
        }}
        inputMode="numeric"
        autoComplete="one-time-code"
        pattern="\d{6}"
        maxLength={6}
        placeholder="••••••"
        aria-invalid={error ? true : undefined}
        aria-describedby={error ? `${id}-error` : undefined}
        autoFocus
      />
      {error && (
        <p id={`${id}-error`} className={styles.error} role="alert">
          {error}
        </p>
      )}
      {notice && !error && (
        <p className={styles.notice} role="status">
          {notice}
        </p>
      )}

      <button type="submit" className={styles.submit} disabled={verifying}>
        {verifying ? (
          <>
            <Loader2 size={16} className={styles.spin} aria-hidden="true" /> Verifying…
          </>
        ) : (
          'Verify'
        )}
      </button>

      <p className={styles.resend}>
        Didn’t get it?{' '}
        <button type="button" onClick={() => void send(channel)} disabled={sending !== null || cooldown > 0}>
          {cooldown > 0 ? `Send a new code in ${cooldown}s` : sending === channel ? 'Sending…' : 'Send a new code'}
        </button>
        {' · '}
        <button
          type="button"
          onClick={() => (other === 'sms' && !shownPhone ? setEditing(true) : void send(other))}
          disabled={sending !== null}
        >
          {sending === other ? 'Sending…' : other === 'email' ? 'Send it by email instead' : 'Send it by text instead'}
        </button>
      </p>
      <p className={styles.small}>
        After verifying, you’ll log in with your email and password to continue your registration.
      </p>
    </form>
  );
}
