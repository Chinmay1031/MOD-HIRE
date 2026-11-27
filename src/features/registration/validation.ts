/**
 * Client-side checks for instant feedback. The server repeats every one of
 * them (and more), so nothing here is relied on for security.
 */

export const MINIMUM_AGE = 18;
export const PASSWORD_MIN_LENGTH = 10;

const EMAIL_RE = /^[^\s@]+@[^\s@]+\.[^\s@]+$/;
const PHONE_RE = /^\+?[0-9 ()\-.]{6,20}$/;
const VIDEO_HOSTS = new Set([
  'youtube.com',
  'www.youtube.com',
  'm.youtube.com',
  'youtu.be',
  'vimeo.com',
  'www.vimeo.com',
  'player.vimeo.com',
]);

export const isBlank = (value: unknown) =>
  value === undefined ||
  value === null ||
  (typeof value === 'string' && value.trim() === '') ||
  (Array.isArray(value) && value.length === 0);

export function ageOn(birth: Date, today: Date) {
  const hadBirthday =
    today.getMonth() > birth.getMonth() ||
    (today.getMonth() === birth.getMonth() && today.getDate() >= birth.getDate());
  return today.getFullYear() - birth.getFullYear() - (hadBirthday ? 0 : 1);
}

export function checkEmail(value: string) {
  return EMAIL_RE.test(value.trim()) ? null : 'Enter a valid email address.';
}

export function checkPassword(value: string) {
  if (value.length < PASSWORD_MIN_LENGTH) return `Use at least ${PASSWORD_MIN_LENGTH} characters.`;
  if (/^\d+$/.test(value)) return 'Use letters as well as numbers.';
  return null;
}

export function checkBirthDate(value: string) {
  const birth = new Date(`${value}T00:00:00`);
  if (Number.isNaN(birth.getTime())) return 'Enter a valid date of birth.';
  const today = new Date();
  const age = ageOn(birth, today);
  if (birth > today || age > 120) return 'Enter a valid date of birth.';
  if (age < MINIMUM_AGE) return `You must be at least ${MINIMUM_AGE} to register.`;
  return null;
}

export function checkPhone(value: string) {
  return PHONE_RE.test(value.trim()) ? null : 'Enter a valid phone number, e.g. +39 333 123 4567.';
}

/** Same rule as the backend: a full international number, country code included. */
export function normalizeMobile(value: string): string | null {
  let cleaned = value.replace(/[\s().-]/g, '');
  if (cleaned.startsWith('00')) cleaned = `+${cleaned.slice(2)}`;
  return /^\+[1-9]\d{7,14}$/.test(cleaned) ? cleaned : null;
}

export function checkMobile(value: string) {
  return normalizeMobile(value) ? null : 'Enter the full number with country code, e.g. +39 333 123 4567.';
}

export function checkUrl(value: string) {
  try {
    const url = new URL(value.trim());
    return url.protocol === 'https:' || url.protocol === 'http:' ? null : 'Enter a full web address.';
  } catch {
    return 'Enter a full web address, starting with https://';
  }
}

/** An https link to one site; `hosts` are its accepted hostnames. */
function checkSiteUrl(value: string, hosts: string[], site: string) {
  try {
    const url = new URL(value.trim());
    if (url.protocol === 'https:' && hosts.includes(url.hostname)) return null;
  } catch {
    // fall through
  }
  return `Use an https link from ${site}.`;
}

export const checkInstagramUrl = (value: string) =>
  checkSiteUrl(value, ['instagram.com', 'www.instagram.com'], 'Instagram');
export const checkYoutubeUrl = (value: string) =>
  checkSiteUrl(value, ['youtube.com', 'www.youtube.com', 'm.youtube.com', 'youtu.be'], 'YouTube');
export const checkVimeoUrl = (value: string) =>
  checkSiteUrl(value, ['vimeo.com', 'www.vimeo.com', 'player.vimeo.com'], 'Vimeo');

export function checkVideoUrl(value: string) {
  try {
    const url = new URL(value.trim());
    if (url.protocol === 'https:' && VIDEO_HOSTS.has(url.hostname)) return null;
  } catch {
    // fall through
  }
  return 'Use an https link from YouTube or Vimeo.';
}
