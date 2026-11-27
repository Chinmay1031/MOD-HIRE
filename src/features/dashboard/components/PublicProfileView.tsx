import { BadgeCheck, ExternalLink, Grid3x3, Info, Instagram, Lock, MapPin, Play } from 'lucide-react';
import { useState, type ReactNode } from 'react';
import { countryOptions, DEFAULT_OPTIONS, labelFor } from '@/features/registration/options';
import { instagramOf } from '../instagram';
import type { PublicProfile } from '../types';
import { EmptyState } from './EmptyState';
import { Flag } from './Flag';
import { PhotoGrid } from './PhotoGrid';
import { StarRating } from './StarRating';
import styles from '../Dashboard.module.css';

const MEASUREMENT_LABELS: Record<string, string> = {
  height_cm: 'Height',
  bust_cm: 'Bust',
  waist_cm: 'Waist',
  hips_cm: 'Hips',
  clothing_size: 'Size',
  shoe_size_eu: 'Shoes',
  hair_color: 'Hair',
  eye_color: 'Eyes',
};

const COUNTRIES = countryOptions(DEFAULT_OPTIONS.country_codes);

function measurementValue(key: string, value: string) {
  if (key.endsWith('_cm')) {
    const cm = Number(value);
    if (key === 'height_cm') {
      const inches = Math.round(cm / 2.54);
      return `${Math.round(cm)} cm · ${Math.floor(inches / 12)}′${inches % 12}″`;
    }
    return `${Math.round(cm)} cm · ${Math.round(cm / 2.54)}″`;
  }
  if (key === 'shoe_size_eu') return `EU ${Number(value)}`;
  return value;
}

/**
 * A model profile exactly as clients see it (also used for previews), laid
 * out like the dashboard overview: an Instagram-style header, a compact
 * DETAILS strip, an optional extra section, then the portfolio grid.
 */
