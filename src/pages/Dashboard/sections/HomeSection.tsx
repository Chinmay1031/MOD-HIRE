import {
  Briefcase,
  Camera,
  ExternalLink,
  Eye,
  Grid3x3,
  ImagePlus,
  Images,
  Instagram,
  MapPin,
  Ruler,
  ShieldCheck,
  SquareUserRound,
  UserRound,
} from 'lucide-react';
import { useState } from 'react';
import { Link } from 'react-router-dom';
import { EmptyState } from '@/features/dashboard/components/EmptyState';
import { PhotoGrid } from '@/features/dashboard/components/PhotoGrid';
import { StarRating } from '@/features/dashboard/components/StarRating';
import { instagramOf } from '@/features/dashboard/instagram';
import type { ProfileLink } from '@/features/dashboard/types';
import { useDashboard } from '@/features/dashboard/useDashboard';
import { countryOptions, DEFAULT_OPTIONS, labelFor } from '@/features/registration/options';
import type { MediaItem } from '@/features/registration/types';
import { dashboardPath, publicModelPath } from '@/routes/paths';
import styles from '@/features/dashboard/Dashboard.module.css';

const COUNTRIES = countryOptions(DEFAULT_OPTIONS.country_codes);

/** Shortcuts shown like Instagram story highlights. */
const HIGHLIGHTS = [
  { section: 'profile', label: 'Profile', Icon: UserRound },
  { section: 'measurements', label: 'Sizes', Icon: Ruler },
  { section: 'portfolio', label: 'Portfolio', Icon: Images },
  { section: 'career', label: 'Career', Icon: Briefcase },
  { section: 'account', label: 'Privacy', Icon: ShieldCheck },
  { section: 'preview', label: 'Preview', Icon: Eye },
] as const;

type Tab = 'portfolio' | 'digitals';

function ageFrom(dateOfBirth: string | null) {
  if (!dateOfBirth) return null;
  const birth = new Date(`${dateOfBirth}T00:00:00`);
  const today = new Date();
  const beforeBirthday =
    today.getMonth() < birth.getMonth() || (today.getMonth() === birth.getMonth() && today.getDate() < birth.getDate());
  return today.getFullYear() - birth.getFullYear() - (beforeBirthday ? 1 : 0);
}

/** Main image first, otherwise the model's own order. */
const ordered = (items: MediaItem[]) =>
  [...items].sort((a, b) => Number(b.is_main) - Number(a.is_main) || a.position - b.position);

const toGrid = (m: MediaItem) => ({ ...m, isMain: m.is_main, isPrivate: !m.is_public });

