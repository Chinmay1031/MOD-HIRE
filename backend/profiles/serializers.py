import re
from datetime import date
from urllib.parse import urlparse

from django.contrib.auth import get_user_model
from django.contrib.auth.password_validation import validate_password
from django.core.exceptions import ValidationError as DjangoValidationError
from django.db import transaction
from rest_framework import serializers

from accounts.models import (
    MINIMUM_AGE,
    REGISTRATION_ROLES,
    ROLES_REQUIRING_BIRTH_DATE,
    ROLES_REQUIRING_PHONE_VERIFICATION,
    ROLES_WITH_VERIFIED_PROFILE_PHONE,
    Consent,
    Role,
    age_on,
)
from accounts.phone import mask_phone, normalize_phone
from legal.consents import version_label

from . import options
from .models import (
    PROFILE_MODELS,
    AgencyInvitation,
    AgencyProfile,
    ClientProfile,
    MediaItem,
    ModelMeasurements,
    ModelProfile,
    PhotographerProfile,
    Specialization,
    VideoLink,
    VideomakerProfile,
)

User = get_user_model()

PHONE_RE = re.compile(r'^\+?[0-9 ()\-.]{6,20}$')
MAX_PROFILE_LINKS = 6
USERNAME_RE = re.compile(r'[a-z0-9_][a-z0-9._]{2,29}')
MEASUREMENT_VALUE_FIELDS = [
    'height_cm', 'bust_cm', 'waist_cm', 'hips_cm', 'clothing_size', 'shoe_size_eu', 'hair_color', 'eye_color',
]


# ---------- Shared field helpers ----------


class TagListField(serializers.ListField):
    """Short free-text list (languages, locations): trimmed, de-duplicated, capped."""

    def __init__(self, **kwargs):
        kwargs.setdefault('child', serializers.CharField(max_length=60, trim_whitespace=True))
        kwargs.setdefault('max_length', 10)
        kwargs.setdefault('required', False)
        super().__init__(**kwargs)

    def to_internal_value(self, data):
        values = super().to_internal_value(data)
        seen, result = set(), []
        for value in values:
            key = value.casefold()
            if value and key not in seen:
                seen.add(key)
                result.append(value)
        return result


def specializations_field(role):
    return serializers.SlugRelatedField(
        many=True,
        slug_field='slug',
        queryset=Specialization.objects.filter(role=role, is_active=True),
        required=False,
    )


def check_country(value):
    if value and value not in options.COUNTRY_CODES:
        raise serializers.ValidationError('Choose a country from the list.')
    return value


def check_phone(value):
    if value and not PHONE_RE.match(value):
        raise serializers.ValidationError('Enter a valid phone number, e.g. +39 333 123 4567.')
    return value


def check_site_url(value, hosts, site):
    """An https link to one site (Instagram, YouTube or Vimeo)."""
    if not value:
        return value
    parsed = urlparse(value)
    if parsed.scheme != 'https' or parsed.hostname not in hosts:
        raise serializers.ValidationError(f'Use an https link from {site}.')
    return value


def check_video_url(value):
    if not value:
        return value
    parsed = urlparse(value)
    if parsed.scheme != 'https' or parsed.hostname not in options.VIDEO_HOSTS:
        raise serializers.ValidationError('Use an https link from YouTube or Vimeo.')
    return value


class ProfileFieldsMixin:
    def validate_country(self, value):
        return check_country(value)

    def validate_nationality(self, value):
        return check_country(value)

    def validate_phone(self, value):
        return check_phone(value)


# ---------- Account creation ----------


