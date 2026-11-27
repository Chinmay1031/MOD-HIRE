import {
  bioField,
  languagesField,
  locationFields,
  measurementFields,
  showMobileField,
  specializationFields,
  videoSocialFields,
  workFields,
  yearsField,
  type FieldDef,
  type Section,
} from '@/features/registration/flows';

/**
 * Dashboard sections, described with the same field definitions as
 * registration so labels, validation and unit conversion stay identical.
 * `target: 'account'` here means the user's own fields (names) in the draft save.
 */

export const publicIdentityFields: FieldDef[] = [
  {
    kind: 'text',
    name: 'display_name',
    target: 'account',
    label: 'Professional name (optional)',
    maxLength: 120,
    help: 'Shown to clients. Leave empty to use your first name.',
    wide: true,
  },
  {
    kind: 'text',
    name: 'username',
    target: 'profile',
    label: 'Username (optional)',
    maxLength: 31,
    placeholder: '@yourname',
    autoComplete: 'off',
    help: 'Your public handle, like on Instagram: 3–30 letters, numbers, dots or underscores.',
    check: (value) => {
      const handle = value.trim().replace(/^@/, '').toLowerCase();
      if (!handle) return null;
      if (!/^[a-z0-9_][a-z0-9._]{2,29}$/.test(handle) || handle.includes('..') || handle.endsWith('.')) {
        return 'Use 3–30 letters, numbers, dots or underscores (no dot at the start or end).';
      }
      return null;
    },
  },
  ...locationFields,
  languagesField,
  bioField('Biography'),
];

export const privateIdentityFields: FieldDef[] = [
  { kind: 'text', name: 'first_name', target: 'account', required: true, label: 'First name', autoComplete: 'given-name', maxLength: 150 },
  { kind: 'text', name: 'last_name', target: 'account', required: true, label: 'Last name', autoComplete: 'family-name', maxLength: 150 },
];

export const contactSections: Section[] = [
  {
    title: 'Contact & personal details',
    description: 'Each item is private unless you switch it on.',
    fields: [
      showMobileField,
      { kind: 'country', name: 'nationality', target: 'profile', label: 'Nationality (optional)' },
      {
        kind: 'country',
        name: 'second_nationality',
        target: 'profile',
        label: 'Second nationality (optional)',
        help: 'Only if you hold dual nationality.',
        showIf: (values) => Boolean(values.nationality) || Boolean(values.second_nationality),
      },
      {
        kind: 'checkbox',
        name: 'show_nationality',
        target: 'profile',
        label: 'Show my nationality on my public profile',
        help: 'Applies to both nationalities.',
      },
    ],
  },
];

export { measurementFields };

export const measurementsVisibilityField: FieldDef = {
  kind: 'checkbox',
  name: 'is_public',
  target: 'measurements',
  label: 'Show my measurements on my public profile',
  help: 'You can still hide individual measurements below.',
};

export const careerSections: Section[] = [
  { title: 'Modeling categories', fields: specializationFields },
  {
    title: 'Experience & availability',
    fields: [
      { kind: 'select', name: 'experience_level', target: 'profile', options: 'experience_levels', label: 'Experience level' },
      { kind: 'select', name: 'availability_status', target: 'profile', options: 'availability_status', label: 'Availability' },
      ...workFields,
    ],
  },
  {
    title: 'Agency',
    fields: [
      {
        kind: 'text',
        name: 'agency_affiliation',
        target: 'profile',
        label: 'Current agency (optional)',
        maxLength: 150,
        wide: true,
        help: 'Shown as text you entered. Agencies that invited you and you accepted are shown as confirmed.',
      },
    ],
  },
];

// ---------- Photographer (everything is edited on the Overview) ----------

// Photographers are contacted by email; their phone number stays private.
const showEmailField: FieldDef = {
  kind: 'checkbox',
  name: 'show_email',
  target: 'profile',
  label: 'Show my email address on my public profile',
};

export const photographerContactFields: FieldDef[] = [...locationFields, languagesField, showEmailField];

export const photographerWorkSections: Section[] = [
  { title: 'Specializations', fields: specializationFields },
  {
    title: 'Experience',
    fields: [yearsField, ...workFields],
  },
  {
    title: 'About your work',
    fields: [
      bioField(),
      { kind: 'textarea', name: 'equipment', target: 'profile', label: 'Equipment (optional)', maxLength: 1000, wide: true },
    ],
  },
];

// ---------- Videographer (same Overview; equipment worded for video work) ----------

export const videographerWorkSections: Section[] = [
  { title: 'Specializations', fields: specializationFields },
  { title: 'Experience', fields: [yearsField, ...workFields] },
  {
    title: 'About your work',
    fields: [
      bioField(),
      {
        kind: 'textarea',
        name: 'equipment',
        target: 'profile',
        label: 'Equipment & production capabilities (optional)',
        maxLength: 1000,
        wide: true,
      },
    ],
  },
  { title: 'Instagram, YouTube & Vimeo', fields: videoSocialFields },
];

/** Every editable draft field, for loading values and building saves. */
export const ALL_DRAFT_FIELDS: FieldDef[] = [
  ...publicIdentityFields,
  ...privateIdentityFields,
  ...contactSections.flatMap((s) => s.fields),
  ...measurementFields,
  measurementsVisibilityField,
  ...careerSections.flatMap((s) => s.fields),
  ...photographerWorkSections.flatMap((s) => s.fields),
  ...videoSocialFields,
];
