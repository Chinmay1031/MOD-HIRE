# HIRE.MOD API (Django)

Accounts, registration and professional profiles for HIRE.MOD. The React app
in the repository root talks to it under `/api` (Vite proxies `/api` and
`/media` to `http://127.0.0.1:8000` in development).

## Setup

Requires Python 3.12+ and PostgreSQL (Homebrew: `postgresql@18`).

```bash
brew services start postgresql@18
createdb hiremod
cd backend
python3 -m venv .venv
.venv/bin/pip install -r requirements.txt
.venv/bin/python manage.py migrate
.venv/bin/python manage.py createsuperuser   # for /admin
.venv/bin/python manage.py runserver 8000
```

`migrate` also seeds the default specializations (see `profiles/apps.py`).
Run the frontend with `npm run dev` in the repository root. Settings can go in
`backend/.env` (see `.env.example`).

Tests (they create and drop their own test database):

```bash
.venv/bin/python manage.py test
DATABASE_ENGINE=sqlite .venv/bin/python manage.py test   # without PostgreSQL
```

## Phone or email verification (models, photographers, videomakers, agencies)

These roles give a mobile number (international format) when creating their
account; clients still verify by email link. On the verify step they choose to receive a 6-digit code by SMS or by
email; nothing is sent until they choose. Verifying either one is enough: until
then the server refuses every later registration step. Verifying signs the user
out; they continue by logging in.

- Codes expire after 10 minutes, allow 5 wrong attempts, and only a salted hash
  is stored. A new code can be requested every 60 seconds (max 5 per hour);
  switching between SMS and email skips the 60-second wait.
- The number can be corrected before it's verified; a number can be verified on
  one account only.
- **Sending real SMS needs a provider.** By default codes are printed in the
  server log. To send them, create a Twilio account and set `SMS_BACKEND`,
  `TWILIO_ACCOUNT_SID`, `TWILIO_AUTH_TOKEN` and `TWILIO_FROM_NUMBER` in
  `backend/.env`. Other providers can be added as a backend in `accounts/sms.py`.
- **Email codes use Django's email settings.** By default they are printed in
  the server log too. Sending real email needs an SMTP provider: set
  `DJANGO_EMAIL_BACKEND=django.core.mail.backends.smtp.EmailBackend` and the
  provider's `EMAIL_HOST`, `EMAIL_PORT`, `EMAIL_HOST_USER`, `EMAIL_HOST_PASSWORD`
  and `EMAIL_USE_TLS` (or `EMAIL_USE_SSL` for port 465) in `backend/.env`.
  Test with `.venv/bin/python manage.py sendtestemail you@example.com`.

Other roles still get a verification email (printed to the console until an
email provider is configured).

## Configuration (environment variables)

| Variable | Default | Notes |
| --- | --- | --- |
| `DJANGO_DEBUG` | `1` | Set `0` in production. |
| `DJANGO_SECRET_KEY` | dev-only key | **Required** when `DJANGO_DEBUG=0`. |
| `DJANGO_ALLOWED_HOSTS` | `localhost,127.0.0.1` | Comma-separated. |
| `FRONTEND_URL` | `http://localhost:5173` | Used in email links and as the CSRF trusted origin. |
| `POSTGRES_DB` (+ `_USER`, `_PASSWORD`, `_HOST`, `_PORT`) | `hiremod`, your macOS user, no password, `localhost:5432` | PostgreSQL connection. |
| `DATABASE_ENGINE` | `postgresql` | `sqlite` uses `backend/db.sqlite3` instead. |
| `SMS_BACKEND` | console | `accounts.sms.TwilioBackend` to send real SMS. |
| `TWILIO_ACCOUNT_SID`, `TWILIO_AUTH_TOKEN`, `TWILIO_FROM_NUMBER` | unset | Required for the Twilio backend. |
| `DJANGO_EMAIL_BACKEND` | console | Verification emails print to the console until a provider is configured. |
| `DEFAULT_FROM_EMAIL` | `HIRE.MOD <no-reply@localhost>` | |
| `LEGAL_DOCUMENTS_VERSION` | `2026-10-draft` | Stored with every consent; bump when terms/privacy change. |
| `PASSWORD_RESET_TIMEOUT` | `3600` | Seconds a "forgot password" link stays valid. |
| `AGENCY_ROLE_PREVIEW` | `1` | `0` switches off the agency "Log in as" role preview everywhere. |

## Data model