class RegistrationSerializer(serializers.Serializer):
    role = serializers.ChoiceField(choices=[(r.value, r.label) for r in REGISTRATION_ROLES])
    client_type = serializers.ChoiceField(choices=options.CLIENT_TYPES, required=False)
    first_name = serializers.CharField(max_length=150)
    last_name = serializers.CharField(max_length=150)
    display_name = serializers.CharField(max_length=120, required=False, allow_blank=True)
    email = serializers.EmailField(max_length=254)
    password = serializers.CharField(write_only=True, max_length=128, trim_whitespace=False)
    date_of_birth = serializers.DateField(required=False, allow_null=True)
    phone = serializers.CharField(max_length=32, required=False, allow_blank=True)
    representative_role = serializers.CharField(max_length=100, required=False, allow_blank=True)
    agency_name = serializers.CharField(max_length=150, required=False, allow_blank=True)
    company_name = serializers.CharField(max_length=150, required=False, allow_blank=True)
    accept_terms = serializers.BooleanField()
    accept_privacy = serializers.BooleanField()
    marketing_opt_in = serializers.BooleanField(default=False)

    def validate_email(self, value):
        value = value.strip().lower()
        if User.objects.filter(email__iexact=value).exists():
            raise serializers.ValidationError('An account with this email address already exists.')
        return value

    def validate(self, attrs):
        errors = {}
        role = attrs['role']

        if role in ROLES_REQUIRING_BIRTH_DATE:
            birth = attrs.get('date_of_birth')
            today = date.today()
            if not birth:
                errors['date_of_birth'] = 'Date of birth is required.'
            elif birth > today or age_on(birth, today) > 120:
                errors['date_of_birth'] = 'Enter a valid date of birth.'
            elif age_on(birth, today) < MINIMUM_AGE:
                errors['date_of_birth'] = f'You must be at least {MINIMUM_AGE} to register.'
        else:
            # Not collected for agencies and clients.
            attrs.pop('date_of_birth', None)

        if role in ROLES_REQUIRING_PHONE_VERIFICATION:
            phone = normalize_phone(attrs.get('phone', ''))
            if not attrs.get('phone', '').strip():
                errors['phone'] = 'Mobile number is required.'
            elif phone is None:
                errors['phone'] = 'Enter the full number with country code, e.g. +39 333 123 4567.'
            else:
                attrs['phone'] = phone
        else:
            # Clients give a phone number later, in their profile.
            attrs.pop('phone', None)

        if role == Role.CLIENT:
            if not attrs.get('client_type'):
                errors['client_type'] = 'Choose how you will use HIRE.MOD.'
            elif attrs['client_type'] == 'company' and not attrs.get('company_name', '').strip():
                errors['company_name'] = 'Company name is required.'
        if role == Role.AGENCY:
            if not attrs.get('agency_name', '').strip():
                errors['agency_name'] = 'Agency name is required.'
            if not attrs.get('representative_role', '').strip():
                errors['representative_role'] = 'Your role within the agency is required.'

        if not attrs.get('accept_terms'):
            errors['accept_terms'] = 'You need to accept the terms of service.'
        if not attrs.get('accept_privacy'):
            errors['accept_privacy'] = 'You need to acknowledge the privacy policy.'

        candidate = User(
            email=attrs.get('email', ''),
            first_name=attrs.get('first_name', ''),
            last_name=attrs.get('last_name', ''),
        )
        try:
            validate_password(attrs['password'], user=candidate)
        except DjangoValidationError as exc:
            errors['password'] = list(exc.messages)

        if errors:
            raise serializers.ValidationError(errors)
        return attrs

    @transaction.atomic
    def create(self, data):
        role = data['role']
        user = User.objects.create_user(
            email=data['email'],
            password=data['password'],
            role=role,
            first_name=data['first_name'].strip(),
            last_name=data['last_name'].strip(),
            display_name=data.get('display_name', '').strip(),
            date_of_birth=data.get('date_of_birth'),
            phone=data.get('phone', ''),
            onboarding_step='account',
        )

        profile_fields = {}
        if role in ROLES_WITH_VERIFIED_PROFILE_PHONE:
            # The profile's contact number (hidden unless show_phone) is the verified one.
            profile_fields = {'phone': data['phone']}
        if role == Role.AGENCY:
            profile_fields = {
                'agency_name': data['agency_name'].strip(),
                'representative_role': data['representative_role'].strip(),
            }
        elif role == Role.CLIENT:
            profile_fields = {
                'client_type': data['client_type'],
                'company_name': data.get('company_name', '').strip(),
            }
        PROFILE_MODELS[role].objects.create(user=user, **profile_fields)
        if role == Role.MODEL:
            ModelMeasurements.objects.create(user=user)

        # Each consent separately, against the version of its own document.
        Consent.objects.bulk_create(
            [
                Consent(user=user, kind=kind, granted=granted, document_version=version_label(kind))
                for kind, granted in (
                    (Consent.Kind.TERMS, True),
                    (Consent.Kind.PRIVACY, True),
                    (Consent.Kind.MARKETING, data.get('marketing_opt_in', False)),
                )
            ]
        )
        return user


