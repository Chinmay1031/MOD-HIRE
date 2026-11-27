import type { RegistrationRole } from '@/types/user';
import type { FormValues, MediaKind, RegistrationOptions } from './types';
import {
  checkBirthDate,
  checkEmail,
  checkMobile,
  checkPassword,
  checkPhone,
  checkUrl,
  checkInstagramUrl,
  checkVimeoUrl,
  checkYoutubeUrl,
} from './validation';

/**
 * Every registration flow, described as data. One renderer (StepForm), one
 * validator (validateStep) and one payload builder (buildStepPayload) work for
 * all roles, so a new field is a line here plus the matching backend field.
 *
 * Field names match the API. `target` says where a value is sent:
 *   account       POST /registration/account/ (only when the account is created)
 *   profile       PATCH /registration/step/ → profile
 *   measurements  PATCH /registration/step/ → measurements (models only)
 *   local         never sent (e.g. password confirmation)
 */

export type OptionKey =
  | Exclude<keyof RegistrationOptions, 'specializations' | 'country_codes'>
  | 'specializations'
  | 'countries'
  | 'client_types';

type Target = 'account' | 'profile' | 'measurements' | 'local';
type Text = string | ((values: FormValues) => string);

interface FieldBase {
  name: string;
  label: Text;
  target: Target;
  required?: boolean | ((values: FormValues) => boolean);
  help?: Text;
  /** Takes the full row width on desktop. */
  wide?: boolean;
  showIf?: (values: FormValues) => boolean;
  check?: (value: string, values: FormValues) => string | null;
}

export type FieldDef = FieldBase &
  (
    | {
        kind: 'text' | 'email' | 'tel' | 'url' | 'password' | 'date' | 'textarea';
        autoComplete?: string;
        maxLength?: number;
        placeholder?: string;
      }
    | { kind: 'select' | 'multiselect' | 'chips' | 'cards'; options: OptionKey }
    | { kind: 'country' }
    | { kind: 'tags'; max: number; placeholder?: string }
    | { kind: 'number'; min: number; max: number; suffix?: string }
    | { kind: 'length'; min: number; max: number }
    | { kind: 'height' }
    | { kind: 'shoe' }
    | { kind: 'checkbox' }
  );

export interface Section {
  title?: string;
  description?: string;
  fields: FieldDef[];
}

export interface MediaSlot {
  kind: MediaKind;
  label: string;
  help: string;
  multiple: boolean;
  /** Per-image description, copyright and credits fields. */
  withCredits?: boolean;
  /** Videographers' portfolio: video clips (30 s at most) instead of images. */
  video?: boolean;
}

export type StepKey =
  | 'client-type'
  | 'account'
  | 'verify-phone'
  | 'details'
  | 'measurements'
  | 'professional'
  | 'portfolio'
  | 'talent'
  | 'review';

export interface Step {
  key: StepKey;
  /** Short name for the progress bar. */
  short: string;
  title: Text;
  intro?: Text;
  sections?: Section[];
  media?: MediaSlot[];
  videos?: boolean;
  optional?: boolean;
}

export interface Flow {
  role: RegistrationRole;
  /** Shown above the steps, e.g. "Model registration". */
  name: string;
  steps: Step[];
}

// ---------- Shared pieces ----------

const isCompany = (v: FormValues) => v.client_type === 'company';
const hasOther = (v: FormValues) => Array.isArray(v.specializations) && v.specializations.includes('other');

const consentSection: Section = {
  title: 'Agreements',
  fields: [
    {
      kind: 'checkbox',
      name: 'accept_terms',
      target: 'account',
      required: true,
      label: 'I accept the HIRE.MOD Terms of Service.',
    },
    {
      kind: 'checkbox',
      name: 'accept_privacy',
      target: 'account',
      required: true,
      label: 'I have read the Privacy Policy and understand how my data is used.',
    },
    {
      kind: 'checkbox',
      name: 'marketing_opt_in',
      target: 'account',
      label: 'Send me news, casting highlights and offers from HIRE.MOD (optional).',
    },
  ],
};