- `accounts.User` — identity only: UUID id, unique email (case-insensitive), role
  (`model`, `photographer`, `videomaker`, `agency`, `client`), names, private
  date of birth, email verification time, onboarding progress.
- `accounts.Consent` — one row per acknowledgement (terms, privacy, marketing)
  with the document version, so history is kept.
- `profiles.*Profile` — one table per role. Nothing is public until
  `is_published` is set, which registration never does. Phone, nationality and
  measurements each have their own opt-in visibility flag.
- `profiles.ModelMeasurements` — separate from identity; centimetres and EU
  shoe sizes.
- `profiles.Specialization` — configurable in the admin; seeded after migrate.
- `profiles.MediaItem` — uploaded images, re-encoded on upload (metadata and
  GPS stripped, max 2400 px).
- `profiles.VideoLink` — YouTube / Vimeo links only; nothing is embedded.
- `profiles.AgencyInvitation` — pending until the invited person, with a
  verified email and the matching role, accepts.
- `AgencyProfile.verification_status` — `pending` by default; only staff can
  change it (admin), never the agency.

## Endpoints

All writes need the CSRF token (`X-CSRFToken` header from the `csrftoken`
cookie) and use the session cookie.

| Method | Path | Auth | Purpose |
| --- | --- | --- | --- |
| GET | `/api/auth/csrf/` | – | Sets the CSRF cookie. |
| POST | `/api/auth/login/` | – | `{email, password}`; same error for unknown email and wrong password. |
| GET | `/api/auth/me/` | user | The signed-in account (phone masked). |
| POST | `/api/auth/phone/send-code/` | all but client | New code; `{channel: "sms" \| "email"}`, for SMS optional `{phone}` to correct the number. |
| POST | `/api/auth/phone/verify/` | all but client | `{code}`; verifies the number or email the code went to, then signs out. |
| POST | `/api/auth/verify-email/` | – | `{token}` from the email link. |
| POST | `/api/auth/resend-verification/` | user | |
| POST | `/api/auth/logout/` | – | |
| POST | `/api/auth/password-reset/` | – | `{email}`: emails a reset link. Same answer whether or not the address has an account; 10 requests/hour per IP. |
| POST | `/api/auth/password-reset/confirm/` | – | `{uid, token}` checks the link; with `{password}` sets it and ends every session. Links work once and expire after `PASSWORD_RESET_TIMEOUT` (1 hour). |
| GET | `/api/registration/options/` | – | Choice lists and specializations. |
| POST | `/api/registration/account/` | – | Creates the account and signs in; clients are emailed a verification link. 18+ enforced for model/photographer/videomaker. |
| GET | `/api/registration/me/` | user | Everything needed to resume onboarding. |
| PATCH | `/api/registration/step/` | user | `{step, profile?, measurements?}` — saves one step. |
| POST | `/api/registration/complete/` | user | Checks required fields; idempotent. |
| POST | `/api/registration/media/` | user | Multipart `kind`, `image`. |
| PATCH/DELETE | `/api/registration/media/<id>/` | owner | Credits / remove. |
| POST | `/api/registration/media/order/` | user | `{kind, ids}`. |
| POST | `/api/registration/videos/` | videomaker | `{url, title, description, credits}`. |
| DELETE | `/api/registration/videos/<id>/` | owner | |
| GET/POST | `/api/agency/invitations/` | agency | List / invite by email. |
| GET | `/api/invitations/` | user | Pending invitations for my email. |
| POST | `/api/invitations/<id>/respond/` | invitee | `{accept: true|false}`; needs a verified email. |
| GET | `/api/media/<id>/file/` | owner | An uploaded image (drafts and private images have no other URL). |
| GET | `/api/dashboard/` | model | Draft, version, publication status, settings. |
| PATCH | `/api/dashboard/draft/` | model | Autosave `{version, display_name?, first_name?, last_name?, profile?, measurements?}`; 409 if `version` is outdated. |
| POST | `/api/dashboard/publish/` · `/discard/` | model | Publish the draft · restore the draft from the published version. |
| POST | `/api/dashboard/visibility/` | model | `{published: bool}` hide / show the published profile. |
| GET | `/api/dashboard/preview/?mode=draft\|published` | model | Profile exactly as clients see it. |
| POST | `/api/dashboard/media/<id>/crop/` · `/replace/` | model | `{x, y, width, height}` fractions · multipart `image`. Makes a new file. |
| PATCH | `/api/dashboard/settings/` | model | `{notifications?, marketing_opt_in?}` (consent history kept). |
| POST | `/api/dashboard/account/email/` · `/email/confirm/` | model | `{new_email, password}` → code to the new address · `{code}`. |
| POST | `/api/dashboard/account/password/` | model | `{current_password, new_password}`; other sessions end. |
| GET | `/api/dashboard/export/` | model | Personal data as a JSON download. |
| POST/DELETE | `/api/dashboard/deletion/` | model | `{password, reason?}` request / cancel account deletion (staff act on it). |
| GET | `/api/public/models/<user id>/` | – | A published model profile. 404 if unpublished or hidden. |
| GET | `/api/public/media/<id>/` | – | A published, public image. |