# ---------- Role profiles ----------


class ModelProfileSerializer(ProfileFieldsMixin, serializers.ModelSerializer):
    languages = TagListField()
    work_locations = TagListField()
    specializations = specializations_field('model')

    class Meta:
        model = ModelProfile
        # No 'phone': the profile's number is the one verified at sign-up.
        fields = [
            'country', 'city', 'show_phone', 'nationality', 'second_nationality', 'show_nationality',
            'languages', 'agency_affiliation', 'specializations', 'other_specialization',
            'experience_level', 'bio', 'travel_availability', 'work_locations', 'availability_status',
            'links', 'username',
        ]

    def validate_second_nationality(self, value):
        return check_country(value)

    def validate(self, attrs):
        attrs = super().validate(attrs)
        get = lambda name: attrs.get(name, getattr(self.instance, name, ''))
        if get('second_nationality') and get('second_nationality') == get('nationality'):
            raise serializers.ValidationError({'second_nationality': 'Choose a different country from your first nationality.'})
        return attrs

    def validate_username(self, value):
        """Instagram-style handle: letters, numbers, dots and underscores; stored lowercase."""
        value = value.strip().lstrip('@').lower()
        if not value:
            return ''
        if not USERNAME_RE.fullmatch(value) or '..' in value or value.endswith('.'):
            raise serializers.ValidationError(
                'Use 3–30 letters, numbers, dots or underscores (no dot at the start or end).'
            )
        taken = ModelProfile.objects.filter(username=value)
        if self.instance is not None:
            taken = taken.exclude(pk=self.instance.pk)
        if taken.exists():
            raise serializers.ValidationError('This username is already taken.')
        return value

    def validate_links(self, value):
        """Up to 6 professional links: [{label, url}] with http(s) URLs."""
        if not isinstance(value, list) or len(value) > MAX_PROFILE_LINKS:
            raise serializers.ValidationError(f'Add up to {MAX_PROFILE_LINKS} links.')
        cleaned = []
        for link in value:
            if not isinstance(link, dict):
                raise serializers.ValidationError('Each link needs a label and a URL.')
            label = str(link.get('label', '')).strip()[:60]
            url = str(link.get('url', '')).strip()
            if not url and not label:
                continue
            parsed = urlparse(url)
            if parsed.scheme not in ('http', 'https') or not parsed.hostname or len(url) > 300:
                raise serializers.ValidationError('Use full links starting with https://')
            cleaned.append({'label': label or parsed.hostname, 'url': url})
        return cleaned


class PhotographerProfileSerializer(ProfileFieldsMixin, serializers.ModelSerializer):
    languages = TagListField()
    work_locations = TagListField()
    specializations = specializations_field('photographer')
    # Multi-select: own studio, can book one, outside locations — any combination.
    studio_availability = serializers.ListField(
        child=serializers.ChoiceField(choices=options.STUDIO_AVAILABILITY), required=False, max_length=3
    )
    years_experience = serializers.IntegerField(min_value=0, max_value=70, required=False, allow_null=True)

    class Meta:
        model = PhotographerProfile
        # No 'phone': the profile's number is the one verified at sign-up.
        fields = [
            'country', 'city', 'show_phone', 'languages', 'years_experience',
            'specializations', 'other_specialization', 'bio', 'travel_availability',
            'work_locations', 'studio_availability', 'equipment', 'show_email',
        ]

    def validate_studio_availability(self, value):
        return list(dict.fromkeys(value))