const passwordFields: FieldDef[] = [
  {
    kind: 'password',
    name: 'password',
    target: 'account',
    required: true,
    label: 'Password',
    autoComplete: 'new-password',
    help: 'At least 10 characters. Avoid common passwords and your name.',
    check: checkPassword,
  },
  {
    kind: 'password',
    name: 'password_confirm',
    target: 'local',
    required: true,
    label: 'Confirm password',
    autoComplete: 'new-password',
    check: (value, values) => (value === values.password ? null : 'The passwords do not match.'),
  },
];

const nameFields: FieldDef[] = [
  { kind: 'text', name: 'first_name', target: 'account', required: true, label: 'First name', autoComplete: 'given-name', maxLength: 150 },
  { kind: 'text', name: 'last_name', target: 'account', required: true, label: 'Last name', autoComplete: 'family-name', maxLength: 150 },
];

const emailField = (label = 'Email address'): FieldDef => ({
  kind: 'email',
  name: 'email',
  target: 'account',
  required: true,
  label,
  autoComplete: 'email',
  wide: true,
  check: checkEmail,
});

const birthDateField: FieldDef = {
  kind: 'date',
  name: 'date_of_birth',
  target: 'account',
  required: true,
  label: 'Date of birth',
  autoComplete: 'bday',
  help: 'You must be 18 or older. Never shown on your public profile.',
  check: checkBirthDate,
};

const professionalNameField = (label: string): FieldDef => ({
  kind: 'text',
  name: 'display_name',
  target: 'account',
  label: `${label} (optional)`,
  maxLength: 120,
  help: 'The name shown on your public profile, if different from your own.',
});

/** Right after creating the account, this number or the email is verified by code. */
const mobileField: FieldDef = {
  kind: 'tel',
  name: 'phone',
  target: 'account',
  required: true,
  label: 'Mobile number',
  autoComplete: 'tel',
  placeholder: '+39 333 123 4567',
  help: 'Include the country code. You can verify it with a 6-digit code by text message, or verify your email instead. Never shown publicly unless you choose to.',
  check: checkMobile,
};

function creativeAccountStep(professionalName: string, { withMobile = false } = {}): Step {
  return {
    key: 'account',
    short: 'Account',
    title: 'Create your account',
    intro: 'Only what we need to open your account. Professional details come next.',
    sections: [
      {
        fields: [
          ...nameFields,
          professionalNameField(professionalName),
          birthDateField,
          emailField(),
          ...(withMobile ? [mobileField] : []),
          ...passwordFields,
        ],
      },
      consentSection,
    ],
  };
}

/** The account's mobile number is the profile's contact number; this only controls visibility. */
export const showMobileField: FieldDef = {
  kind: 'checkbox',
  name: 'show_phone',
  target: 'profile',
  label: 'Show my mobile number on my public profile',
};

const verifyPhoneStep: Step = {
  key: 'verify-phone',
  short: 'Verify',
  title: 'Verify your account',
};

const phoneFields = (label = 'Phone number (optional)'): FieldDef[] => [
  { kind: 'tel', name: 'phone', target: 'profile', label, autoComplete: 'tel', check: checkPhone },
  { kind: 'checkbox', name: 'show_phone', target: 'profile', label: 'Show this number on my public profile' },
];

export const locationFields: FieldDef[] = [
  { kind: 'country', name: 'country', target: 'profile', required: true, label: 'Country' },
  { kind: 'text', name: 'city', target: 'profile', required: true, label: 'City', autoComplete: 'address-level2', maxLength: 100 },
];

export const languagesField: FieldDef = {
  kind: 'tags',
  name: 'languages',
  target: 'profile',
  label: 'Languages spoken',
  max: 10,
  placeholder: 'Type a language and press Enter',
  wide: true,
};

