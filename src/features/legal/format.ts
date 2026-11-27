/** Long date for legal pages, e.g. "12 November 2026". */
export const formatLegalDate = (iso: string) =>
  new Intl.DateTimeFormat('en-GB', { day: 'numeric', month: 'long', year: 'numeric' }).format(new Date(iso));