export function PublicProfileView({ profile, extraSection }: { profile: PublicProfile; extraSection?: ReactNode }) {
  const [tab, setTab] = useState<'portfolio' | 'exclusive'>('portfolio');
  const agencies = profile.confirmed_agencies;
  const categories = profile.specializations.map((s) =>
    s === 'Other' && profile.other_specialization ? profile.other_specialization : s,
  );
  const place = [profile.city, labelFor(COUNTRIES, profile.country)].filter(Boolean).join(', ');
  const instagram = instagramOf(profile.links);
  const photo = profile.profile_photo;
  const nationalities = [profile.nationality, profile.second_nationality]
    .filter((code, i, all) => code && all.indexOf(code) === i)
    .map((code) => ({ code, name: labelFor(COUNTRIES, code) }));

  // Agencies the model is with: confirmed ones first, then what they told us themselves.
  const selfReported =
    profile.self_reported_agency && !agencies.includes(profile.self_reported_agency) ? profile.self_reported_agency : '';

  // Measurements and work facts in one list; age stays off the public view.
  // Agency sits in the header's right-hand column, nationality as a flag by the name.
  const facts: { label: string; value: ReactNode }[] = [
    ...Object.entries(profile.measurements ?? {}).map(([key, value]) => ({
      label: MEASUREMENT_LABELS[key] ?? key,
      value: measurementValue(key, value),
    })),
    // Photographers.
    ...(profile.years_experience != null
      ? [{ label: 'Experience', value: `${profile.years_experience} ${profile.years_experience === 1 ? 'year' : 'years'}` }]
      : []),
    ...(profile.travel_availability ? [{ label: 'Travel', value: profile.travel_availability }] : []),
    ...(profile.work_locations.length ? [{ label: 'Works in', value: profile.work_locations.join(', ') }] : []),
    ...(profile.languages.length ? [{ label: 'Languages', value: profile.languages.join(', ') }] : []),
    ...(profile.phone
      ? [{ label: 'Phone', value: <a href={`tel:${profile.phone}`}>{profile.phone}</a> }]
      : []),
    ...(profile.email
      ? [{ label: 'Email', value: <a href={`mailto:${profile.email}`}>{profile.email}</a> }]
      : []),
    ...(profile.equipment ? [{ label: 'Equipment', value: profile.equipment }] : []),
  ];
  // The agency column ("Free model" when there's none) is for models.
  const isModel = profile.role === 'model';
  const isVideo = profile.role === 'videomaker';
  const who = isModel ? 'This model' : isVideo ? 'This videographer' : 'This photographer';

  return (
    <article className={styles.ig} aria-labelledby="profile-name">
      <header className={`${styles.igHeader} ${isModel ? styles.igHeaderSide : styles.igHeaderNoStats}`}>
        <div className={styles.igPhoto}>
          {photo ? (
            <img src={photo.url} alt={profile.name} style={{ objectPosition: `${photo.focal_x}% ${photo.focal_y}%` }} />
          ) : (
            <span className={styles.igInitial} aria-hidden="true">
              {profile.name.slice(0, 1)}
            </span>
          )}
        </div>

        <div className={styles.igTop}>
          <h1 id="profile-name" className={styles.igHandle}>
            {profile.username ? `@${profile.username}` : profile.name}
            {nationalities.map((n) => (
              <Flag key={n.code} code={n.code} name={n.name} />
            ))}
          </h1>
        </div>

        {isModel && (
          <ul className={styles.igStats}>
            <li>
              <StarRating value={profile.rating} count={profile.rating_count} />
            </li>
          </ul>
        )}

        <div className={styles.igBioBlock}>
          {profile.username && <p className={styles.igName}>{profile.name}</p>}
          {categories.length > 0 && <p className={styles.igCategory}>{categories.join(' · ')}</p>}
          {profile.experience_level && <p className={styles.igCategory}>{profile.experience_level}</p>}
          {profile.bio && <p className={styles.igBio}>{profile.bio}</p>}
          {place && (
            <p className={styles.igMeta}>
              <MapPin size={14} aria-hidden="true" /> {place}
            </p>
          )}
          {instagram && (
            <a className={styles.igLink} href={instagram.url} target="_blank" rel="noopener noreferrer nofollow">
              <Instagram size={14} aria-hidden="true" /> {instagram.handle ? `@${instagram.handle}` : 'Instagram'}
            </a>
          )}
          {profile.availability_status && (
            <div className={styles.igBadges}>
              <span className={styles.availability} data-state={profile.availability_status}>
                {profile.availability_label}
              </span>
            </div>
          )}
        </div>

        {isModel && (
          <dl className={styles.igSide}>
            <div>
              <dt>Agency</dt>
              {agencies.map((a) => (
                <dd key={a} className={styles.confirmed}>
                  <BadgeCheck size={16} aria-hidden="true" /> {a}
                  <span className={styles.srOnly}> (confirmed)</span>
                </dd>
              ))}
              {selfReported && <dd>{selfReported}</dd>}
              {agencies.length === 0 && !selfReported && <dd>Free model</dd>}
            </div>
          </dl>
        )}
      </header>

      {(facts.length > 0 || profile.links.length > 0) && (
        <section className={styles.igStrip} aria-labelledby="profile-details">
          {/* Photographers' strip goes without the heading. */}
          {isModel ? (
            <h2 id="profile-details" className={styles.igLabel}>
              <Info size={14} aria-hidden="true" /> Details
            </h2>
          ) : (
            <h2 id="profile-details" className={styles.srOnly}>
              Details
            </h2>
          )}
          {facts.length > 0 && (
            <dl className={styles.igFacts}>
              {facts.map((f, i) => (
                <div key={`${f.label}-${i}`}>
                  <dt>{f.label}</dt>
                  <dd>{f.value}</dd>
                </div>
              ))}
            </dl>
          )}
          {profile.links.length > 0 && (
            <ul className={styles.igLinks} aria-label="Links">
              {profile.links.map((l) => (
                <li key={l.url}>
                  <a href={l.url} target="_blank" rel="noopener noreferrer nofollow">
                    {l.label} <ExternalLink size={12} aria-hidden="true" />
                  </a>
                </li>
              ))}
            </ul>
          )}
        </section>
      )}

      {extraSection}

      <section aria-labelledby="profile-portfolio">
        {isModel ? (
          <div className={styles.igTabs}>
            <h2 id="profile-portfolio" className={styles.igLabel} data-active>
              <Grid3x3 size={14} aria-hidden="true" /> Portfolio
            </h2>
          </div>
        ) : (
          // Photographers: Portfolio and Exclusive (premium members) side by side.
          <div className={styles.igTabs} role="tablist" aria-label="Photos">
            <button
              type="button"
              role="tab"
              id="profile-portfolio"
              aria-selected={tab === 'portfolio'}
              aria-controls="profile-photos"
              onClick={() => setTab('portfolio')}
            >
              <Grid3x3 size={14} aria-hidden="true" /> Portfolio
            </button>
            <button
              type="button"
              role="tab"
              id="profile-exclusive"
              aria-selected={tab === 'exclusive'}
              aria-controls="profile-photos"
              onClick={() => setTab('exclusive')}
            >
              <Lock size={14} aria-hidden="true" /> Exclusive
            </button>
          </div>
        )}
        {!isModel && tab === 'exclusive' ? (
          <div id="profile-photos" className={styles.igPanel} role="tabpanel" aria-labelledby="profile-exclusive">
            <ExclusivePanel profile={profile} who={who} />
          </div>
        ) : (
          <div id="profile-photos" className={styles.igPanel} role={isModel ? undefined : 'tabpanel'}>
            {isVideo ? (
              profile.gallery.length > 0 ? (
                <ul className={styles.videoGrid} aria-label={`${profile.name} — portfolio videos`}>
                  {profile.gallery.map((v) => (
                    <li key={v.id}>
                      <video src={v.video_url} poster={v.url} controls preload="none" playsInline />
                      {v.title && <p>{v.title}</p>}
                    </li>
                  ))}
                </ul>
              ) : (
                <EmptyState title="No public videos yet">{who} hasn’t shared portfolio videos publicly.</EmptyState>
              )
            ) : profile.gallery.length > 0 ? (
              <PhotoGrid
                label={`${profile.name} — portfolio`}
                photos={profile.gallery.map((img) => ({
                  ...img,
                  notes: [img.project_credits, img.copyright_notice && `© ${img.copyright_notice}`].filter(Boolean),
                }))}
              />
            ) : (
              <EmptyState title="No public photos yet">{who} hasn’t shared portfolio photos publicly.</EmptyState>
            )}
          </div>
        )}
      </section>
    </article>
  );
}

/** Blurred for everyone; only premium members (not yet available) will see the originals. */
function ExclusivePanel({ profile, who }: { profile: PublicProfile; who: string }) {
  const items = profile.exclusive ?? [];
  if (items.length === 0) {
    return <EmptyState title="No exclusive content yet">{who} hasn’t shared exclusive content.</EmptyState>;
  }
  const noun = profile.role === 'videomaker' ? 'video' : 'photo';
  const label = `${items.length} exclusive ${noun}${items.length === 1 ? '' : 's'}`;
  return (
    <div className={styles.exclusive}>
      <ul className={styles.exclusiveGrid} aria-label={`${label}, blurred`}>
        {items.map((img) => (
          <li key={img.id}>
            <img src={img.url} alt="" loading="lazy" />
            {img.is_video && <Play className={styles.exclusivePlay} size={22} aria-hidden="true" />}
          </li>
        ))}
      </ul>
      <div className={styles.exclusiveLock}>
        <Lock size={20} aria-hidden="true" />
        <p>
          <strong>{label}</strong>
          <span>Unlock with a premium membership — coming soon.</span>
        </p>
      </div>
    </div>
  );
}