export const specializationFields: FieldDef[] = [
  {
    kind: 'chips',
    name: 'specializations',
    target: 'profile',
    options: 'specializations',
    required: true,
    label: 'Specializations',
    help: 'Choose all that apply.',
    wide: true,
  },
  {
    kind: 'text',
    name: 'other_specialization',
    target: 'profile',
    label: 'Other specialization',
    maxLength: 100,
    showIf: hasOther,
    wide: true,
  },
];

export const bioField = (label = 'Professional biography'): FieldDef => ({
  kind: 'textarea',
  name: 'bio',
  target: 'profile',
  label: `${label} (optional)`,
  maxLength: 2000,
  wide: true,
});

/** Stored in centimetres and EU shoe sizes; the inputs convert units. */
export const measurementFields: FieldDef[] = [
  { kind: 'height', name: 'height_cm', target: 'measurements', label: 'Height' },
  { kind: 'length', name: 'bust_cm', target: 'measurements', label: 'Bust / chest', min: 60, max: 160 },
  { kind: 'length', name: 'waist_cm', target: 'measurements', label: 'Waist', min: 40, max: 150 },
  { kind: 'length', name: 'hips_cm', target: 'measurements', label: 'Hips', min: 60, max: 170 },
  { kind: 'select', name: 'clothing_size', target: 'measurements', options: 'clothing_sizes', label: 'Clothing size' },
  { kind: 'shoe', name: 'shoe_size_eu', target: 'measurements', label: 'Shoe size' },
  { kind: 'select', name: 'hair_color', target: 'measurements', options: 'hair_colors', label: 'Hair colour' },
  { kind: 'select', name: 'eye_color', target: 'measurements', options: 'eye_colors', label: 'Eye colour' },
];

export const workFields: FieldDef[] = [
  { kind: 'select', name: 'travel_availability', target: 'profile', options: 'travel_availability', label: 'Travel availability' },
  {
    kind: 'tags',
    name: 'work_locations',
    target: 'profile',
    label: 'Where you work',
    max: 10,
    placeholder: 'e.g. Milan, Paris — press Enter',
  },
];

export const yearsField: FieldDef = {
  kind: 'number',
  name: 'years_experience',
  target: 'profile',
  label: 'Years of experience',
  min: 0,
  max: 70,
  suffix: 'years',
};

const reviewStep: Step = {
  key: 'review',
  short: 'Review',
  title: 'Review & complete',
  intro: 'Check your details. You can edit any section before completing your registration.',
};

// ---------- Flows ----------

const model: Flow = {
  role: 'model',
  name: 'Model registration',
  steps: [
    creativeAccountStep('Professional name', { withMobile: true }),
    verifyPhoneStep,
    {
      key: 'details',
      short: 'Details',
      title: 'Location & personal details',
      sections: [
        {
          fields: [
            ...locationFields,
            showMobileField,
          ],
        },
        {
          fields: [
            { kind: 'country', name: 'nationality', target: 'profile', label: 'Nationality (optional)' },
            { kind: 'checkbox', name: 'show_nationality', target: 'profile', label: 'Show my nationality on my public profile' },
            languagesField,
            {
              kind: 'text',
              name: 'agency_affiliation',
              target: 'profile',
              label: 'Current agency (optional)',
              maxLength: 150,
              wide: true,
              help: 'Shown as text only. An agency is connected to your account only if it invites you and you accept.',
            },
          ],
        },
      ],
    },
    {
      key: 'measurements',
      short: 'Measurements',
      title: 'Modeling characteristics',
      intro: 'Used by clients to cast you. Switch units freely; everything is stored in centimetres and EU sizes, and can be updated later.',
      sections: [
        {
          fields: measurementFields,
        },
        {
          fields: [
            {
              kind: 'checkbox',
              name: 'is_public',
              target: 'measurements',
              label: 'Show my measurements on my public profile',
              help: 'Off by default. Agencies and clients you work with can be given access later.',
            },
          ],
        },
      ],
    },
    {
      key: 'professional',
      short: 'Profile',
      title: 'Modeling specializations',
      sections: [
        { fields: specializationFields },
        {
          fields: [
            { kind: 'select', name: 'experience_level', target: 'profile', options: 'experience_levels', label: 'Experience level' },
            { kind: 'select', name: 'availability_status', target: 'profile', options: 'availability_status', label: 'Availability' },
            ...workFields,
            bioField(),
          ],
        },
      ],
    },
    {
      key: 'portfolio',
      short: 'Portfolio',
      title: 'Portfolio',
      intro: 'A few strong images are enough to start. You can add more from your dashboard later.',
      optional: true,
      media: [
        { kind: 'profile', label: 'Profile photo', help: 'Shown next to your name.', multiple: false },
        { kind: 'headshot', label: 'Portrait / headshot', help: 'Natural light, minimal make-up.', multiple: false },
        { kind: 'full_body', label: 'Full-body photo', help: 'Head to toe, fitted clothing.', multiple: false },
        { kind: 'portfolio', label: 'Portfolio photos', help: 'Your best professional work.', multiple: true },
      ],
    },
    reviewStep,
  ],
};

