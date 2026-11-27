"""
Account identity only: who someone is and how they sign in.

Professional details live in the `profiles` app so they can be edited and
shown publicly without touching identity data (email, date of birth).
"""
import uuid
from datetime import date

from django.contrib.auth.models import AbstractUser, BaseUserManager
from django.db import models
from django.db.models.functions import Lower

MINIMUM_AGE = 18


class Role(models.TextChoices):
    MODEL = 'model', 'Model'
    PHOTOGRAPHER = 'photographer', 'Photographer'
    VIDEOMAKER = 'videomaker', 'Videomaker'
    AGENCY = 'agency', 'Agency'
    CLIENT = 'client', 'Client'
    # A person working inside an agency, invited by it (agency.TeamMember.user).
    # Never created through public registration.
    STAFF = 'staff', 'Agency team member'


# Roles anyone can sign up for on the registration page.
REGISTRATION_ROLES = [Role.MODEL, Role.PHOTOGRAPHER, Role.VIDEOMAKER, Role.AGENCY, Role.CLIENT]


# Roles whose account holder must give a date of birth and be an adult.
ROLES_REQUIRING_BIRTH_DATE = {Role.MODEL, Role.PHOTOGRAPHER, Role.VIDEOMAKER}


def age_on(birth_date: date, today: date) -> int:
    had_birthday = (today.month, today.day) >= (birth_date.month, birth_date.day)
    return today.year - birth_date.year - (0 if had_birthday else 1)


class UserManager(BaseUserManager):
    use_in_migrations = True

    def _create_user(self, email, password, **extra_fields):
        if not email:
            raise ValueError('An email address is required.')
        email = self.normalize_email(email).lower()
        user = self.model(email=email, **extra_fields)
        user.set_password(password)
        user.save(using=self._db)
        return user

    def create_user(self, email, password=None, **extra_fields):
        extra_fields.setdefault('is_staff', False)
        extra_fields.setdefault('is_superuser', False)
        return self._create_user(email, password, **extra_fields)

    def create_superuser(self, email, password=None, **extra_fields):
        extra_fields.setdefault('is_staff', True)
        extra_fields.setdefault('is_superuser', True)
        return self._create_user(email, password, **extra_fields)


class User(AbstractUser):
    username = None
    id = models.UUIDField(primary_key=True, default=uuid.uuid4, editable=False)
    # unique=True is required by Django for USERNAME_FIELD; the Lower() constraint
    # below additionally blocks the same address in a different case.
    email = models.EmailField('email address', unique=True)
    role = models.CharField(max_length=20, choices=Role.choices)
    # Public-facing name (e.g. a model's professional name). Optional.
    display_name = models.CharField(max_length=120, blank=True)
    # Private: never part of a public profile.
    date_of_birth = models.DateField(null=True, blank=True)
    email_verified_at = models.DateTimeField(null=True, blank=True)
    # Mobile number in international format (+393331234567). Private.
    phone = models.CharField(max_length=16, blank=True)
    phone_verified_at = models.DateTimeField(null=True, blank=True)
    # Last onboarding step the user saved, so onboarding can be resumed.
    onboarding_step = models.CharField(max_length=40, blank=True)
    onboarding_completed_at = models.DateTimeField(null=True, blank=True)

    USERNAME_FIELD = 'email'
    REQUIRED_FIELDS = []

    objects = UserManager()

    class Meta:
        constraints = [
            models.UniqueConstraint(Lower('email'), name='unique_user_email_ci'),
            # Phone numbers are deliberately not unique: one person can hold
            # several accounts (e.g. model and photographer) with the same number.
        ]

    def __str__(self):
        return self.email

    @property
    def email_verified(self) -> bool:
        return self.email_verified_at is not None

    @property
    def phone_verified(self) -> bool:
        return self.phone_verified_at is not None

    @property
    def contact_verified(self) -> bool:
        """Models verify by SMS or email code; either one completes the verify step."""
        return self.phone_verified or self.email_verified


# Roles that give a mobile number at sign-up and verify it (or their email) by
# one-time code before the rest of registration.
ROLES_REQUIRING_PHONE_VERIFICATION = {Role.MODEL, Role.PHOTOGRAPHER, Role.VIDEOMAKER, Role.AGENCY}

# Roles whose public profile uses that verified mobile as its contact number.
# (An agency's profile phone is the business line, entered separately.)
ROLES_WITH_VERIFIED_PROFILE_PHONE = {Role.MODEL, Role.PHOTOGRAPHER, Role.VIDEOMAKER}


class PhoneVerificationCode(models.Model):
    """A one-time code sent by SMS or email. Only a salted hash of the code is stored."""

    class Channel(models.TextChoices):
        SMS = 'sms', 'Text message'
        EMAIL = 'email', 'Email'

    user = models.ForeignKey(User, on_delete=models.CASCADE, related_name='phone_codes')
    channel = models.CharField(max_length=10, choices=Channel.choices, default=Channel.SMS)
    # The number an SMS code went to; blank for email codes.
    phone = models.CharField(max_length=16, blank=True)
    code_hash = models.CharField(max_length=64)
    created_at = models.DateTimeField(auto_now_add=True)
    expires_at = models.DateTimeField()
    attempts = models.PositiveSmallIntegerField(default=0)
    used_at = models.DateTimeField(null=True, blank=True)

    class Meta:
        ordering = ['-created_at']


class Consent(models.Model):
    """One row per acknowledgement, so the history of what was accepted is kept."""

    class Kind(models.TextChoices):
        TERMS = 'terms', 'Terms of service'
        PRIVACY = 'privacy', 'Privacy policy'
        MARKETING = 'marketing', 'Marketing communications'
        # Kept apart from the Terms: each is given (and withdrawn) on its own.
        IMAGE_AUTHORIZATION = 'image_authorization', 'Image authorisation (model release)'
        NSFW = 'nsfw', 'Nudity / NSFW content'

    user = models.ForeignKey(User, on_delete=models.CASCADE, related_name='consents')
    kind = models.CharField(max_length=30, choices=Kind.choices)
    granted = models.BooleanField()
    document_version = models.CharField(max_length=40)
    recorded_at = models.DateTimeField(auto_now_add=True)

    class Meta:
        ordering = ['-recorded_at']

    def __str__(self):
        return f'{self.user} {self.kind}={self.granted} ({self.document_version})'
