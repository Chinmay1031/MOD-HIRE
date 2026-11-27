"""
Professional profiles, one table per role, plus media and agency invitations.

Privacy defaults: nothing here is public until the user publishes their profile
(`is_published`, which registration never sets), and private contact details
(phone, nationality, measurements) have their own opt-in visibility flags.
"""
import uuid
from pathlib import Path

from django.conf import settings
from django.db import models
from django.db.models import Q

from . import options


class Specialization(models.Model):
    """Configurable from the admin; seeded with defaults after migrate."""

    role = models.CharField(max_length=20)
    slug = models.SlugField(max_length=40)
    label = models.CharField(max_length=80)
    position = models.PositiveSmallIntegerField(default=0)
    is_active = models.BooleanField(default=True)

    class Meta:
        ordering = ['role', 'position', 'label']
        constraints = [models.UniqueConstraint(fields=['role', 'slug'], name='unique_role_specialization')]

    def __str__(self):
        return f'{self.role}: {self.label}'


class BaseProfile(models.Model):
    user = models.OneToOneField(
        settings.AUTH_USER_MODEL, on_delete=models.CASCADE, related_name='%(class)s'
    )
    country = models.CharField(max_length=2, blank=True)
    city = models.CharField(max_length=100, blank=True)
    phone = models.CharField(max_length=32, blank=True)
    show_phone = models.BooleanField(default=False)
    # Only an explicit publish action (not part of registration) sets this.
    is_published = models.BooleanField(default=False)
    created_at = models.DateTimeField(auto_now_add=True)
    updated_at = models.DateTimeField(auto_now=True)

    class Meta:
        abstract = True


class CreativeProfile(BaseProfile):
    """Fields shared by models, photographers and videomakers."""

    languages = models.JSONField(default=list, blank=True)
    specializations = models.ManyToManyField(Specialization, blank=True, related_name='+')
    other_specialization = models.CharField(max_length=100, blank=True)
    bio = models.TextField(max_length=2000, blank=True)
    travel_availability = models.CharField(
        max_length=20, choices=options.TRAVEL_AVAILABILITY, blank=True
    )
    work_locations = models.JSONField(default=list, blank=True)

    class Meta:
        abstract = True


class ModelProfile(CreativeProfile):
    # Public handle shown as @username, Instagram-style. Stored lowercase.
    username = models.CharField(max_length=30, blank=True)
    nationality = models.CharField(max_length=2, blank=True)
    # For dual citizens; shown under the same opt-in as `nationality`.
    second_nationality = models.CharField(max_length=2, blank=True)
    show_nationality = models.BooleanField(default=False)
    # Self-reported text only. A real agency link needs the agency's invitation
    # and the model's acceptance (AgencyInvitation).
    agency_affiliation = models.CharField(max_length=150, blank=True)
    experience_level = models.CharField(max_length=20, choices=options.EXPERIENCE_LEVELS, blank=True)
    availability_status = models.CharField(
        max_length=20, choices=options.AVAILABILITY_STATUS, blank=True
    )
    # Professional links shown on the profile: [{"label": ..., "url": ...}].
    links = models.JSONField(default=list, blank=True)

    class Meta:
        constraints = [
            models.UniqueConstraint(
                fields=['username'], condition=~Q(username=''), name='unique_model_username'
            ),
        ]


class ModelMeasurements(models.Model):
    """Kept apart from identity and profile so it can be edited and shown separately.
    All lengths are stored in centimetres and shoe sizes in EU sizing."""

    user = models.OneToOneField(
        settings.AUTH_USER_MODEL, on_delete=models.CASCADE, related_name='measurements'
    )
    height_cm = models.DecimalField(max_digits=4, decimal_places=1, null=True, blank=True)
    bust_cm = models.DecimalField(max_digits=4, decimal_places=1, null=True, blank=True)
    waist_cm = models.DecimalField(max_digits=4, decimal_places=1, null=True, blank=True)
    hips_cm = models.DecimalField(max_digits=4, decimal_places=1, null=True, blank=True)
    clothing_size = models.CharField(max_length=4, choices=options.CLOTHING_SIZES, blank=True)
    shoe_size_eu = models.DecimalField(max_digits=3, decimal_places=1, null=True, blank=True)
    hair_color = models.CharField(max_length=20, choices=options.HAIR_COLORS, blank=True)
    eye_color = models.CharField(max_length=20, choices=options.EYE_COLORS, blank=True)
    is_public = models.BooleanField(default=False)
    # Individual measurements kept off the public profile even when is_public is on.
    hidden_fields = models.JSONField(default=list, blank=True)
    updated_at = models.DateTimeField(auto_now=True)


