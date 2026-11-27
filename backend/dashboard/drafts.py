"""Draft bookkeeping, publishing and discarding for model and photographer profiles."""
import hashlib
import json

from django.core.files.storage import default_storage
from django.db import transaction
from django.utils import timezone

from accounts.models import Role
from profiles import options
from profiles.models import AgencyInvitation, MediaItem

from .models import DraftState, PublishedMedia, PublishedProfile

# Copied between a draft MediaItem and its PublishedMedia twin.
MEDIA_FIELDS = [
    'kind', 'width', 'height', 'title', 'description', 'copyright_notice', 'credits',
    'project_credits', 'is_public', 'is_main', 'focal_x', 'focal_y', 'position', 'video',
]
MEASUREMENT_FIELDS = [
    'height_cm', 'bust_cm', 'waist_cm', 'hips_cm', 'clothing_size', 'shoe_size_eu', 'hair_color', 'eye_color',
]
# Roles with a dashboard (draft, preview, publish).
DASHBOARD_ROLES = (Role.MODEL, Role.PHOTOGRAPHER, Role.VIDEOMAKER)
# Profiles with an Overview, contact by email and exclusive content.
CREATIVE_ROLES = (Role.PHOTOGRAPHER, Role.VIDEOMAKER)

# Needed before a profile can be published, per role (where to fix it differs).
PUBLISH_REQUIREMENTS = {
    Role.MODEL: {
        'country': 'Add your country (My profile).',
        'city': 'Add your city (My profile).',
        'specializations': 'Choose at least one modeling category (My career).',
        'profile_photo': 'Add a profile photo (My profile).',
    },
    Role.PHOTOGRAPHER: {
        'country': 'Add your country (Overview).',
        'city': 'Add your city (Overview).',
        'specializations': 'Choose at least one specialization (Overview).',
        'profile_photo': 'Add a profile photo (Overview).',
    },
    Role.VIDEOMAKER: {
        'country': 'Add your country (Overview).',
        'city': 'Add your city (Overview).',
        'specializations': 'Choose at least one specialization (Overview).',
        'profile_photo': 'Add a profile photo (Overview).',
    },
}


def profile_of(user):
    """The role's own profile row (ModelProfile, PhotographerProfile, VideomakerProfile)."""
    return getattr(user, f'{user.role}profile')


def profile_serializer_class(user):
    from profiles.serializers import (
        ModelProfileSerializer,
        PhotographerProfileSerializer,
        VideomakerProfileSerializer,
    )

    return {
        Role.MODEL: ModelProfileSerializer,
        Role.PHOTOGRAPHER: PhotographerProfileSerializer,
        Role.VIDEOMAKER: VideomakerProfileSerializer,
    }[user.role]


def has_measurements(user) -> bool:
    return user.role == Role.MODEL


# ---------- Files ----------


def file_in_use(name: str) -> bool:
    return (
        MediaItem.objects.filter(image=name).exists()
        or MediaItem.objects.filter(video=name).exists()
        or PublishedMedia.objects.filter(file=name).exists()
        or PublishedMedia.objects.filter(video=name).exists()
    )


def release_file(name: str) -> None:
    """Deletes a stored image once neither the draft nor the published profile
    uses it. Call after the change that dropped the reference has committed."""
    if not name:
        return

    def cleanup():
        if not file_in_use(name):
            default_storage.delete(name)

    transaction.on_commit(cleanup)


# ---------- Draft version ----------


def draft_state(user) -> DraftState:
    state, _ = DraftState.objects.get_or_create(user=user)
    return state


def touch_draft(user) -> DraftState:
    """Records a saved change to the draft (roles with a dashboard only)."""
    if user.role not in DASHBOARD_ROLES:
        return None
    state = draft_state(user)
    state.version += 1
    state.saved_at = timezone.now()
    state.save(update_fields=['version', 'saved_at'])
    return state


# ---------- Content ----------


def draft_content(user) -> dict:
    """Everything the user can publish, including visibility settings, in a
    stable JSON shape. Media is listed separately (draft_media)."""
    from profiles.serializers import MeasurementsSerializer

    content = {
        'display_name': user.display_name,
        'profile': json.loads(json.dumps(profile_serializer_class(user)(profile_of(user)).data)),
    }
    if has_measurements(user):
        content['measurements'] = json.loads(json.dumps(MeasurementsSerializer(user.measurements).data))
    return content


def media_entry(item) -> dict:
    """Comparable description of one image (draft or published)."""
    name = item.image.name if isinstance(item, MediaItem) else item.file
    entry = {field: getattr(item, field) for field in MEDIA_FIELDS}
    entry['id'] = str(item.pk if isinstance(item, MediaItem) else item.source_id)
    entry['file'] = name
    return entry


def fingerprint(content: dict, media: list[dict]) -> str:
    raw = json.dumps({'content': content, 'media': sorted(media, key=lambda m: m['id'])}, sort_keys=True)
    return hashlib.sha256(raw.encode()).hexdigest()


