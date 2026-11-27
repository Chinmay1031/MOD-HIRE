import type { MediaItem } from '@/features/registration/types';

/** GET /api/dashboard/ — the signed-in model's dashboard. */
/** Roles with a dashboard. */
export type DashboardRole = 'model' | 'photographer' | 'videomaker';

export interface DashboardState {
  role: DashboardRole;
  account: {
    id: string;
    email: string;
    email_verified: boolean;
    first_name: string;
    last_name: string;
    date_of_birth: string | null;
    /** Masked, e.g. "+39 ••• ••• 4567". */
    phone: string;
    phone_verified: boolean;
  };
  /** The private draft. Never shown to clients until published. */
  draft: {
    display_name: string;
    profile: Record<string, unknown>;
    /** Models only; null for photographers. */
    measurements: Record<string, unknown> | null;
    media: MediaItem[];
  };
  /** Increases on every saved change; sent back with each save. */
  version: number;
  saved_at: string | null;
  publication: Publication;
  confirmed_agencies: string[];
  settings: Settings;
  deletion_requested_at: string | null;
}

export interface Publication {
  /** Visible to clients right now. */
  is_published: boolean;
  has_published_version: boolean;
  published_at: string | null;
  has_unpublished_changes: boolean;
  /** Field → what's missing before the profile can be published. */
  problems: Record<string, string>;
}

export interface Settings {
  notifications: Record<NotificationKey, boolean>;
  marketing_opt_in: boolean;
}

export type NotificationKey = 'agency_invitations' | 'booking_requests' | 'profile_tips';

export interface ProfileLink {
  label: string;
  url: string;
}

export interface PublicImage {
  id: string;
  url: string;
  width: number;
  height: number;
  title: string;
  description: string;
  credits: string;
  copyright_notice: string;
  project_credits: string;
  is_main: boolean;
  focal_x: number;
  focal_y: number;
  /** Videographers' portfolio: the video; `url` is then its poster frame. */
  video_url?: string;
}

/** A model profile exactly as clients see it. */
export interface PublicProfile {
  id: string;
  role: DashboardRole;
  name: string;
  /** Without the "@"; empty when the model hasn't chosen one. */
  username: string;
  age: number | null;
  /** 1–5, null until the model has reviews. */
  rating: number | null;
  rating_count: number;
  country: string;
  city: string;
  languages: string[];
  bio: string;
  specializations: string[];
  other_specialization: string;
  experience_level: string;
  availability_status: string;
  availability_label: string;
  travel_availability: string;
  work_locations: string[];
  links: ProfileLink[];
  self_reported_agency: string;
  confirmed_agencies: string[];
  nationality: string;
  /** Dual citizens only; empty otherwise or when nationality is hidden. */
  second_nationality: string;
  phone: string;
  /** Photographers only, when they chose to show it. */
  email?: string;
  measurements: Record<string, string> | null;
  /** Photographers only. */
  years_experience: number | null;
  equipment: string;
  /** Photographers only: how many exclusive (premium) images there are. */
  exclusive_count?: number;
  /** Photographers only: blurred copies; the originals are for premium members (not yet available). */
  exclusive?: { id: string; url: string; width: number; height: number; is_video?: boolean }[];
  profile_photo: PublicImage | null;
  cover: PublicImage | null;
  gallery: PublicImage[];
}

/** Autosave status shown in the dashboard bar. */
export type SaveStatus = 'idle' | 'unsaved' | 'saving' | 'saved' | 'error' | 'conflict';