## Model dashboard: drafts and publishing (`dashboard` app)

Photographers use the same dashboard and publishing flow (role-aware in
`dashboard/drafts.py`: `DASHBOARD_ROLES`, `profile_of`), without
measurements. Their frontend dashboard has two tabs: Overview (edit
everything) and Profile preview. Public profiles: `GET /api/public/profiles/<id>/`
(`/api/public/models/<id>/` still works); pages `/models/<id>` and `/photographers/<id>`.

Videomakers ("videographers" in the UI) get the photographer dashboard, but their
portfolio and exclusive content are uploaded video files: `POST /api/dashboard/videos/`
(`kind` portfolio|exclusive, `video`; MP4/MOV/WebM up to 200 MB, 12 per kind).
**Requires `ffmpeg` on the server** (`profiles/videos.py`): streams are copied, not
re-encoded, into MP4 (fast start) or WebM with all metadata removed, and a poster
frame becomes the item's image. Videos stream with range support from
`/api/dashboard/media/<id>/video/` (owner) and `/api/public/media/<id>/video/`
(published portfolio only; exclusive videos only ever get the blurred poster).
Page: `/videographers/<id>`.

- **Draft** = the live profile tables (`ModelProfile`, `ModelMeasurements`,
  `MediaItem`, `User.display_name`). Registration and the dashboard both edit
  it; autosave writes to it. Clients never see it.
- **Published** = a snapshot made only by *Publish changes*:
  `PublishedProfile.public_data` (what clients see, already filtered by every
  visibility setting) plus `PublishedMedia`. `PublishedProfile.content` keeps
  the full draft at publish time so *Discard draft* can restore it.
- **Files** are shared by draft and published copies; `drafts.release_file`
  deletes one only when neither uses it. Discarding a draft never removes a
  published image. `manage.py cleanup_media --dry-run` lists any leftovers.
- **Conflicts:** every saved change increases `DraftState.version`; a save
  based on an older version gets 409 and the dashboard asks which to keep.
- **Publishing needs** country, city, one modeling category and a profile photo.
- **Username:** `ModelProfile.username` is an optional public handle shown as
  `@username` (3–30 letters, numbers, dots, underscores; stored lowercase,
  unique among models).
- **Live public fields:** `age` (from the date of birth, never the date itself)
  and confirmed agencies are added each time the profile is served, so they
  don't go stale in the snapshot.

## Shared homepage (`community` app)

After login, everyone with a finished registration lands on `/home`: the same
page for every role. All endpoints below require a signed-in user.

| Endpoint | |
| --- | --- |
| `GET /api/home/` | Homepage bundle: 5 latest news, 6 next events, top 6 jobs + open-job count |
| `GET /api/news/`, `/api/news/<id>/` | Published articles (`published_at` ≤ now), newest first |
| `GET /api/events/?when=past` | Upcoming events (not yet finished), nearest first; `past` = archive |
| `GET /api/jobs/` | Open jobs, ranked; filters `category`, `job_type`, `location` (city, country code or `remote`), `deadline` (`last_minute` = closes within 24 h, `new` = published in the last 24 h, `normal` = all; `important` reserved for premium members, not built), `min_budget` |
| `POST /api/jobs/`, `PATCH /api/jobs/<id>/` | Post / edit a job — photographers, videomakers, agencies and clients (not models), author only |
| `GET /api/jobs/mine/` | The signed-in user's own jobs in every state |

- **News and events** are managed by staff in the Django admin. Images are
  re-encoded on upload and only served to signed-in users.
- **A job is open** when `status = open`, it's published and the deadline
  hasn't passed. Closed, filled, cancelled, draft and expired jobs disappear
  from every list; only the author still reaches them.
- **Ranking** (`community/queries.py`, server clock in UTC): closing within
  72 h (nearest deadline first) → promoted → newest. A job is listed once, at
  its highest priority.