class VideomakerProfileSerializer(ProfileFieldsMixin, serializers.ModelSerializer):
    languages = TagListField()
    work_locations = TagListField()
    specializations = specializations_field('videomaker')
    years_experience = serializers.IntegerField(min_value=0, max_value=70, required=False, allow_null=True)

    class Meta:
        model = VideomakerProfile
        # No 'phone': the profile's number is the one verified at sign-up.
        fields = [
            'country', 'city', 'show_phone', 'languages', 'years_experience',
            'specializations', 'other_specialization', 'bio', 'travel_availability',
            'work_locations', 'equipment', 'instagram_url', 'youtube_url', 'vimeo_url', 'show_email',
        ]

    def validate_instagram_url(self, value):
        return check_site_url(value, options.INSTAGRAM_HOSTS, 'Instagram')

    def validate_youtube_url(self, value):
        return check_site_url(value, {h for h, site in options.VIDEO_HOSTS.items() if site == 'youtube'}, 'YouTube')

    def validate_vimeo_url(self, value):
        return check_site_url(value, {h for h, site in options.VIDEO_HOSTS.items() if site == 'vimeo'}, 'Vimeo')


class AgencyProfileSerializer(ProfileFieldsMixin, serializers.ModelSerializer):
    operating_locations = TagListField()
    specializations = specializations_field('agency')
    boards = serializers.ListField(
        child=serializers.ChoiceField(choices=options.AGENCY_BOARDS),
        required=False,
        max_length=len(options.AGENCY_BOARDS),
    )
    business_categories = serializers.ListField(
        child=serializers.ChoiceField(choices=options.AGENCY_BUSINESS_CATEGORIES),
        required=False,
        max_length=len(options.AGENCY_BUSINESS_CATEGORIES),
    )

    class Meta:
        model = AgencyProfile
        fields = [
            'representative_role', 'agency_name', 'country', 'city', 'address', 'phone',
            'show_phone', 'website', 'agency_type', 'boards', 'business_categories',
            'registration_number', 'description',
            'specializations', 'operating_locations', 'public_email', 'verification_status',
        ]
        read_only_fields = ['verification_status']

    def validate_boards(self, value):
        return list(dict.fromkeys(value))

    def validate_business_categories(self, value):
        return list(dict.fromkeys(value))


class ClientProfileSerializer(ProfileFieldsMixin, serializers.ModelSerializer):
    class Meta:
        model = ClientProfile
        fields = [
            'client_type', 'company_name', 'country', 'city', 'phone', 'website',
            'business_category', 'description', 'registration_number',
        ]
        read_only_fields = ['client_type']


PROFILE_SERIALIZERS = {
    'model': ModelProfileSerializer,
    'photographer': PhotographerProfileSerializer,
    'videomaker': VideomakerProfileSerializer,
    'agency': AgencyProfileSerializer,
    'client': ClientProfileSerializer,
}


class MeasurementsSerializer(serializers.ModelSerializer):
    # Realistic ranges, in centimetres / EU sizes.
    height_cm = serializers.DecimalField(4, 1, min_value=120, max_value=220, required=False, allow_null=True)
    bust_cm = serializers.DecimalField(4, 1, min_value=60, max_value=160, required=False, allow_null=True)
    waist_cm = serializers.DecimalField(4, 1, min_value=40, max_value=150, required=False, allow_null=True)
    hips_cm = serializers.DecimalField(4, 1, min_value=60, max_value=170, required=False, allow_null=True)
    shoe_size_eu = serializers.DecimalField(3, 1, min_value=30, max_value=52, required=False, allow_null=True)

    class Meta:
        model = ModelMeasurements
        fields = [
            'height_cm', 'bust_cm', 'waist_cm', 'hips_cm', 'clothing_size',
            'shoe_size_eu', 'hair_color', 'eye_color', 'is_public', 'hidden_fields',
        ]

    def validate_hidden_fields(self, value):
        if not isinstance(value, list) or any(v not in MEASUREMENT_VALUE_FIELDS for v in value):
            raise serializers.ValidationError('Unknown measurement.')
        return sorted(set(value))


