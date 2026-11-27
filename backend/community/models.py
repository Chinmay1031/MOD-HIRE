"""
Content of the shared homepage every signed-in user sees: news and events
(managed by staff in the admin) and HIRE WORK jobs (posted by photographers,
videomakers, agencies and clients; never by models).

Visibility is decided by queries in `queries.py`, never by the client.
"""
import uuid
from datetime import timedelta

from django.conf import settings
from django.db import models
from django.utils import timezone


class NewsCategory(models.TextChoices):
    FASHION = 'fashion', 'Fashion'
    INDUSTRY = 'industry', 'Industry'
    PHOTOGRAPHY = 'photography', 'Photography'
    VIDEO = 'video', 'Video'
    PLATFORM = 'platform', 'HIRE.MOD'


class NewsArticle(models.Model):
    id = models.UUIDField(primary_key=True, default=uuid.uuid4, editable=False)
    title = models.CharField(max_length=160)
    summary = models.CharField(max_length=300, help_text='One or two sentences shown on the card.')
    category = models.CharField(max_length=20, choices=NewsCategory.choices)
    # Re-encoded on upload (admin form), served only to signed-in users.
    cover = models.FileField(upload_to='community/news/', blank=True)
    body = models.TextField(blank=True)
    source_url = models.URLField(blank=True, help_text='Optional link to the original article.')
    is_published = models.BooleanField(default=False)
    # Set on first publish; a future date schedules the article.
    published_at = models.DateTimeField(null=True, blank=True)
    created_at = models.DateTimeField(auto_now_add=True)

    class Meta:
        ordering = ['-published_at']
        indexes = [models.Index(fields=['is_published', '-published_at'], name='news_feed')]

    def __str__(self):
        return self.title

    def save(self, *args, **kwargs):
        if self.is_published and not self.published_at:
            self.published_at = timezone.now()
        super().save(*args, **kwargs)


class EventCategory(models.TextChoices):
    FASHION_WEEK = 'fashion_week', 'Fashion week'
    CASTING = 'casting', 'Casting'
    WORKSHOP = 'workshop', 'Workshop'
    NETWORKING = 'networking', 'Networking'
    EXHIBITION = 'exhibition', 'Exhibition'
    OTHER = 'other', 'Other'


class Event(models.Model):
    id = models.UUIDField(primary_key=True, default=uuid.uuid4, editable=False)
    title = models.CharField(max_length=160)
    summary = models.CharField(max_length=300)
    category = models.CharField(max_length=20, choices=EventCategory.choices)
    image = models.FileField(upload_to='community/events/', blank=True)
    description = models.TextField(blank=True)
    # Stored in UTC; shown in each visitor's own time zone.
    starts_at = models.DateTimeField()
    ends_at = models.DateTimeField(null=True, blank=True)
    is_online = models.BooleanField(default=False)
    venue = models.CharField(max_length=160, blank=True)
    city = models.CharField(max_length=100, blank=True)
    country = models.CharField(max_length=2, blank=True)
    url = models.URLField(blank=True, help_text='Optional page with tickets or details.')
    is_published = models.BooleanField(default=False)
    created_at = models.DateTimeField(auto_now_add=True)

    class Meta:
        ordering = ['starts_at']
        indexes = [models.Index(fields=['is_published', 'starts_at'], name='event_calendar')]

    def __str__(self):
        return self.title


class JobCategory(models.TextChoices):
    """The professional the job is looking for."""
    MODEL = 'model', 'Model'
    PHOTOGRAPHER = 'photographer', 'Photographer'
    VIDEOMAKER = 'videomaker', 'Videomaker'
    OTHER = 'other', 'Other creative'


class JobType(models.TextChoices):
    CAMPAIGN = 'campaign', 'Fashion campaign'
    EDITORIAL = 'editorial', 'Editorial shoot'
    COMMERCIAL = 'commercial', 'Commercial production'
    ECOMMERCE = 'ecommerce', 'E-commerce'
    RUNWAY = 'runway', 'Runway'
    CASTING = 'casting', 'Casting'
    VIDEO = 'video', 'Video production'
    OTHER = 'other', 'Other'