- **Promotion** comes from `JobBoost` rows. Only a boost with
  `payment_status = confirmed` whose window includes now counts; pending,
  failed, refunded or expired boosts never promote. Today staff set them in the
  admin; a payment system can write the same rows later.
- **Privacy:** job cards and details never include the posting account. An
  empty brand name shows "Confidential client"; a hidden budget is returned
  only to the author.

## Live fashion news (RSS aggregator)

    Publications → sync (every ~3 min) → FeedArticle table → GET /api/news/live/ → homepage strip

- **Sources** are added in the admin (*Community homepage → News sources*).
  None ship enabled. Only add feeds whose terms allow showing headlines and
  links on a commercial platform: many publishers' RSS terms are personal or
  non-commercial use only. Only titles, links, publisher times and an optional
  image URL are stored; article text is never copied.
- **Sync** (`community/newsfeed.py`): conditional GET (ETag/Last-Modified),
  10 s timeout, 2 MB cap, one retry on network/5xx errors, `Retry-After` on
  429, a minimum interval per source (default 180 s) and exponential back-off
  after failures (max 1 h). Duplicates are removed by canonical link (no
  tracking parameters or fragments). A failing source keeps its earlier
  headlines. Headlines older than 30 days are pruned.
- **No overlapping runs:** a run takes a database lease (`NewsSyncLock`, 5 min);
  a second run while it's held is logged as `skipped`. A crashed run frees the
  lease when it expires.
- **Monitoring:** *News sync runs* in the admin is the log (status, new
  headlines, failed sources and their errors); *News sources* shows each
  source's last success, failure count, last error and next attempt.
- **API:** `GET /api/news/live/` (signed-in users) reads the database only, so
  every visitor shares the same data and nobody triggers external requests. It
  returns `refreshed_at` (our last good sync, distinct from each headline's
  `published_at`) and `stale` (no good sync for 15 min). Answers carry an ETag;
  unchanged data is a 304.
- **Frontend:** the strip loads on page open, re-checks every 3 minutes only
  while the tab is visible, swaps new headlines in at the end of a scroll loop,
  pauses on hover/focus or with its pause button, and doesn't scroll for
  reduced-motion users.

### Scheduling the sync (every 3 minutes)

The refresh only happens if something runs the sync. There is no hosting
config in this repo, so pick what your host supports:

- **Cron or a scheduled-job service** (a VPS crontab, Render Cron Jobs,
  Railway cron, Kubernetes CronJob, …):

      */3 * * * *  cd /path/to/backend && .venv/bin/python manage.py sync_news

  Some managed schedulers have a minimum interval longer than 3 minutes;
  check your plan.
- **An always-on worker process** (Heroku/Render/Fly worker, systemd,
  Docker service), for hosts without short-interval cron:

      .venv/bin/python manage.py run_news_worker --interval 180

- **Locally**, run either command in a second terminal.

The interval is a target, not a guarantee: it depends on the scheduler, and a
source is never fetched more often than its own minimum interval.

## Legal Center (`legal` app)

Public pages at `/legal` and `/legal/<slug>` for nine documents: `terms`,
`privacy`, `cookies`, `copyright`, `model-release`, `nsfw`, `contracts`,
`payments`, `disputes`. All legal text and labels are in English.

- **Editing:** Django admin → *Legal document versions*. Text is Markdown
  (`##` article, `###` clause, `-`/`1.` lists, `**bold**`, `[link](https://…)`).
  The page builds its table of contents and search from the headings.
- **Drafts are never public.** `GET /api/legal/<slug>/` returns only the
  current *approved* version whose `effective_at` has passed (404 otherwise).
  Staff can preview the latest draft at `/legal/<slug>?preview=draft`.
- **Approval:** the admin action *Approve and publish* needs the
  `legal.approve_legaldocumentversion` permission. Approved text can't be
  edited — changes are a new version. A version still containing the seed
  marker "Missing content — needs review", or unfilled fields such as
  `[EMAIL]` / `[____]`, can't be approved.
- **Content status:** the seed creates the nine documents with an empty
  v0.1 draft each. Privacy v0.1 holds the English translation of
  `Privacy_Immagini_Accordi_Bozza.html` (`legal/content/privacy-0.1.md`),
  still a draft. The official HIRE.MOD legal text (18 chapters) wasn't in the
  repository; it must be pasted in unchanged and reviewed by counsel before
  approval.
