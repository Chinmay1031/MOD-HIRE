import { useCallback, useEffect, useState } from 'react';
import { ApiError } from '@/features/registration/api';

/**
 * Loads data for a page or section, with loading/error state and a retry.
 * A newer request always wins over an older one still in flight.
 */
export function useLoad<T>(load: () => Promise<T>, deps: unknown[]) {
  const [data, setData] = useState<T | undefined>(undefined);
  const [error, setError] = useState<string | null>(null);
  const [status, setStatus] = useState<number | null>(null);
  const [attempt, setAttempt] = useState(0);

  useEffect(() => {
    let active = true;
    setError(null);
    setStatus(null);
    load()
      .then((result) => active && setData(result))
      .catch((err) => {
        if (!active) return;
        setStatus(err instanceof ApiError ? err.status : null);
        setError(err instanceof ApiError ? err.message : 'Something went wrong. Try again.');
      });
    return () => {
      active = false;
    };
    // `load` is recreated each render; `deps` says when to reload.
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [...deps, attempt]);

  const retry = useCallback(() => setAttempt((n) => n + 1), []);
  return { data, setData, error, status, retry, loading: data === undefined && !error };
}

/** Delays a fast-changing value (typing) before it triggers a request. */
export function useDebounced<T>(value: T, ms = 300) {
  const [debounced, setDebounced] = useState(value);
  useEffect(() => {
    const timer = setTimeout(() => setDebounced(value), ms);
    return () => clearTimeout(timer);
  }, [value, ms]);
  return debounced;
}