class JobStatus(models.TextChoices):
    DRAFT = 'draft', 'Draft'
    OPEN = 'open', 'Open'
    CLOSED = 'closed', 'Closed'
    FILLED = 'filled', 'Filled'
    CANCELLED = 'cancelled', 'Cancelled'


class BudgetUnit(models.TextChoices):
    TOTAL = 'total', 'in total'
    DAY = 'day', 'per day'
    HOUR = 'hour', 'per hour'


class Pricing(models.TextChoices):
    STANDARD = 'standard', 'Standard job — negotiable price'
    URGENT = 'urgent', 'Urgent job — fixed price'


# An urgent job's shoot must start within this window when it is published.
URGENT_WINDOW = timedelta(hours=72)


class Currency(models.TextChoices):
    EUR = 'EUR', 'EUR'
    USD = 'USD', 'USD'
    GBP = 'GBP', 'GBP'
    CHF = 'CHF', 'CHF'


class Job(models.Model):
    id = models.UUIDField(primary_key=True, default=uuid.uuid4, editable=False)
    # Private: never part of a job card or detail response.
    posted_by = models.ForeignKey(settings.AUTH_USER_MODEL, on_delete=models.CASCADE, related_name='jobs')
    title = models.CharField(max_length=140)
    # Shown publicly; empty keeps the client confidential.
    brand_name = models.CharField(max_length=120, blank=True)
    category = models.CharField(max_length=20, choices=JobCategory.choices)
    job_type = models.CharField(max_length=20, choices=JobType.choices)
    description = models.TextField(max_length=4000)
    city = models.CharField(max_length=100, blank=True)
    country = models.CharField(max_length=2, blank=True)
    is_remote = models.BooleanField(default=False)
    shoot_date = models.DateField(null=True, blank=True)
    # When the work starts and ends; needed to hire (the booking uses them) and
    # for urgent jobs (the 72-hour rule). shoot_date follows shoot_starts_at.
    shoot_starts_at = models.DateTimeField(null=True, blank=True)
    shoot_ends_at = models.DateTimeField(null=True, blank=True)
    requirements = models.TextField(max_length=2000, blank=True)
    pricing = models.CharField(max_length=10, choices=Pricing.choices, default=Pricing.STANDARD)
    # How many professionals the poster will hire.
    positions = models.PositiveSmallIntegerField(default=1)
    # Private jobs come from "Find & Hire": only the invited professionals see them.
    is_private = models.BooleanField(default=False)
    # Applications close at this instant (UTC).
    deadline = models.DateTimeField()
    budget_amount = models.DecimalField(max_digits=10, decimal_places=2, null=True, blank=True)
    currency = models.CharField(max_length=3, choices=Currency.choices, default=Currency.EUR)
    budget_unit = models.CharField(max_length=10, choices=BudgetUnit.choices, default=BudgetUnit.TOTAL)
    show_budget = models.BooleanField(default=True)
    status = models.CharField(max_length=10, choices=JobStatus.choices, default=JobStatus.DRAFT)
    published_at = models.DateTimeField(null=True, blank=True)
    created_at = models.DateTimeField(auto_now_add=True)
    updated_at = models.DateTimeField(auto_now=True)

    class Meta:
        ordering = ['-created_at']
        indexes = [
            models.Index(fields=['status', 'deadline'], name='job_open_deadline'),
            models.Index(fields=['status', '-published_at'], name='job_open_newest'),
        ]

    def __str__(self):
        return self.title

    @property
    def is_urgent(self):
        return self.pricing == Pricing.URGENT

    def save(self, *args, **kwargs):
        if self.shoot_starts_at:
            self.shoot_date = timezone.localtime(self.shoot_starts_at).date()
        if self.status == JobStatus.OPEN and not self.published_at:
            self.published_at = timezone.now()
        super().save(*args, **kwargs)


class PaymentStatus(models.TextChoices):
    PENDING = 'pending', 'Pending'
    CONFIRMED = 'confirmed', 'Confirmed'
    FAILED = 'failed', 'Failed'
    REFUNDED = 'refunded', 'Refunded'