# ---------- Media ----------


class MediaItemSerializer(serializers.ModelSerializer):
    url = serializers.SerializerMethodField()
    video_url = serializers.SerializerMethodField()
    focal_x = serializers.IntegerField(min_value=0, max_value=100, required=False)
    focal_y = serializers.IntegerField(min_value=0, max_value=100, required=False)

    class Meta:
        model = MediaItem
        fields = [
            'id', 'kind', 'url', 'width', 'height', 'title', 'description', 'copyright_notice', 'credits',
            'project_credits', 'is_public', 'is_main', 'focal_x', 'focal_y', 'position', 'video_url',
        ]
        read_only_fields = ['id', 'kind', 'url', 'width', 'height', 'position', 'video_url']

    def get_url(self, obj):
        # Served only to the owner (views.media_file); `v` changes when the file
        # does (crop, replace), so browsers don't show a cached old version.
        version = obj.image.name.rsplit('/', 1)[-1].split('.')[0][:8]
        return f'/api/media/{obj.pk}/file/?v={version}'

    def get_video_url(self, obj):
        # Owner only, like the poster (dashboard.views.draft_video).
        return f'/api/dashboard/media/{obj.pk}/video/' if obj.video else ''


class VideoLinkSerializer(serializers.ModelSerializer):
    class Meta:
        model = VideoLink
        fields = ['id', 'url', 'platform', 'title', 'description', 'credits', 'position']
        read_only_fields = ['id', 'platform', 'position']

    def validate_url(self, value):
        return check_video_url(value)


# ---------- Agency invitations ----------


class InvitationSerializer(serializers.ModelSerializer):
    agency_name = serializers.SerializerMethodField()

    class Meta:
        model = AgencyInvitation
        fields = ['id', 'email', 'invited_role', 'status', 'agency_name', 'created_at', 'responded_at']
        read_only_fields = ['id', 'status', 'agency_name', 'created_at', 'responded_at']

    def get_agency_name(self, obj):
        profile = getattr(obj.agency, 'agencyprofile', None)
        return profile.agency_name if profile else ''

    def validate_email(self, value):
        value = value.strip().lower()
        request = self.context['request']
        agency = self.context.get('agency', request.user)
        if value in (request.user.email.lower(), agency.email.lower()):
            raise serializers.ValidationError('You cannot invite your own account.')
        if AgencyInvitation.objects.filter(
            agency=agency, email__iexact=value, status=AgencyInvitation.Status.PENDING
        ).exists():
            raise serializers.ValidationError('There is already a pending invitation for this email.')
        return value


# ---------- Read model for resuming onboarding ----------


def serialize_onboarding(user):
    profile = PROFILE_MODELS[user.role].objects.get(user=user)
    data = {
        'user': {
            'id': str(user.pk),
            'role': user.role,
            'email': user.email,
            'first_name': user.first_name,
            'last_name': user.last_name,
            'display_name': user.display_name,
            'date_of_birth': user.date_of_birth.isoformat() if user.date_of_birth else None,
            'email_verified': user.email_verified,
            'phone': mask_phone(user.phone) if user.phone else '',
            'phone_verified': user.phone_verified,
            'contact_verified': user.contact_verified,
            'phone_verification_required': user.role in ROLES_REQUIRING_PHONE_VERIFICATION,
            'onboarding_step': user.onboarding_step,
            'onboarding_completed': user.onboarding_completed_at is not None,
        },
        'profile': PROFILE_SERIALIZERS[user.role](profile).data,
        'media': MediaItemSerializer(user.media.all(), many=True).data,
        'videos': VideoLinkSerializer(user.videos.all(), many=True).data,
    }
    if user.role == Role.MODEL:
        data['measurements'] = MeasurementsSerializer(user.measurements).data
    if user.role == Role.AGENCY:
        data['invitations'] = InvitationSerializer(user.sent_invitations.all(), many=True).data
    return data