class PhotographerProfile(CreativeProfile):
    years_experience = models.PositiveSmallIntegerField(null=True, blank=True)
    # Any combination of options.STUDIO_AVAILABILITY slugs.
    studio_availability = models.JSONField(default=list, blank=True)
    equipment = models.TextField(max_length=1000, blank=True)
    # Photographers show their account email publicly instead of a phone number.
    show_email = models.BooleanField(default=False)


class VideomakerProfile(CreativeProfile):
    years_experience = models.PositiveSmallIntegerField(null=True, blank=True)
    equipment = models.TextField(max_length=1000, blank=True)
    # No longer edited: replaced by the three links below (old values were moved there).
    showreel_url = models.URLField(blank=True)
    instagram_url = models.URLField(blank=True)
    youtube_url = models.URLField(blank=True)
    vimeo_url = models.URLField(blank=True)
    show_email = models.BooleanField(default=False)


class AgencyProfile(BaseProfile):
    class Verification(models.TextChoices):
        PENDING = 'pending', 'Verification pending'
        VERIFIED = 'verified', 'Verified'
        REJECTED = 'rejected', 'Rejected'

    representative_role = models.CharField(max_length=100, blank=True)
    agency_name = models.CharField(max_length=150, blank=True)
    address = models.CharField(max_length=255, blank=True)
    website = models.URLField(blank=True)
    agency_type = models.CharField(max_length=30, choices=options.AGENCY_TYPES, blank=True)
    boards = models.JSONField(default=list, blank=True)
    business_categories = models.JSONField(default=list, blank=True)
    # Private; used only for verification.
    registration_number = models.CharField(max_length=60, blank=True)
    description = models.TextField(max_length=2000, blank=True)
    specializations = models.ManyToManyField(Specialization, blank=True, related_name='+')
    operating_locations = models.JSONField(default=list, blank=True)
    public_email = models.EmailField(blank=True)
    # Changed only by staff after a real check, never by the agency itself.
    verification_status = models.CharField(
        max_length=20, choices=Verification.choices, default=Verification.PENDING
    )


class ClientProfile(BaseProfile):
    client_type = models.CharField(max_length=10, choices=options.CLIENT_TYPES)
    company_name = models.CharField(max_length=150, blank=True)
    website = models.URLField(blank=True)
    business_category = models.CharField(
        max_length=20, choices=options.BUSINESS_CATEGORIES, blank=True
    )
    description = models.TextField(max_length=2000, blank=True)
    registration_number = models.CharField(max_length=60, blank=True)


PROFILE_MODELS = {
    'model': ModelProfile,
    'photographer': PhotographerProfile,
    'videomaker': VideomakerProfile,
    'agency': AgencyProfile,
    'client': ClientProfile,
}


def get_profile(user):
    return PROFILE_MODELS[user.role].objects.get(user=user)


def media_upload_path(instance, filename):
    # Random name: the original filename (which can contain personal data) is dropped.
    ext = Path(filename).suffix.lower()
    return f'portfolio/{instance.user_id}/{uuid.uuid4().hex}{ext}'