const photographer: Flow = {
  role: 'photographer',
  name: 'Photographer registration',
  steps: [
    creativeAccountStep('Professional name', { withMobile: true }),
    verifyPhoneStep,
    {
      key: 'details',
      short: 'Details',
      title: 'Location & contact',
      sections: [{ fields: [...locationFields, showMobileField, languagesField] }],
    },
    {
      key: 'professional',
      short: 'Profile',
      title: 'Your photography',
      sections: [
        { fields: specializationFields },
        {
          fields: [
            yearsField,
            {
              kind: 'chips',
              name: 'studio_availability',
              target: 'profile',
              options: 'studio_availability',
              label: 'Studio',
              help: 'Choose all that apply.',
              wide: true,
            },
            ...workFields,
            bioField(),
            { kind: 'textarea', name: 'equipment', target: 'profile', label: 'Equipment (optional)', maxLength: 1000, wide: true },
          ],
        },
      ],
    },
    {
      key: 'portfolio',
      short: 'Portfolio',
      title: 'Portfolio',
      intro: 'Upload a selection of your work. Add a description, copyright and credits to each photo if you like.',
      optional: true,
      media: [
        { kind: 'profile', label: 'Profile photo', help: 'A photo of you or your studio logo.', multiple: false },
        { kind: 'portfolio', label: 'Portfolio photos', help: 'Your best work, in the order you want it shown.', multiple: true, withCredits: true },
      ],
    },
    reviewStep,
  ],
};

/** Videographers' Instagram, YouTube and Vimeo pages (also edited on the dashboard Overview). */
export const videoSocialFields: FieldDef[] = [
  {
    kind: 'url',
    name: 'instagram_url',
    target: 'profile',
    label: 'Instagram (optional)',
    placeholder: 'https://instagram.com/…',
    wide: true,
    check: checkInstagramUrl,
  },
  {
    kind: 'url',
    name: 'youtube_url',
    target: 'profile',
    label: 'YouTube (optional)',
    placeholder: 'https://youtube.com/…',
    wide: true,
    check: checkYoutubeUrl,
  },
  {
    kind: 'url',
    name: 'vimeo_url',
    target: 'profile',
    label: 'Vimeo (optional)',
    placeholder: 'https://vimeo.com/…',
    wide: true,
    check: checkVimeoUrl,
  },
];

