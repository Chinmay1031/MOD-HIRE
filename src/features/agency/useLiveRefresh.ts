import { useEffect } from 'react';

const EVERY_MS = 60_000;

/**
 * Bookings and shifts start and end with the clock, not with a user action,
 * so live counters reload every minute and when the tab comes back into view.
 */
export function useLiveRefresh(refresh: () => void) {
  useEffect(() => {
    const timer = setInterval(() => document.visibilityState === 'visible' && refresh(), EVERY_MS);
    const onVisible = () => document.visibilityState === 'visible' && refresh();
    document.addEventListener('visibilitychange', onVisible);
    return () => {
      clearInterval(timer);
      document.removeEventListener('visibilitychange', onVisible);
    };
  }, [refresh]);
}
