import { ArrowLeft, Loader2, Search, X } from 'lucide-react';
import { useEffect, useMemo, useState } from 'react';
import { Link, useParams, useSearchParams } from 'react-router-dom';
import { ApiError } from '@/features/registration/api';
import { legalApi } from '@/features/legal/api';
import { formatLegalDate } from '@/features/legal/format';
import { MISSING_MARKER, matches, parseMarkdown, renderInline, stripInline, toSections, type Block } from '@/features/legal/markdown';
import { useDocumentMeta } from '@/features/legal/seo';
import { isLegalSlug } from '@/features/legal/types';
import { useLoad } from '@/features/community/useLoad';
import { PATHS } from '@/routes/paths';
import styles from '@/features/legal/Legal.module.css';

/**
 * /legal/:slug — one document: sticky table of contents, in-document search,
 * version and date. Staff can add ?preview=draft to preview the latest draft
 * (the server refuses everyone else).
 */
export function LegalDocumentPage() {
  const { slug = '' } = useParams<{ slug: string }>();
  const [params] = useSearchParams();
  const preview = params.get('preview') === 'draft';
  const valid = isLegalSlug(slug);
  const doc = useLoad(
    () => (valid ? legalApi.document(slug, preview) : Promise.reject(new ApiError('Not found', 404))),
    [slug, preview],
  );
  const [query, setQuery] = useState('');
  const [active, setActive] = useState<string | null>(null);

  const sections = useMemo(() => (doc.data ? toSections(parseMarkdown(doc.data.body)) : []), [doc.data]);
  const q = query.trim();
  const shown = q ? sections.filter((s) => matches(s.text, q)) : sections;

  useDocumentMeta({
    title: doc.data ? `${doc.data.title} · HIRE.MOD` : 'Legal Center · HIRE.MOD',
    description: doc.data?.summary || (doc.data ? `HIRE.MOD ${doc.data.title}.` : 'HIRE.MOD legal document.'),
    noindex: !doc.data || doc.data.preview,
  });

  // Highlights the article being read in the table of contents.
  useEffect(() => {
    const headings = document.querySelectorAll<HTMLElement>('[data-article]');
    if (!headings.length || !('IntersectionObserver' in window)) return;
    const observer = new IntersectionObserver(
      (entries) => {
        const visible = entries.filter((e) => e.isIntersecting).sort((a, b) => a.boundingClientRect.top - b.boundingClientRect.top);
        if (visible[0]) setActive(visible[0].target.id);
      },
      { rootMargin: '0px 0px -70% 0px' },
    );
    headings.forEach((h) => observer.observe(h));
    return () => observer.disconnect();
  }, [shown]);

  const back = (
    <Link to={PATHS.legal} className={styles.back}>
      <ArrowLeft size={16} aria-hidden="true" /> Legal Center
    </Link>
  );

  if (doc.status === 404) {
    return (
      <div className={styles.single}>
        {back}
        <h1 className={styles.title}>Document under review</h1>
        <p className={styles.lead}>
          {preview
            ? 'No draft is available, or you don’t have permission to see it.'
            : 'This document has not been approved for publication yet.'}
        </p>
      </div>
    );
  }
  if (doc.error) {
    return (
      <div className={styles.single}>
        {back}
        <p className={styles.notice} role="alert">
          Could not load the document.{' '}
          <button type="button" className={styles.textButton} onClick={doc.retry}>
            Try again
          </button>
        </p>
      </div>
    );
  }
  if (!doc.data) {
    return (
      <p className={styles.loading} role="status">
        <Loader2 size={18} className={styles.spin} aria-hidden="true" /> Loading…
      </p>
    );
  }
  const d = doc.data;
  const date = d.preview ? d.updated_at : d.effective_at;

  return (
    <div className={styles.docLayout}>
      <aside className={styles.toc} aria-label="Contents">
        {back}
        <label className={styles.search}>
          <Search size={16} aria-hidden="true" />
          <span className={styles.srOnly}>Search this document</span>
          <input type="search" value={query} onChange={(e) => setQuery(e.target.value)} placeholder="Search this document" />
          {query && (
            <button type="button" onClick={() => setQuery('')} aria-label="Clear search">
              <X size={14} aria-hidden="true" />
            </button>
          )}
        </label>
        {q && (
          <p className={styles.searchCount} aria-live="polite">
            {shown.length === 0 ? 'No results' : `${shown.length} ${shown.length === 1 ? 'section' : 'sections'}`}
          </p>
        )}
        <nav aria-label="Table of contents">
          <p className={styles.tocTitle}>Contents</p>
          <ol>
            {shown
              .filter((s) => s.heading)
              .map((s) => (
                <li key={s.heading!.id}>
                  <a href={`#${s.heading!.id}`} aria-current={active === s.heading!.id ? 'location' : undefined}>
                    {stripInline(s.heading!.text)}
                  </a>
                  {s.subheadings.length > 0 && (
                    <ol>
                      {s.subheadings.map((h) => (
                        <li key={h.id}>
                          <a href={`#${h.id}`}>{stripInline(h.text)}</a>
                        </li>
                      ))}
                    </ol>
                  )}
                </li>
              ))}
          </ol>
        </nav>
      </aside>

      <article className={styles.doc} aria-labelledby="legal-title">
        {d.preview && (
          <p className={styles.previewBanner} role="note">
            Draft preview — not published and not valid until approved.
          </p>
        )}
        <header className={styles.docHead}>
          <h1 id="legal-title" className={styles.title}>
            {d.title}
          </h1>
          <p className={styles.docInfo}>
            <span>Version {d.version}</span>
            {date && (
              <span>
                {d.preview ? 'Last edited' : 'Last updated'}: <time dateTime={date}>{formatLegalDate(date)}</time>
              </span>
            )}
          </p>
        </header>

        {shown.length === 0 ? (
          <p className={styles.lead}>No section contains “{q}”.</p>
        ) : (
          shown.map((section, i) => (
            <section key={section.heading?.id ?? `intro-${i}`} className={styles.section}>
              {section.heading && <BlockView block={section.heading} query={q} />}
              {section.blocks.map((block, j) => (
                <BlockView key={j} block={block} query={q} />
              ))}
            </section>
          ))
        )}
      </article>
    </div>
  );
}

function BlockView({ block, query }: { block: Block; query: string }) {
  switch (block.type) {
    case 'heading': {
      const Tag = `h${block.level}` as 'h2' | 'h3' | 'h4';
      const missing = block.text.includes(MISSING_MARKER);
      return (
        <Tag id={block.id} data-article={block.level === 2 || undefined} data-missing={missing || undefined} className={styles[`h${block.level}`]}>
          {renderInline(block.text, query)}
        </Tag>
      );
    }
    case 'paragraph':
      return <p data-missing={block.text.includes(MISSING_MARKER) || undefined}>{renderInline(block.text, query)}</p>;
    case 'list': {
      const List = block.ordered ? 'ol' : 'ul';
      return (
        <List>
          {block.items.map((item, i) => (
            <li key={i}>{renderInline(item, query)}</li>
          ))}
        </List>
      );
    }
    case 'quote':
      return <blockquote>{renderInline(block.text, query)}</blockquote>;
    case 'rule':
      return <hr />;
  }
}