const videomaker: Flow = {
  role: 'videomaker',
  name: 'Videomaker registration',
  steps: [
    creativeAccountStep('Professional or studio name', { withMobile: true }),
    verifyPhoneStep,
    {
      key: 'details',
      short: 'Details',
      title: 'Location & contact',
      sections: [{ fields: [...locationFields, showMobileField, languagesField] }],
    },
    {
      key: 'professional',
      short: 'Profile',
      title: 'Your video work',
      sections: [
        { fields: specializationFields },
        {
          fields: [
            yearsField,
            ...workFields,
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
      ],
    },
    {
      key: 'portfolio',
      short: 'Portfolio',
      title: 'Portfolio',
      intro: 'Upload short clips of your best work, up to 30 seconds each. They’re shown on your portfolio.',
      optional: true,
      sections: [
        {
          fields: videoSocialFields,
        },
      ],
      media: [
        { kind: 'profile', label: 'Profile photo', help: 'A photo of you or your studio logo.', multiple: false },
        { kind: 'portfolio', label: 'Portfolio videos', help: 'Short clips of your work.', multiple: true, video: true },
      ],
    },
    reviewStep,
  ],
};

const agency: Flow = {
  role: 'agency',
  name: 'Agency registration',
  steps: [
    {
      key: 'account',
      short: 'Account',
      title: 'Account representative',
      intro: 'The person who manages this agency account on HIRE.MOD.',
      sections: [
        {
          fields: [
            ...nameFields,
            {
              kind: 'text',
              name: 'representative_role',
              target: 'account',
              required: true,
              label: 'Your role within the agency',
              placeholder: 'e.g. Director, Booker',
              maxLength: 100,
            },
            {
              kind: 'text',
              name: 'agency_name',
              target: 'account',
              required: true,
              label: 'Agency name',
              autoComplete: 'organization',
              maxLength: 150,
            },
            emailField('Business email'),
            mobileField,
            ...passwordFields,
          ],
        },
        consentSection,
      ],
    },
    verifyPhoneStep,
    {
      key: 'details',
      short: 'Agency',
      title: 'Agency information',
      intro: 'Used to verify your agency. Registration details are never shown publicly.',
      sections: [
        {
          fields: [
            { kind: 'text', name: 'agency_name', target: 'profile', required: true, label: 'Agency name', maxLength: 150, wide: true },
            ...locationFields,
            { kind: 'text', name: 'address', target: 'profile', label: 'Business address', autoComplete: 'street-address', maxLength: 255, wide: true },
            ...phoneFields('Business phone (optional)'),
            { kind: 'url', name: 'website', target: 'profile', label: 'Official website (optional)', placeholder: 'https://', check: checkUrl },
            { kind: 'select', name: 'agency_type', target: 'profile', options: 'agency_types', required: true, label: 'Agency type' },
            {
              kind: 'text',
              name: 'registration_number',
              target: 'profile',
              label: 'Business registration number (optional)',
              maxLength: 60,
              help: 'VAT or company number. Private — used only for verification.',
            },
            { kind: 'multiselect', name: 'boards', target: 'profile', options: 'agency_boards', label: 'Board (optional)' },
            {
              kind: 'multiselect',
              name: 'business_categories',
              target: 'profile',
              options: 'agency_business_categories',
              label: 'Business category (optional)',
            },
          ],
        },
      ],
    },
    {
      key: 'professional',
      short: 'Profile',
      title: 'Agency profile',
      sections: [
        {
          fields: [
            { kind: 'textarea', name: 'description', target: 'profile', label: 'Agency description (optional)', maxLength: 2000, wide: true },
            { kind: 'chips', name: 'specializations', target: 'profile', options: 'specializations', label: 'Areas of specialization', wide: true },
            {
              kind: 'tags',
              name: 'operating_locations',
              target: 'profile',
              label: 'Operating locations',
              max: 10,
              placeholder: 'e.g. Milan — press Enter',
              wide: true,
            },
            {
              kind: 'email',
              name: 'public_email',
              target: 'profile',
              label: 'Public contact email (optional)',
              help: 'Shown on your public profile instead of your login email.',
              check: checkEmail,
              wide: true,
            },
          ],
        },
      ],
    },
    {
      key: 'portfolio',
      short: 'Images',
      title: 'Logo & cover',
      optional: true,
      media: [
        { kind: 'logo', label: 'Agency logo', help: 'Square works best.', multiple: false },
        { kind: 'cover', label: 'Cover image', help: 'A wide image for the top of your profile.', multiple: false },
      ],
    },
    {
      key: 'talent',
      short: 'Talent',
      title: 'Invite your talent',
      intro: 'Invite models and creatives by the email they registered with. Nothing changes on their account unless they accept.',
      optional: true,
    },
    reviewStep,
  ],
};

const client: Flow = {
  role: 'client',
  name: 'Client registration',
  steps: [
    {
      key: 'client-type',
      short: 'Type',
      title: 'How will you use HIRE.MOD?',
      sections: [
        {
          fields: [
            { kind: 'cards', name: 'client_type', target: 'account', options: 'client_types', required: true, label: 'Client type', wide: true },
          ],
        },
      ],
    },
    {
      key: 'account',
      short: 'Account',
      title: (v) => (isCompany(v) ? 'Company account' : 'Create your account'),
      sections: [
        {
          fields: [
            {
              kind: 'text',
              name: 'company_name',
              target: 'account',
              required: true,
              label: 'Company name',
              autoComplete: 'organization',
              maxLength: 150,
              wide: true,
              showIf: isCompany,
            },
            {
              ...nameFields[0],
              label: (v) => (isCompany(v) ? 'Contact person — first name' : 'First name'),
            },
            {
              ...nameFields[1],
              label: (v) => (isCompany(v) ? 'Contact person — last name' : 'Last name'),
            },
            { ...emailField(), label: (v) => (isCompany(v) ? 'Business email' : 'Email address') },
            ...passwordFields,
          ],
        },
        consentSection,
      ],
    },
    {
      key: 'details',
      short: 'Details',
      title: (v) => (isCompany(v) ? 'Company details' : 'Your details'),
      sections: [
        {
          fields: [
            ...locationFields,
            { kind: 'tel', name: 'phone', target: 'profile', label: 'Phone number (optional)', autoComplete: 'tel', check: checkPhone },
            { kind: 'url', name: 'website', target: 'profile', label: 'Company website (optional)', placeholder: 'https://', check: checkUrl, showIf: isCompany },
            {
              kind: 'select',
              name: 'business_category',
              target: 'profile',
              options: 'business_categories',
              required: isCompany,
              label: 'Business category',
              showIf: isCompany,
            },
            {
              kind: 'text',
              name: 'registration_number',
              target: 'profile',
              label: 'Company registration number (optional)',
              maxLength: 60,
              help: 'Needed later for verification. Never shown publicly.',
              showIf: isCompany,
            },
            {
              kind: 'textarea',
              name: 'description',
              target: 'profile',
              label: 'Company description (optional)',
              maxLength: 2000,
              wide: true,
              showIf: isCompany,
            },
          ],
        },
      ],
    },
    reviewStep,
  ],
};

export const FLOWS: Record<RegistrationRole, Flow> = { model, photographer, videomaker, agency, client };

// ---------- Helpers used by the wizard ----------

export const resolveText = (text: Text | undefined, values: FormValues) =>
  typeof text === 'function' ? text(values) : (text ?? '');

export const isRequired = (field: FieldDef, values: FormValues) =>
  typeof field.required === 'function' ? field.required(values) : Boolean(field.required);

export const visibleFields = (step: Step, values: FormValues) =>
  (step.sections ?? []).flatMap((s) => s.fields).filter((f) => !f.showIf || f.showIf(values));

/** Fields named on the account step, e.g. to know what the account request sends. */
export const accountFields = (flow: Flow, values: FormValues) =>
  flow.steps
    .filter((s) => s.key === 'client-type' || s.key === 'account')
    .flatMap((s) => visibleFields(s, values));
