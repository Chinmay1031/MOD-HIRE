import { useState } from 'react';
import { ApiError } from '@/features/registration/api';
import { place } from '@/features/community/format';
import { useLoad } from '@/features/community/useLoad';
import { agencyApi } from '../api';
import { dateRange, money } from '../format';
import type { TalentOffer } from '../types';
import { useLiveRefresh } from '../useLiveRefresh';
import styles from '../Agency.module.css';

const STATE_LABEL: Record<string, string> = { working: 'Working now', upcoming: 'Upcoming' };

/**
 * Home panel for models, photographers and videomakers: job offers from
 * agencies to accept or decline, and accepted bookings that haven't ended.
 * Shows nothing while there are none.
 */
export function JobOffers() {
  const bookings = useLoad(() => agencyApi.myBookings(), []);
  useLiveRefresh(bookings.retry);
  const [busy, setBusy] = useState<string | null>(null);
  const [error, setError] = useState<string | null>(null);
  const data = bookings.data;
  if (!data || (data.offers.length === 0 && data.booked.length === 0)) return null;

  async function respond(offer: TalentOffer, accept: boolean) {
    setBusy(offer.id);
    setError(null);
    try {
      await agencyApi.respond(offer.id, accept);
    } catch (err) {
      setError(err instanceof ApiError ? (err.fields.detail ?? err.message) : 'Could not send your answer.');
    } finally {
      setBusy(null);
      bookings.retry();
    }
  }

  return (
    <section className={styles.panel} aria-labelledby="job-offers-title">
      <div className={styles.blockHead}>
        <h2 id="job-offers-title" className={styles.blockTitle}>
          Job offers & bookings
        </h2>
      </div>
      {error && (
        <p className={styles.formError} role="alert">
          {error}
        </p>
      )}
      {data.offers.length > 0 && (
        <div className={styles.block}>
          <span className={styles.kicker}>Waiting for your answer</span>
          <ul className={styles.list}>
            {data.offers.map((offer) => (
              <li key={offer.id}>
                <Details offer={offer} />
                <span className={styles.actions}>
                  <button
                    type="button"
                    className={`${styles.button} ${styles.small}`}
                    disabled={busy === offer.id}
                    onClick={() => respond(offer, true)}
                  >
                    Accept
                  </button>
                  <button
                    type="button"
                    className={`${styles.ghostButton} ${styles.small}`}
                    disabled={busy === offer.id}
                    onClick={() => respond(offer, false)}
                  >
                    Decline
                  </button>
                </span>
              </li>
            ))}
          </ul>
        </div>
      )}
      {data.booked.length > 0 && (
        <div className={styles.block}>
          <span className={styles.kicker}>Your bookings</span>
          <ul className={styles.list}>
            {data.booked.map((offer) => (
              <li key={offer.id}>
                <Details offer={offer} />
                <span className={styles.badge} data-tone={offer.state === 'working' ? 'live' : undefined}>
                  {STATE_LABEL[offer.state] ?? offer.state}
                </span>
              </li>
            ))}
          </ul>
        </div>
      )}
    </section>
  );
}

function Details({ offer }: { offer: TalentOffer }) {
  return (
    <span className={styles.grow}>
      <strong>{offer.title}</strong> · {offer.agency_name}
      {offer.client_name && ` for ${offer.client_name}`}
      <br />
      <span className={styles.note}>
        {[
          dateRange(offer.starts_at, offer.ends_at),
          place(offer),
          offer.fee_amount !== null ? money(offer.fee_amount, offer.currency) : null,
        ]
          .filter(Boolean)
          .join(' · ')}
      </span>
    </span>
  );
}
