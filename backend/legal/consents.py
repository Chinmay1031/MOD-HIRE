"""
Which document version a consent refers to. Each kind of consent is recorded
separately (accounts.Consent): accepting the Terms never implies marketing,
image authorisation or NSFW consent.
"""
from django.conf import settings

from accounts.models import Consent

from .models import DocumentSlug, LegalDocumentVersion, VersionStatus

# The document each consent is given against.
CONSENT_DOCUMENT = {
    Consent.Kind.TERMS: DocumentSlug.TERMS,
    Consent.Kind.PRIVACY: DocumentSlug.PRIVACY,
    Consent.Kind.MARKETING: DocumentSlug.PRIVACY,
    Consent.Kind.IMAGE_AUTHORIZATION: DocumentSlug.MODEL_RELEASE,
    Consent.Kind.NSFW: DocumentSlug.NSFW,
}

# Must be accepted to use the platform; the others are optional and revocable.
REQUIRED = (Consent.Kind.TERMS, Consent.Kind.PRIVACY)


def current_version(slug, now=None):
    from django.utils import timezone

    now = now or timezone.now()
    return (
        LegalDocumentVersion.objects.filter(document__slug=slug, status=VersionStatus.APPROVED, effective_at__lte=now)
        .order_by('-effective_at', '-approved_at')
        .first()
    )


def version_label(kind) -> str:
    """e.g. "terms@1.2"; until a version is approved, the configured draft label."""
    version = current_version(CONSENT_DOCUMENT[kind])
    return version.label if version else settings.LEGAL_DOCUMENTS_VERSION


def record(user, kind, granted):
    return Consent.objects.create(user=user, kind=kind, granted=granted, document_version=version_label(kind))


def latest_by_kind(user):
    latest = {}
    for consent in user.consents.order_by('-recorded_at', '-pk'):
        latest.setdefault(consent.kind, consent)
    return latest


def pending_acceptance(user):
    """Required documents with a newer approved version than the one accepted."""
    latest = latest_by_kind(user)
    pending = []
    for kind in REQUIRED:
        version = current_version(CONSENT_DOCUMENT[kind])
        accepted = latest.get(kind)
        if version and (not accepted or not accepted.granted or accepted.document_version != version.label):
            pending.append({'kind': kind, 'document': version.document.slug, 'version': version.version})
    return pending