/** The model's profile as they're building it, laid out like an Instagram profile. */
export function HomeSection() {
  const { state, values, options, setVisible } = useDashboard();
  const [toggling, setToggling] = useState(false);
  const [tab, setTab] = useState<Tab>('portfolio');
  if (!state) return null;

  const { account, draft } = state;
  const pub = state.publication;
  const text = (name: string) => (typeof values[name] === 'string' ? (values[name] as string).trim() : '');

  const photo = draft.media.find((m) => m.kind === 'profile') ?? null;
  const fullName = [text('first_name'), text('last_name')].filter(Boolean).join(' ') || account.first_name;
  const professional = text('display_name');
  const username = text('username').replace(/^@/, '').toLowerCase();
  const availability = text('availability_status');
  const bio = text('bio');
  const instagram = instagramOf(Array.isArray(values.links) ? (values.links as ProfileLink[]) : []);
  const place = [text('city'), labelFor(COUNTRIES, values.country)].filter(Boolean).join(', ');
  const age = ageFrom(account.date_of_birth);
  const categories = (Array.isArray(values.specializations) ? (values.specializations as string[]) : []).map((slug) =>
    slug === 'other' && text('other_specialization')
      ? text('other_specialization')
      : labelFor(options.specializations ?? [], slug) || slug,
  );

  const portfolio = ordered(draft.media.filter((m) => m.kind === 'portfolio'));
  const digitals = ordered(draft.media.filter((m) => m.kind === 'headshot' || m.kind === 'full_body'));
  const shown = tab === 'portfolio' ? portfolio : digitals;

  let publication = 'Not published yet';
  if (pub.is_published) publication = pub.has_unpublished_changes ? 'Published · changes not live yet' : 'Published';
  else if (pub.has_published_version) publication = 'Hidden from clients';

  async function toggleVisible() {
    setToggling(true);
    try {
      await setVisible(!pub.is_published);
    } finally {
      setToggling(false);
    }
  }

  return (
    <div className={styles.stack}>
      <article className={styles.ig} aria-labelledby="ig-name">
        <header className={styles.igHeader}>
          <div className={styles.igPhoto}>
            {photo ? (
              <img src={photo.url} alt={fullName} style={{ objectPosition: `${photo.focal_x}% ${photo.focal_y}%` }} />
            ) : (
              <Link to={dashboardPath('profile')} className={styles.addPhoto}>
                <ImagePlus size={22} aria-hidden="true" />
                <span>Add photo</span>
              </Link>
            )}
          </div>

          <div className={styles.igTop}>
            <h1 id="ig-name" className={styles.igHandle}>
              {username ? `@${username}` : fullName}
            </h1>
            <div className={styles.igActions}>
              <Link className={styles.igButton} to={dashboardPath('profile')}>
                Edit profile
              </Link>
              {pub.is_published ? (
                <a className={styles.igButton} href={publicModelPath(account.id)} target="_blank" rel="noreferrer">
                  View public <ExternalLink size={14} aria-hidden="true" />
                </a>
              ) : (
                <Link className={styles.igButton} to={dashboardPath('preview')}>
                  Preview
                </Link>
              )}
              {pub.has_published_version && (
                <button type="button" className={styles.igButton} onClick={toggleVisible} disabled={toggling}>
                  {pub.is_published ? 'Hide' : 'Show'}
                </button>
              )}
            </div>
          </div>

          <ul className={styles.igStats}>
            <li>
              <strong>{age ?? '—'}</strong> years old
            </li>
            <li>
              {/* Reviews aren't built yet: always empty for now. */}
              <StarRating value={null} count={0} />
            </li>
          </ul>

          <div className={styles.igBioBlock}>
            {username && <p className={styles.igName}>{fullName}</p>}
            {categories.length > 0 && <p className={styles.igCategory}>{categories.join(' · ')}</p>}
            {bio && <p className={styles.igBio}>{bio}</p>}
            {place && (
              <p className={styles.igMeta}>
                <MapPin size={14} aria-hidden="true" /> {place}
              </p>
            )}
            {instagram ? (
              <a className={styles.igLink} href={instagram.url} target="_blank" rel="noopener noreferrer">
                <Instagram size={14} aria-hidden="true" /> {instagram.handle ? `@${instagram.handle}` : 'Instagram'}
              </a>
            ) : (
              <Link to={dashboardPath('career')} className={styles.igAdd}>
                + Add your Instagram
              </Link>
            )}
            {professional && professional !== fullName && (
              <p className={styles.small}>Shown to clients as “{professional}”</p>
            )}
            <div className={styles.igBadges}>
              {availability && (
                <span className={styles.availability} data-state={availability}>
                  {labelFor(options.availability_status ?? [], availability)}
                </span>
              )}
              <span className={styles.pubState} data-state={pub.is_published ? 'ok' : 'pending'}>
                {publication}
              </span>
            </div>
          </div>
        </header>

        <nav className={styles.igHighlights} aria-label="Edit your profile">
          <ul>
            {HIGHLIGHTS.map(({ section, label, Icon }) => (
              <li key={section}>
                <Link to={dashboardPath(section)} className={styles.igHighlight}>
                  <span className={styles.igHighlightRing}>
                    <Icon size={22} aria-hidden="true" />
                  </span>
                  <span>{label}</span>
                </Link>
              </li>
            ))}
          </ul>
        </nav>

        <div className={styles.igTabs} role="tablist" aria-label="Photos">
          <button
            type="button"
            role="tab"
            id="ig-tab-portfolio"
            aria-controls="ig-panel"
            aria-selected={tab === 'portfolio'}
            onClick={() => setTab('portfolio')}
          >
            <Grid3x3 size={14} aria-hidden="true" /> Portfolio
          </button>
          <button
            type="button"
            role="tab"
            id="ig-tab-digitals"
            aria-controls="ig-panel"
            aria-selected={tab === 'digitals'}
            onClick={() => setTab('digitals')}
          >
            <SquareUserRound size={14} aria-hidden="true" /> Digitals
          </button>
        </div>

        <div id="ig-panel" role="tabpanel" aria-labelledby={`ig-tab-${tab}`} className={styles.igPanel}>
          {shown.length > 0 ? (
            <PhotoGrid key={tab} photos={shown.map(toGrid)} label={tab === 'portfolio' ? 'Portfolio photos' : 'Digitals'} />
          ) : (
            <EmptyState
              icon={<Camera size={22} aria-hidden="true" />}
              title={tab === 'portfolio' ? 'Share your first photos' : 'Add your digitals'}
              action={
                <Link to={dashboardPath('portfolio')} className={styles.primaryButton}>
                  Upload photos
                </Link>
              }
            >
              {tab === 'portfolio'
                ? 'Three or more strong images make a good start.'
                : 'A headshot and a full-body shot in natural light — agencies ask for them first.'}
            </EmptyState>
          )}
        </div>
      </article>
    </div>
  );
}
