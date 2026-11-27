import type { ProfileLink } from './types';

/** The first professional link that points at Instagram, with its handle. */
export function instagramOf(links: ProfileLink[]) {
  for (const link of links) {
    let url: URL;
    try {
      url = new URL(link.url);
    } catch {
      continue;
    }
    if (!/(^|\.)instagram\.com$/i.test(url.hostname)) continue;
    const handle = url.pathname.split('/').filter(Boolean)[0] ?? '';
    return { url: url.href, handle };
  }
  return null;
}