def published_of(user):
    """The published version, read fresh (not the cached reverse relation)."""
    return PublishedProfile.objects.filter(user=user).first()


def has_unpublished_changes(user) -> bool:
    published = published_of(user)
    draft = fingerprint(draft_content(user), [media_entry(m) for m in user.media.all()])
    if published is None:
        return True
    return draft != fingerprint(published.content, [media_entry(m) for m in user.published_media.all()])


def confirmed_agencies(user) -> list[str]:
    """Agencies the model has accepted an invitation from (not self-reported text)."""
    accepted = AgencyInvitation.objects.filter(invitee=user, status=AgencyInvitation.Status.ACCEPTED)
    names = []
    for invitation in accepted.select_related('agency'):
        profile = getattr(invitation.agency, 'agencyprofile', None)
        if profile and profile.agency_name and profile.agency_name not in names:
            names.append(profile.agency_name)
    return names


def age_of(user):
    birth = user.date_of_birth
    if not birth:
        return None
    today = timezone.localdate()
    return today.year - birth.year - ((today.month, today.day) < (birth.month, birth.day))


def live_fields(user) -> dict:
    """Public fields that change outside the draft, so they're added when the
    profile is served rather than frozen at publish time."""
    return {'confirmed_agencies': confirmed_agencies(user), 'age': age_of(user)}


def _label(choices, value):
    return dict(choices).get(value, value) if value else ''


def public_view(user, content: dict, media: list[dict], media_url, blurred_url=None, video_url=None) -> dict:
    """What clients see, built from content + media by every visibility rule.
    `media_url(entry)` gives the URL for an image and `video_url(entry)` for a
    video; exclusive items only get `blurred_url(entry)`, a blurred copy of the
    image or poster, until premium membership exists."""
    from profiles.models import Specialization

    profile = content['profile']
    measurements = content.get('measurements') or {}
    hidden = set(measurements.get('hidden_fields') or [])
    spec_labels = dict(Specialization.objects.filter(role=user.role).values_list('slug', 'label'))

    public_media = [m for m in media if m['is_public']]

    def single(kind):
        found = [m for m in public_media if m['kind'] == kind]
        return image(found[0]) if found else None

    def image(m):
        return {
            'id': m['id'], 'url': media_url(m), 'width': m['width'], 'height': m['height'],
            'title': m['title'], 'description': m['description'], 'credits': m['credits'],
            'copyright_notice': m['copyright_notice'], 'project_credits': m['project_credits'],
            'is_main': m['is_main'], 'focal_x': m['focal_x'], 'focal_y': m['focal_y'],
            'video_url': (video_url or public_video_url)(m) if m.get('video') else '',
        }

    gallery = sorted(
        (m for m in public_media if m['kind'] in ('headshot', 'full_body', 'portfolio')),
        key=lambda m: ({'headshot': 0, 'full_body': 1, 'portfolio': 2}[m['kind']], m['position']),
    )
    gallery = sorted(gallery, key=lambda m: not m['is_main'])  # main image first, order otherwise kept

    data = {
        'id': str(user.pk),
        'role': user.role,
        'name': content['display_name'] or user.first_name,
        'username': profile.get('username', ''),
        'age': age_of(user),
        # No reviews yet: the profile shows "No ratings yet" until bookings can be rated.
        'rating': None,
        'rating_count': 0,
        'country': profile.get('country', ''),
        'city': profile.get('city', ''),
        'languages': profile.get('languages', []),
        'bio': profile.get('bio', ''),
        'specializations': [spec_labels.get(s, s) for s in profile.get('specializations', [])],
        'other_specialization': profile.get('other_specialization', ''),
        'experience_level': _label(options.EXPERIENCE_LEVELS, profile.get('experience_level')),
        'availability_status': profile.get('availability_status', ''),
        'availability_label': _label(options.AVAILABILITY_STATUS, profile.get('availability_status')),
        'travel_availability': _label(options.TRAVEL_AVAILABILITY, profile.get('travel_availability')),
        'work_locations': profile.get('work_locations', []),
        'links': profile.get('links', []),
        'self_reported_agency': profile.get('agency_affiliation', ''),
        'confirmed_agencies': confirmed_agencies(user),
        'nationality': profile.get('nationality', '') if profile.get('show_nationality') else '',
        'second_nationality': profile.get('second_nationality', '') if profile.get('show_nationality') else '',
        # Photographers are contacted by email, models by phone.
        'phone': user.phone if user.role == Role.MODEL and profile.get('show_phone') and user.phone_verified else '',
        'measurements': None,
        # Photographers only (empty for models).
        'years_experience': profile.get('years_experience'),
        'equipment': profile.get('equipment', ''),
        'profile_photo': single('profile'),
        'cover': single('cover'),
        'gallery': [image(m) for m in gallery],
    }
    if measurements.get('is_public'):
        shown = {f: measurements.get(f) for f in MEASUREMENT_FIELDS if f not in hidden and measurements.get(f)}
        for field, choices in (
            ('clothing_size', options.CLOTHING_SIZES),
            ('hair_color', options.HAIR_COLORS),
            ('eye_color', options.EYE_COLORS),
        ):
            if field in shown:
                shown[field] = _label(choices, shown[field])
        data['measurements'] = shown or None
    if user.role in CREATIVE_ROLES:
        data['email'] = user.email if profile.get('show_email') else ''
        exclusive = sorted((m for m in public_media if m['kind'] == 'exclusive'), key=lambda m: m['position'])
        data['exclusive_count'] = len(exclusive)
        data['exclusive'] = [
            {
                'id': m['id'], 'url': (blurred_url or public_blurred_url)(m), 'width': m['width'],
                'height': m['height'], 'is_video': bool(m.get('video')),
            }
            for m in exclusive
        ]
    if user.role == Role.VIDEOMAKER:
        # Shown like other profiles' links (the Instagram one also in the header).
        data['links'] = [
            {'label': label, 'url': profile.get(field)}
            for field, label in (('instagram_url', 'Instagram'), ('youtube_url', 'YouTube'), ('vimeo_url', 'Vimeo'))
            if profile.get(field)
        ]
        # Videographers' portfolio is videos only (registration stills stay off it).
        data['gallery'] = [g for g, m in zip(data['gallery'], gallery) if m.get('video')]
    return data


