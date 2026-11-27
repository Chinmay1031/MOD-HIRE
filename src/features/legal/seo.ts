import { useEffect } from 'react';

function setMeta(selector: string, create: () => HTMLElement, attr: string, value: string | null) {
  let el = document.head.querySelector<HTMLElement>(selector);
  const previous = el?.getAttribute(attr) ?? null;
  if (value === null) {
    el?.remove();
  } else {
    if (!el) {
      el = create();
      document.head.appendChild(el);
    }
    el.setAttribute(attr, value);
  }
  return previous;
}

const meta = (name: string) => () => Object.assign(document.createElement('meta'), { name });

/**
 * Title, description, canonical URL and robots for a legal page. The app is
 * client-rendered, so crawlers that don't run JavaScript won't see these.
 */
export function useDocumentMeta({ title, description, noindex }: { title: string; description: string; noindex?: boolean }) {
  useEffect(() => {
    const before = document.title;
    document.title = title;
    const desc = setMeta('meta[name="description"]', meta('description'), 'content', description);
    const robots = setMeta('meta[name="robots"]', meta('robots'), 'content', noindex ? 'noindex, nofollow' : null);
    const canonical = setMeta(
      'link[rel="canonical"]',
      () => Object.assign(document.createElement('link'), { rel: 'canonical' }),
      'href',
      `${window.location.origin}${window.location.pathname}`,
    );
    return () => {
      document.title = before;
      setMeta('meta[name="description"]', meta('description'), 'content', desc);
      setMeta('meta[name="robots"]', meta('robots'), 'content', robots);
      setMeta('link[rel="canonical"]', () => document.createElement('link'), 'href', canonical);
    };
  }, [title, description, noindex]);
}
