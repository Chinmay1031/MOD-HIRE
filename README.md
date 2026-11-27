# HIRE.MOD

A platform where models, photographers, agencies, videomakers and clients
register and connect.

This repository contains:

- the React frontend (this folder): animated start page, registration for all
  roles, and a placeholder login page;
- the Django API in [`backend/`](backend/README.md): accounts, registration,
  profiles, media and agency invitations.

## Tech stack

- React 19 + TypeScript (strict mode)
- Vite 6 (dev server and build)
- React Router 7 (routing)
- CSS Modules + CSS custom properties for design tokens
- lucide-react (icons)
- ESLint + Prettier
- Django 5 + Django REST Framework + PostgreSQL (see `backend/README.md`)

## Getting started

Requires Node.js 20 or newer and Python 3.12+ for the API.

```bash
npm install
npm run dev
```

In a second terminal, start the API (first time: see `backend/README.md`):

```bash
cd backend && .venv/bin/python manage.py runserver 8000
```

The app opens at http://localhost:5173 on the animated start page.
Registration is at `/register`. Without the API running, the registration
forms still open, but accounts can't be created (the page says so).

## Scripts

| Command             | What it does                              |
| ------------------- | ----------------------------------------- |
| `npm run dev`       | Start the dev server with hot reload      |
| `npm run build`     | Type-check and build for production       |
| `npm run preview`   | Serve the production build locally        |
| `npm run lint`      | Run ESLint                                |
| `npm run typecheck` | Run the TypeScript compiler without output |

## Project structure

```
src/
├── main.tsx                 Entry point; mounts <App /> and global CSS
├── App.tsx                  Route table
├── routes/paths.ts          All URL paths in one place
├── types/user.ts            Shared types (Career, RegistrationRole)
├── styles/
│   ├── tokens.css           Colours, type scale, spacing, radii
│   └── global.css           Reset and base element styles
├── features/registration/   Everything registration shares (see below)
├── features/dashboard/      Model dashboard: draft state + autosave
│                            (useDashboard), sections' fields, image and
│                            portfolio tools, public profile view
└── pages/
    ├── Start/               / — intro animation and photo carousels
    ├── Register/            /register — career cards + client entry
    ├── RegisterFlow/        /register/:role — the multi-step flow
    ├── VerifyEmail/         /register/verify — email verification link
    ├── Login/               /login — email + password
    ├── Account/             /account — signed-in page (non-model roles)
    ├── Dashboard/           /dashboard/:section? — model dashboard
    └── PublicProfile/       /models/:id — a published model profile
backend/                     Django API (see backend/README.md)
```

## Registration

### Routes

| Route | What it is |
| --- | --- |
| `/register` | Step 1: four career cards (MODEL, PHOTOGRAPHER, AGENCY, VIDEOMAKER), a separate client entry and a login link. |
| `/register/model` · `/photographer` · `/videomaker` · `/agency` | Professional flows. |
| `/register/client` | Client flow: private client or company / brand / production. |
| `/register/verify?token=…` | Opened from the verification email (clients). |
| `/login` | Email + password. After a model verifies their phone they land here. |
| `/account` | Simple signed-in page: account details, continue registration, log out. Models are sent to `/dashboard`. |
| `/dashboard`, `/dashboard/:section` | Model dashboard: overview, profile, measurements, portfolio, career, account & privacy, preview. Drafts autosave; only *Publish changes* updates the public profile. The overview is the profile itself (square-photo identity card with the masonry portfolio below); profile completion is a tab on the right edge (an inline bar on phones). |
| `/models/:id` | A model's published profile, as clients see it. |

**Code verification (models, photographers, videomakers, agencies):** the
account step asks for a mobile number; on the next step the user chooses to get
a 6-digit code by SMS or by email (`components/PhoneVerification.tsx`). Once
it's verified the user is signed out and continues on `/login`. Clients still
get an email link. Sending real SMS or email needs a provider; see
`backend/README.md`.

### How it's built

All flows are data in `src/features/registration/flows.ts`: steps, sections
and fields (with the API field name, where the value is sent, whether it's
required and any extra check). One set of components renders and validates
every flow:

| File | Role |
| --- | --- |
| `flows.ts` | Steps and fields for each role. |
| `engine.ts` | Step validation, request payloads, resume position, local draft. |
| `validation.ts` | Email, password, 18+, phone, URL and video-link checks. |
| `options.ts` | Built-in choice lists (the API's `/options/` replaces them when available). |
| `api.ts` | API client: CSRF, session cookie, upload progress, error mapping. |
| `useRegistrationFlow.ts` | Loads/resumes, saves each step, completes. |
| `components/Fields.tsx` | Text, password (show/hide), select, country, chips, cards, tags, number, length (cm/in), height (cm or ft/in), shoe size (EU/UK/US), checkbox. |
| `components/MediaUploader.tsx` | Drag-and-drop, progress, preview, remove, reorder, per-photo credits. |
| `components/VideoLinks.tsx`, `InviteTalent.tsx` | Videomaker links; agency invitations. |
| `components/Progress.tsx`, `ReviewSummary.tsx` | Progress indicator; review with Edit links. |

Each step is saved to the API when the user continues, so going back never
loses data and onboarding resumes where it stopped. Before the account exists,
answers are kept in this browser (`localStorage`), **never** the password or
date of birth. All validation is repeated on the server.

### Fields per role

| Role | Steps and fields (* required) |
| --- | --- |
| Model | Account: first*/last* name, professional name, date of birth* (18+), email*, mobile number* (verified by SMS or email code), password*, confirmation*, terms*, privacy*, marketing (optional). Details: country*, city*, phone visibility, nationality (+visibility), languages, current agency (text only). Measurements: height, bust/chest, waist, hips (cm/in), clothing size, shoe size (EU/UK/US), hair, eyes, public toggle. Profile: specializations*, other, experience level, availability, travel, work locations, bio. Portfolio: profile, headshot, full body, gallery. |
| Photographer | Account as model, including the mobile number and code verification. Details: country*, city*, phone visibility, languages. Profile: specializations*, years of experience, studio, travel, work locations, bio, equipment. Portfolio: profile photo, gallery with description, copyright and credits. |
| Videomaker | Account as model. Details as photographer. Profile: specializations*, years, travel, work locations, bio, equipment & production. Showreel: showreel URL, project videos (YouTube/Vimeo, title, description, credits), profile photo, stills. |
| Agency | Representative: first*/last* name, role in agency*, agency name*, business email*, mobile number* (verified by SMS or email code), password*. Agency information: name*, country*, city*, address, business phone, website, agency type*, registration number (private). Profile: description, specializations, operating locations, public email. Logo & cover. Talent invitations. Shown as **AGENCY VERIFICATION PENDING** until staff verify. |
| Client | Type*: private or company. Account: (company name*), first*/last* name, email*, password*. Details: country*, city*, phone; companies also website, business category*, registration number, description. No payment details; a note explains a payment method is needed before publishing a paid job. |

## Conventions

- Each component lives in its own folder with a `.tsx` file and a `.module.css` file.
- Use the `@/` import alias for anything under `src/`.
- Never hard-code colours or spacing in component CSS; add a token in `tokens.css`.
