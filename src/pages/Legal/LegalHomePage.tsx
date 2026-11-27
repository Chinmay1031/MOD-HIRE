import { ArrowRight, Loader2 } from 'lucide-react';
import { Link } from 'react-router-dom';
import { legalApi } from '@/features/legal/api';
import { formatLegalDate } from '@/features/legal/format';
import { useDocumentMeta } from '@/features/legal/seo';
import { useLoad } from '@/features/community/useLoad';
import { legalPath } from '@/routes/paths';
import styles from '@/features/legal/Legal.module.css';

/** /legal — every Legal Center document, with its published version or review status. */
export function LegalHomePage() {
  useDocumentMeta({
    title: 'Legal Center · HIRE.MOD',
    description: 'HIRE.MOD terms, privacy, cookies, image rights and content rules.',
  });
  const docs = useLoad(() => legalApi.documents(), []);

  return (
    <div className={styles.home}>
      <header className={styles.homeHead}>
        <p className={styles.kicker}>HIRE.MOD</p>
        <h1 className={styles.title}>Legal Center</h1>
        <p className={styles.lead}>The legal documents that govern the use of the platform.</p>
      </header>

      {docs.error ? (
        <p className={styles.notice} role="alert">
          Could not load the documents.{' '}
          <button type="button" className={styles.textButton} onClick={docs.retry}>
            Try again
          </button>
        </p>
      ) : !docs.data ? (
        <p className={styles.loading} role="status">
          <Loader2 size={18} className={styles.spin} aria-hidden="true" /> Loading…
        </p>
      ) : (
        <ol className={styles.docList}>
          {docs.data.documents.map((doc, i) => (
            <li key={doc.slug}>
              <Link to={legalPath(doc.slug)} className={styles.docCard}>
                <span className={styles.docNumber} aria-hidden="true">
                  {String(i + 1).padStart(2, '0')}
                </span>
                <span className={styles.docText}>
                  <span className={styles.docTitle}>{doc.title}</span>
                  {doc.summary && <span className={styles.docSummary}>{doc.summary}</span>}
                  <span className={styles.docMeta} data-state={doc.published ? 'published' : 'review'}>
                    {doc.published && doc.version && doc.effective_at
                      ? `Version ${doc.version} · in force since ${formatLegalDate(doc.effective_at)}`
                      : 'Under review — not yet published'}
                  </span>
                </span>
                <ArrowRight size={18} aria-hidden="true" className={styles.docArrow} />
              </Link>
            </li>
          ))}
        </ol>
      )}
    </div>
  );
}
