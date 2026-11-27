import type { RegistrationRole } from '@/types/user';

export interface Option {
  value: string;
  label: string;
}

/** Form values for a whole flow, keyed by field name (names match the API). */
export type FormValues = Record<string, unknown>;

/** Field name → first error message. */
export type FieldErrors = Record<string, string>;

export interface MediaItem {
  id: string;
  kind: MediaKind;
  url: string;
  width: number;
  height: number;
  title: string;
  description: string;
  copyright_notice: string;
  credits: string;
  project_credits: string;
  /** Private images stay on the account but are never published. */
  is_public: boolean;
  /** Lead image of its gallery. */
  is_main: boolean;
  /** Point kept in view when the image is shown cropped, 0–100 %. */
  focal_x: number;
  focal_y: number;
  position: number;
  /** Videographers' portfolio and exclusive items: the video (`url` is its poster frame). */
  video_url?: string;
}

export type MediaKind = 'profile' | 'headshot' | 'full_body' | 'portfolio' | 'still' | 'logo' | 'cover' | 'exclusive';

export interface VideoLink {
  id: string;
  url: string;
  platform: string;
  title: string;
  description: string;
  credits: string;
  position: number;
}

export interface Invitation {
  id: string;
  email: string;
  invited_role: 'model' | 'photographer' | 'videomaker';
  status: 'pending' | 'accepted' | 'declined' | 'cancelled';
  created_at: string;
}

/** GET /api/auth/me/ and POST /api/auth/login/ — the signed-in user's own account. */
export interface AccountSummary {
  id: string;
  email: string;
  /** `staff`: a team member signed in to their agency's workspace (never self-registered). */
  role: RegistrationRole | 'staff';
  first_name: string;
  last_name: string;
  display_name: string;
  phone: string;
  phone_verified: boolean;
  /** Mobile number or email verified by code (models need one of them). */
  contact_verified: boolean;
  phone_verification_required: boolean;
  email_verified: boolean;
  onboarding_completed: boolean;
  /** The agency's company name; empty for other roles. */
  agency_name: string;
  /** URL of the agency's logo; empty when there is none or for other roles. */
  agency_logo: string;
}

/** How a model receives their verification code. */
export type CodeChannel = 'sms' | 'email';

/** GET /api/registration/me/ — everything needed to resume onboarding. */
export interface OnboardingState {
  user: {
    id: string;
    role: RegistrationRole;
    email: string;
    first_name: string;
    last_name: string;
    display_name: string;
    date_of_birth: string | null;
    email_verified: boolean;
    /** Masked, e.g. "+39 ••• ••• 4567". */
    phone: string;
    phone_verified: boolean;
    /** Mobile number or email verified by code (models need one of them). */
    contact_verified: boolean;
    phone_verification_required: boolean;
    onboarding_step: string;
    onboarding_completed: boolean;
  };
  profile: Record<string, unknown>;
  measurements?: Record<string, unknown>;
  media: MediaItem[];
  videos: VideoLink[];
  invitations?: Invitation[];
  agency_verification_status?: string;
}

export interface RegistrationOptions {
  specializations: Record<string, Option[]>;
  experience_levels: Option[];
  travel_availability: Option[];
  availability_status: Option[];
  hair_colors: Option[];
  eye_colors: Option[];
  clothing_sizes: Option[];
  studio_availability: Option[];
  agency_types: Option[];
  agency_boards: Option[];
  agency_business_categories: Option[];
  business_categories: Option[];
  country_codes: string[];
}