class MediaItem(models.Model):
    class Kind(models.TextChoices):
        PROFILE = 'profile', 'Profile photo'
        HEADSHOT = 'headshot', 'Portrait / headshot'
        FULL_BODY = 'full_body', 'Full-body photo'
        PORTFOLIO = 'portfolio', 'Portfolio photo'
        STILL = 'still', 'Video still / thumbnail'
        LOGO = 'logo', 'Logo'
        COVER = 'cover', 'Cover image'
        # Photographers: shown only to premium members (not yet available).
        EXCLUSIVE = 'exclusive', 'Exclusive content'

    # One image per user for these kinds; uploading again replaces it.
    SINGLE_KINDS = {Kind.PROFILE, Kind.HEADSHOT, Kind.FULL_BODY, Kind.LOGO, Kind.COVER}

    id = models.UUIDField(primary_key=True, default=uuid.uuid4, editable=False)
    user = models.ForeignKey(settings.AUTH_USER_MODEL, on_delete=models.CASCADE, related_name='media')
    kind = models.CharField(max_length=20, choices=Kind.choices)
    image = models.ImageField(upload_to=media_upload_path, width_field='width', height_field='height')
    width = models.PositiveIntegerField(default=0)
    height = models.PositiveIntegerField(default=0)
    title = models.CharField(max_length=150, blank=True)
    description = models.CharField(max_length=300, blank=True)
    copyright_notice = models.CharField(max_length=200, blank=True)
    credits = models.CharField(max_length=300, blank=True)
    # Project / client credit, separate from the photographer credit above.
    project_credits = models.CharField(max_length=300, blank=True)
    # Private images are kept on the account but never published.
    is_public = models.BooleanField(default=True)
    # The lead image of a gallery (one per kind).
    is_main = models.BooleanField(default=False)
    # Point to keep in view when the image is shown cropped (0–100 %).
    focal_x = models.PositiveSmallIntegerField(default=50)
    focal_y = models.PositiveSmallIntegerField(default=50)
    position = models.PositiveIntegerField(default=0)
    # Videographers: storage name of the video file; `image` is then its poster frame.
    video = models.CharField(max_length=255, blank=True)
    created_at = models.DateTimeField(auto_now_add=True)

    class Meta:
        ordering = ['kind', 'position', 'created_at']


class VideoLink(models.Model):
    id = models.UUIDField(primary_key=True, default=uuid.uuid4, editable=False)
    user = models.ForeignKey(settings.AUTH_USER_MODEL, on_delete=models.CASCADE, related_name='videos')
    url = models.URLField()
    platform = models.CharField(max_length=20)
    title = models.CharField(max_length=150, blank=True)
    description = models.CharField(max_length=500, blank=True)
    credits = models.CharField(max_length=300, blank=True)
    position = models.PositiveIntegerField(default=0)
    created_at = models.DateTimeField(auto_now_add=True)

    class Meta:
        ordering = ['position', 'created_at']


class AgencyInvitation(models.Model):
    """An agency asks a professional to be represented. Nothing changes on the
    invitee's account unless they accept."""

    class Status(models.TextChoices):
        PENDING = 'pending', 'Pending'
        ACCEPTED = 'accepted', 'Accepted'
        DECLINED = 'declined', 'Declined'
        CANCELLED = 'cancelled', 'Cancelled'

    INVITABLE_ROLES = [('model', 'Model'), ('photographer', 'Photographer'), ('videomaker', 'Videomaker')]

    id = models.UUIDField(primary_key=True, default=uuid.uuid4, editable=False)
    agency = models.ForeignKey(
        settings.AUTH_USER_MODEL, on_delete=models.CASCADE, related_name='sent_invitations'
    )
    email = models.EmailField()
    invited_role = models.CharField(max_length=20, choices=INVITABLE_ROLES)
    status = models.CharField(max_length=20, choices=Status.choices, default=Status.PENDING)
    invitee = models.ForeignKey(
        settings.AUTH_USER_MODEL,
        on_delete=models.SET_NULL,
        null=True,
        blank=True,
        related_name='received_invitations',
    )
    created_at = models.DateTimeField(auto_now_add=True)
    responded_at = models.DateTimeField(null=True, blank=True)

    class Meta:
        ordering = ['-created_at']
        constraints = [
            models.UniqueConstraint(
                fields=['agency', 'email'],
                condition=Q(status='pending'),
                name='one_pending_invitation_per_email',
            )
        ]
