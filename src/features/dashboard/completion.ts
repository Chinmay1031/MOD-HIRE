import type { FormValues, MediaItem } from '@/features/registration/types';
import { isBlank } from '@/features/registration/validation';

interface Check {
  label: string;
  /** Dashboard section where it's fixed. */
  section: 'profile' | 'measurements' | 'portfolio' | 'career';
  done: boolean;
}

/** What makes a profile complete, in the order a model would usually fill it in. */
export function completionChecks(values: FormValues, media: MediaItem[]): Check[] {
  const has = (name: string) => !isBlank(values[name]);
  const publicPortfolio = media.filter((m) => m.kind === 'portfolio' && m.is_public).length;
  return [
    { label: 'Profile photo', section: 'profile', done: media.some((m) => m.kind === 'profile') },
    { label: 'Cover image', section: 'profile', done: media.some((m) => m.kind === 'cover') },
    { label: 'Location', section: 'profile', done: has('country') && has('city') },
    { label: 'Languages', section: 'profile', done: has('languages') },
    { label: 'Biography', section: 'profile', done: has('bio') },
    { label: 'Height', section: 'measurements', done: has('height_cm') },
    { label: 'Bust, waist and hips', section: 'measurements', done: has('bust_cm') && has('waist_cm') && has('hips_cm') },
    { label: 'Sizes and colouring', section: 'measurements', done: has('clothing_size') && has('shoe_size_eu') && has('hair_color') && has('eye_color') },
    { label: 'At least 3 public portfolio photos', section: 'portfolio', done: publicPortfolio >= 3 },
    { label: 'Modeling categories', section: 'career', done: has('specializations') },
    { label: 'Experience level', section: 'career', done: has('experience_level') },
    { label: 'Availability', section: 'career', done: has('availability_status') },
  ];
}

export function completionPercent(checks: Check[]) {
  return Math.round((checks.filter((c) => c.done).length / checks.length) * 100);
}
