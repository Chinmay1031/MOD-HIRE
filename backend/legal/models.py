"""
Legal Center documents. Each document has versions written in Markdown
(edited in the Django admin); visitors only ever see the current *approved*
version. Drafts stay private until someone with the `approve` permission
approves them, and approved text can't be changed afterwards — a change is a
new version, so every recorded consent points at the exact text accepted.
"""
import re

from django.conf import settings
from django.core.exceptions import ValidationError
from django.db import models
from django.utils import timezone


class DocumentSlug(models.TextChoices):
    TERMS = 'terms', 'Terms of Service'
    PRIVACY = 'privacy', 'Privacy Policy & GDPR'
    COOKIES = 'cookies', 'Cookie Policy'
    COPYRIGHT = 'copyright', 'Copyright & Image Rights'
    MODEL_RELEASE = 'model-release', 'Model Release & Image Authorization'
    NSFW = 'nsfw', 'Nudity & NSFW Content Regulations'
    CONTRACTS = 'contracts', 'Professional Contracts & Digital Signatures'
    PAYMENTS = 'payments', 'Payments, Commissions & Financial Agreements'
    DISPUTES = 'disputes', 'Disputes, Refunds & Content Reporting'


class LegalDocument(models.Model):
    slug = models.SlugField(max_length=40, unique=True, choices=DocumentSlug.choices)
    title = models.CharField(max_length=160)
    summary = models.CharField(max_length=300, blank=True)
    position = models.PositiveSmallIntegerField(default=0)

    class Meta:
        ordering = ['position']

    def __str__(self):
        return self.title

    def current_version(self, now=None):
        now = now or timezone.now()
        return (
            self.versions.filter(status=VersionStatus.APPROVED, effective_at__lte=now)
            .order_by('-effective_at', '-approved_at')
            .first()
        )


class VersionStatus(models.TextChoices):
    DRAFT = 'draft', 'Draft (not published)'
    APPROVED = 'approved', 'Approved'


class LegalDocumentVersion(models.Model):
    document = models.ForeignKey(LegalDocument, on_delete=models.PROTECT, related_name='versions')
    version = models.CharField(max_length=20, help_text='e.g. 1.0, 1.1')
    body = models.TextField(
        help_text='Markdown: ## for articles, ### for clauses, lists with - or 1., **bold**, [link](https://…).'
    )
    change_note = models.CharField(max_length=300, blank=True)
    status = models.CharField(max_length=10, choices=VersionStatus.choices, default=VersionStatus.DRAFT)
    # When this version takes effect once approved (can be in the future).
    effective_at = models.DateTimeField(null=True, blank=True)
    approved_at = models.DateTimeField(null=True, blank=True)
    approved_by = models.ForeignKey(
        settings.AUTH_USER_MODEL, null=True, blank=True, on_delete=models.SET_NULL, related_name='+'
    )
    created_at = models.DateTimeField(auto_now_add=True)
    updated_at = models.DateTimeField(auto_now=True)

    class Meta:
        ordering = ['document__position', '-created_at']
        constraints = [models.UniqueConstraint(fields=['document', 'version'], name='unique_legal_version')]
        permissions = [('approve_legaldocumentversion', 'Can approve and publish legal document versions')]

    def __str__(self):
        return f'{self.document.slug} v{self.version} ({self.get_status_display()})'

    @property
    def label(self):
        """Stored with each consent: which text, which version."""
        return f'{self.document.slug}@{self.version}'

    def save(self, *args, **kwargs):
        if self.pk:
            before = type(self).objects.filter(pk=self.pk).values('status', 'body', 'version').first()
            if before and before['status'] == VersionStatus.APPROVED and (
                before['body'] != self.body or before['version'] != self.version or self.status != VersionStatus.APPROVED
            ):
                raise ValidationError('An approved version cannot be changed. Create a new version instead.')
        super().save(*args, **kwargs)

    def approve(self, user, effective_at=None, allow_unfilled=False):
        """`allow_unfilled` publishes text that still has template blanks such as
        [EMAIL]: a deliberate decision by whoever runs `approve_legal_version`."""
        if self.status == VersionStatus.APPROVED:
            return
        if MISSING_CONTENT_MARKER in self.body:
            raise ValidationError('This version still contains content marked as missing; it cannot be approved.')
        if (blanks := unfilled_fields(self.body)) and not allow_unfilled:
            raise ValidationError(f'Fill in these fields before approval: {", ".join(blanks[:5])}.')
        now = timezone.now()
        self.status = VersionStatus.APPROVED
        self.approved_at = now
        self.approved_by = user
        self.effective_at = effective_at or self.effective_at or now
        self.save()


# Placeholder text the seed uses; a version containing it can never be approved.
MISSING_CONTENT_MARKER = 'Missing content — needs review'

# Blanks left in a template, e.g. [____] or [EMAIL PRIVACY] (not links, not "[ ]" boxes).
UNFILLED_FIELD = re.compile(r'\[(?:_{2,}|[A-Z][A-Z0-9 /.,’\'-]+)\](?!\()')


def unfilled_fields(body):
    return list(dict.fromkeys(m.group(0) for m in UNFILLED_FIELD.finditer(body)))