class JobBoost(models.Model):
    """
    A paid promotion window for a job. Only a confirmed payment inside its
    window gives premium placement; the future payment system sets
    `payment_status` (today: staff, in the admin).
    """
    job = models.ForeignKey(Job, on_delete=models.CASCADE, related_name='boosts')
    starts_at = models.DateTimeField(default=timezone.now)
    ends_at = models.DateTimeField()
    payment_status = models.CharField(max_length=10, choices=PaymentStatus.choices, default=PaymentStatus.PENDING)
    payment_reference = models.CharField(max_length=120, blank=True)
    created_at = models.DateTimeField(auto_now_add=True)

    class Meta:
        indexes = [models.Index(fields=['job', 'payment_status', 'ends_at'], name='boost_active')]

    def __str__(self):
        return f'Boost for {self.job} ({self.get_payment_status_display()})'

    @property
    def is_active(self):
        now = timezone.now()
        return self.payment_status == PaymentStatus.CONFIRMED and self.starts_at <= now < self.ends_at


# ---------- Live fashion news (RSS aggregation) ----------


class NewsSource(models.Model):
    """An RSS/Atom feed staff have chosen (and are allowed) to show headlines from."""
    name = models.CharField(max_length=80)
    feed_url = models.URLField(unique=True)
    site_url = models.URLField(blank=True)
    is_active = models.BooleanField(default=True)
    # Never fetched more often than this, whatever the scheduler does.
    min_interval_seconds = models.PositiveIntegerField(default=180)
    # Conditional-request validators from the last answer.
    etag = models.CharField(max_length=255, blank=True)
    last_modified = models.CharField(max_length=64, blank=True)
    last_attempt_at = models.DateTimeField(null=True, blank=True)
    last_success_at = models.DateTimeField(null=True, blank=True)
    # After failures (or a 429), the source waits until this time.
    next_attempt_at = models.DateTimeField(null=True, blank=True)
    consecutive_failures = models.PositiveIntegerField(default=0)
    last_error = models.CharField(max_length=300, blank=True)

    class Meta:
        ordering = ['name']

    def __str__(self):
        return self.name


class FeedArticle(models.Model):
    """A headline from a source: title and link only, never the article itself."""
    source = models.ForeignKey(NewsSource, on_delete=models.CASCADE, related_name='articles')
    title = models.CharField(max_length=300)
    # Canonical link (tracking parameters removed); the duplicate check.
    url = models.URLField(max_length=600, unique=True)
    image_url = models.URLField(max_length=600, blank=True)
    # When the publisher published it (may be missing in the feed).
    published_at = models.DateTimeField(null=True, blank=True)
    # When our aggregator first saw it.
    fetched_at = models.DateTimeField(default=timezone.now)
    # Staff can take a headline off the strip.
    is_hidden = models.BooleanField(default=False)

    class Meta:
        ordering = ['-published_at']
        indexes = [models.Index(fields=['is_hidden', '-published_at'], name='feed_latest')]

    def __str__(self):
        return self.title


class SyncStatus(models.TextChoices):
    OK = 'ok', 'OK'
    PARTIAL = 'partial', 'Some sources failed'
    FAILED = 'failed', 'Failed'
    SKIPPED = 'skipped', 'Skipped (another run in progress)'


class NewsSyncRun(models.Model):
    """One aggregator run: the sync log."""
    started_at = models.DateTimeField(default=timezone.now)
    finished_at = models.DateTimeField(null=True, blank=True)
    status = models.CharField(max_length=10, choices=SyncStatus.choices)
    new_articles = models.PositiveIntegerField(default=0)
    sources_ok = models.PositiveIntegerField(default=0)
    sources_failed = models.PositiveIntegerField(default=0)
    sources_skipped = models.PositiveIntegerField(default=0)
    message = models.TextField(blank=True)

    class Meta:
        ordering = ['-started_at']

    def __str__(self):
        return f'{self.started_at:%Y-%m-%d %H:%M} {self.status}'


class NewsSyncLock(models.Model):
    """Single row; a run holds it until `held_until` so runs never overlap."""
    held_until = models.DateTimeField(null=True, blank=True)