- **Consents** (`accounts.Consent`, one row per change, history kept):
  `terms`, `privacy`, `marketing`, `image_authorization`, `nsfw` — each
  separate. `document_version` is the exact text, e.g. `terms@1.0` (the
  `LEGAL_DOCUMENTS_VERSION` setting until a version is approved).
  `GET/POST /api/legal/consents/` reads and records them; `pending` lists
  Terms/Privacy that have a newer approved version than the one accepted.

## Agency roles and workspaces (`agency` app)

One agency platform, eight workspaces: Company Owner, Agency Administrator,
Booking Manager, Talent Manager, Event Manager, Photographer/Videomaker
Coordinator, Financial Manager, Team Member.

- **Who is who.** The agency account itself is the Company Owner. Team members
  (`TeamMember`) can be given their own sign-in: an account with role `staff`
  (never created by public registration), linked by `TeamMember.user`.
- **Permissions** live in one place, `agency/permissions.py`: a role →
  permission matrix (`ROLE_PERMISSIONS`). A member's permissions are the union
  of the roles explicitly assigned to them (`role` + `additional_roles`) plus
  single permissions explicitly granted (`granted_permissions`, only those in
  `GRANTABLE`, e.g. finance access for an administrator). Nothing is assumed.
- **Enforcement.** Every agency endpoint calls `workspace(request)` and checks
  the permission it needs; every query starts from `ws.agency`. People can only
  hand out roles and permissions they hold themselves, can't change their own
  access, and can't change someone who has more access than they do.
- **"Log in as" preview.** Someone holding `roles.preview` (the owner) can
  preview another role: `POST /api/agency/workspace/preview/ {role}` stores it
  in the session; the API then applies that role's permissions, intersected
  with the person's own, so a preview can only remove access. `{role: null}`
  ends it. Nothing is deleted or changed by switching.
- **Sign-ins.** `POST /api/agency/team/<id>/invite/` (owner) emails a signed
  link valid 7 days to `/team/join?token=…`, where the member sets a password
  and lands on their workspace. Deactivating a member disables the sign-in and
  ends their sessions; removing the sign-in deletes the `staff` account.
- **Tasks.** One table (`TeamTask`) for every role: title, description,
  assignee, role or shared-with members, department, priority (low → urgent),
  status (to do / in progress / completed; *overdue* is computed from the due
  date), progress, related booking/event/production/casting/talent. Who sees
  what: `agency/tasks.py`.
- **Records.** `BookingRequest` (client requests), `Casting`,
  `TalentApplication`, `AgencyEvent` (events the agency runs or staffs; not the
  public calendar), `Production` (photographers/videomakers are booked onto it
  with a normal `Assignment`), `AvailabilityBlock` (talent or member time off),
  `Invoice` and `Expense`.
- **Finance** (`agency/finance.py`) is computed from invoices and expenses, per
  currency, never summed across currencies. There is no bank or payment
  connection: "net recorded" is money marked received minus money marked paid.
- **Dashboard cards** (`agency/cards.py`): `GET /api/agency/dashboard/?cards=…`
  returns each card's data, or `{"error": "forbidden"}` for a card the role may
  not see. The frontend chooses the four primary cards, the secondary card and
  the To-Do list per role in `src/features/agency/roles.ts`.

| Method | Path | Needs | Purpose |
| --- | --- | --- | --- |
| GET | `/api/agency/workspace/` | agency or staff | Roles, active role, permissions, preview state. |
| POST | `/api/agency/workspace/preview/` | `roles.preview` | `{role}` or `{role: null}`. |
| GET | `/api/agency/dashboard/?cards=` | per card | Card data (max 12 per call). |
| GET | `/api/agency/people/` | `tasks.assign` / `team.view` / … | Members work can be assigned to. |
| GET/POST, GET/PATCH/DELETE | `/api/agency/tasks/`, `…/<id>/` | see `tasks.py` | `?scope=mine\|all&status=open\|todo\|in_progress\|completed\|overdue&priority=`. |
| CRUD | `/api/agency/booking-requests/` (+ `<id>/decide/`) | `bookings.*` | Confirm (optionally sending an offer) or reject. |
| CRUD | `/api/agency/castings/` | `castings.*` | |
| CRUD | `/api/agency/applications/` (+ `<id>/decide/`) | `talent.*` | Accepting invites the person to the roster. |
| CRUD | `/api/agency/events/` | `events.*` | `?when=upcoming\|past&status=`. |
| CRUD | `/api/agency/productions/` | `productions.*` | |
| GET/POST, DELETE | `/api/agency/availability/` | talent or own | `?who=talent\|members\|me`. |
| GET | `/api/agency/finance/` | `finance.view` | Totals, open invoices, 12 months. |
| CRUD | `/api/agency/invoices/`, `/api/agency/expenses/` | `finance.*` | |
| POST | `/api/agency/team/<id>/invite/`, `…/revoke/` | `team.access` | Give / remove a sign-in. |
| GET, POST | `/api/agency/me/`, `/api/agency/me/password/` | staff | Own account and password. |
| GET/POST | `/api/team/join/` | – | Open an invitation / set the password. |

