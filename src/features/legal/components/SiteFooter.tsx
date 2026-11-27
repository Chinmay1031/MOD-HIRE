import { Link } from 'react-router-dom';
import { legalPath, PATHS } from '@/routes/paths';
import styles from '../Legal.module.css';

const LINKS = [
  { to: PATHS.legal, label: 'Legal Center' },
  { to: legalPath('terms'), label: 'Terms of Service' },
  { to: legalPath('privacy'), label: 'Privacy Policy' },
  { to: legalPath('cookies'), label: 'Cookie Policy' },
];

/** Site-wide footer with the legal links. `tone` follows the page background. */
export function SiteFooter({ tone = 'dark' }: { tone?: 'dark' | 'light' }) {
  return (
    <footer className={styles.siteFooter} data-tone={tone}>
      <nav aria-label="Legal documents">
        <ul>
          {LINKS.map((link) => (
            <li key={link.to}>
              <Link to={link.to}>{link.label}</Link>
            </li>
          ))}
        </ul>
      </nav>
      <p>© {new Date().getFullYear()} HIRE.MOD</p>
    </footer>
  );
}