def publish_problems(user) -> dict:
    profile = profile_of(user)
    messages = PUBLISH_REQUIREMENTS[user.role]
    problems = {}
    if not profile.country:
        problems['country'] = messages['country']
    if not profile.city:
        problems['city'] = messages['city']
    if not profile.specializations.exists():
        problems['specializations'] = messages['specializations']
    if not user.media.filter(kind=MediaItem.Kind.PROFILE, is_public=True).exists():
        problems['profile_photo'] = messages['profile_photo']
    return problems


def public_media_url(entry: dict) -> str:
    return f"/api/public/media/{entry['published_id']}/"


def public_video_url(entry: dict) -> str:
    return f"/api/public/media/{entry['published_id']}/video/"


def public_blurred_url(entry: dict) -> str:
    from profiles.images import BLUR_VERSION

    return f"/api/public/media/{entry['published_id']}/blurred/?b={BLUR_VERSION}"


@transaction.atomic
def publish(user) -> PublishedProfile:
    """Makes the current draft the public profile. Old published files that the
    new version no longer uses are cleaned up after commit."""
    content = draft_content(user)
    old_files = set(user.published_media.values_list('file', flat=True))
    old_files |= set(user.published_media.exclude(video='').values_list('video', flat=True))
    user.published_media.all().delete()

    entries = []
    for item in user.media.all():
        twin = PublishedMedia.objects.create(
            user=user, source_id=item.pk, file=item.image.name, **{f: getattr(item, f) for f in MEDIA_FIELDS}
        )
        entry = media_entry(item)
        entry['published_id'] = str(twin.pk)
        entries.append(entry)

    published, _ = PublishedProfile.objects.update_or_create(
        user=user,
        defaults={
            'content': content,
            'public_data': public_view(user, content, entries, public_media_url),
            'published_at': timezone.now(),
        },
    )
    profile = profile_of(user)
    if not profile.is_published:
        profile.is_published = True
        profile.save(update_fields=['is_published'])
    for name in old_files:
        release_file(name)
    return published


@transaction.atomic
def discard(user) -> None:
    """Restores the draft to the published version. Published files are never
    touched; files only the draft used are cleaned up after commit."""
    from profiles.serializers import MeasurementsSerializer

    published = published_of(user)
    content = published.content
    profile = profile_of(user)

    user.display_name = content['display_name']
    user.save(update_fields=['display_name'])
    profile_data = dict(content['profile'])
    # The published username may have been taken by someone else since.
    username = profile_data.get('username')
    if username and type(profile).objects.filter(username=username).exclude(pk=profile.pk).exists():
        profile_data['username'] = ''
    profile_serializer = profile_serializer_class(user)(profile, data=profile_data, partial=True)
    profile_serializer.is_valid(raise_exception=True)
    profile_serializer.save()
    if has_measurements(user) and 'measurements' in content:
        measurements = MeasurementsSerializer(user.measurements, data=content['measurements'], partial=True)
        measurements.is_valid(raise_exception=True)
        measurements.save()

    draft_files = set(user.media.values_list('image', flat=True))
    draft_files |= set(user.media.exclude(video='').values_list('video', flat=True))
    user.media.all().delete()
    for twin in user.published_media.all():
        item = MediaItem(id=twin.source_id, user=user, **{f: getattr(twin, f) for f in MEDIA_FIELDS})
        item.image.name = twin.file
        item.save()
    for name in draft_files:
        release_file(name)
    touch_draft(user)