## Applications, negotiation and hiring (`hiring` app)

    Poster publishes → professional accepts or negotiates → at most 2 client
    counteroffers → professional accepts or declines → poster decides.

- **Applying.** Eligible professionals (the job's category; agencies may answer
  any job) accept the offered price (sending it back, so a price that changed
  meanwhile is never accepted unseen) or request another price with an optional
  justification of up to 300 characters. There is no chat.
- **Counteroffers.** The poster may counter twice per candidate (database
  constraint plus `negotiation.py`). After the second, the professional can only
  accept or decline. Each candidate's negotiation is independent.
- **No automatic hiring.** An agreed price never hires anyone. The poster
  chooses *Confirm & Hire* (creates a confirmed `agency.Assignment`; rechecks
  the job, its `positions`, the shoot dates; fills the job when full), *Add to
  waiting list* (per job, never a booking), or *Reject*.
- **Urgent jobs** (`Job.pricing = urgent`): only publishable when the shoot
  starts within 72 hours; the price, its visibility and the shoot date are fixed
  once published (cancel and publish a new job to change them); no negotiation.
- **History.** Every step is an `ApplicationEvent` (who, what, amount, round,
  note, resulting status), kept whatever the outcome. Emails tell the other side
  when it is their turn (console until an email provider is configured).
- **Closed jobs.** On a cancelled, closed, full or draft job only *decline* and
  *reject* remain.
- **Find & Hire (clients).** Published professionals by group (models;
  photographers & videomakers; event & production staff = photographers and
  videomakers with the events / behind-the-scenes specializations). Sending a
  request creates a private job (`is_private`, never listed) and invites each
  selected person at the job's price; a hidden price is never sent to them.
- **Work & Payments (clients).** Built from the client's confirmed bookings:
  paid / pending per currency, payment history (`Assignment.paid_at`), hires and
  spending per month, and an archive of everyone hired. HIRE.MOD processes no
  payments: the client marks a booking as paid.

| Method | Path | Who | Purpose |
| --- | --- | --- | --- |
| POST | `/api/jobs/<id>/apply/` | eligible professional | `{action: accept, price}` or `{action: negotiate, price, note?}` |
| GET | `/api/jobs/<id>/applications/` | poster | Candidates with their negotiations. |
| GET | `/api/applications/mine/` | professional | Own applications (`?open=1`). |
| GET | `/api/applications/<id>/` | participants | One application with its history and allowed actions. |
| POST | `/api/applications/<id>/respond/` | professional | `accept`, `negotiate`, `decline`. |
| POST | `/api/applications/<id>/decide/` | poster | `accept_price`, `counter`, `waitlist`, `hire`, `reject`. |
| GET | `/api/hire/options/`, `/api/hire/professionals/` | client | Find & Hire categories and directory. |
| POST | `/api/hire/requests/` | client | Private job + invitations. |
| GET | `/api/hire/overview/` | client | Work & Payments. |
| POST | `/api/hire/bookings/<id>/payment/` | client | `{paid: true \| false}`. |

## Not built yet

- **Media in production** — images are streamed by Django views so access can
  be checked. For production traffic, hand the file off to the web server or
  object storage (e.g. `X-Accel-Redirect` or short-lived signed URLs) from those
  same views.
- **Notifications** — preferences are stored but nothing sends them yet.
- **Ratings** — there are no reviews yet; the public profile returns
  `rating: null` and shows "No ratings yet".
- **Account deletion** — requests are recorded for staff; the deletion itself
  is not automated.
- **Payments.** Invoices and expenses are recorded by hand; no bank or payment provider is connected.
- **Notifications for agency staff** — the Team Member "notifications" card is derived from tasks and events; nothing is emailed or pushed.
- **Paying for boosts** — boosts are created and confirmed by staff in the admin.
- **Legal UI for consents** — the API records image-authorisation and NSFW
  consent and flags Terms re-acceptance, but no screen asks for them yet.
- **Legal pages for search engines** — the app renders in the browser, so
  crawlers that don't run JavaScript won't see the text or meta tags.
