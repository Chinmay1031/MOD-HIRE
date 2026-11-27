from django import forms
from django.contrib import admin
from rest_framework.exceptions import ValidationError as UploadError

from profiles.images import process_upload

from .models import Event, FeedArticle, Job, JobBoost, NewsArticle, NewsSource, NewsSyncRun


class ImageUploadForm(forms.ModelForm):
    """Re-encodes uploaded images (size cap, no metadata), like portfolio uploads."""
    image_field = ''

    def clean(self):
        data = super().clean()
        upload = self.files.get(self.image_field)
        if upload:
            try:
                data[self.image_field] = process_upload(upload)
            except UploadError as err:
                messages = err.detail.get('image', []) if isinstance(err.detail, dict) else err.detail
                self.add_error(self.image_field, str(messages[0]) if messages else 'This file is not a valid image.')
        return data


class NewsForm(ImageUploadForm):
    image_field = 'cover'

    class Meta:
        model = NewsArticle
        fields = '__all__'


class EventForm(ImageUploadForm):
    image_field = 'image'

    class Meta:
        model = Event
        fields = '__all__'


@admin.register(NewsArticle)
class NewsArticleAdmin(admin.ModelAdmin):
    form = NewsForm
    list_display = ['title', 'category', 'is_published', 'published_at']
    list_filter = ['is_published', 'category']
    search_fields = ['title', 'summary']
    date_hierarchy = 'published_at'


@admin.register(Event)
class EventAdmin(admin.ModelAdmin):
    form = EventForm
    list_display = ['title', 'category', 'starts_at', 'city', 'is_online', 'is_published']
    list_filter = ['is_published', 'category', 'is_online']
    search_fields = ['title', 'city']
    date_hierarchy = 'starts_at'


class JobBoostInline(admin.TabularInline):
    model = JobBoost
    extra = 0
    fields = ['starts_at', 'ends_at', 'payment_status', 'payment_reference']


@admin.register(Job)
class JobAdmin(admin.ModelAdmin):
    list_display = ['title', 'brand_name', 'category', 'job_type', 'status', 'deadline', 'posted_by']
    list_filter = ['status', 'category', 'job_type']
    search_fields = ['title', 'brand_name', 'posted_by__email']
    raw_id_fields = ['posted_by']
    inlines = [JobBoostInline]


@admin.register(JobBoost)
class JobBoostAdmin(admin.ModelAdmin):
    list_display = ['job', 'starts_at', 'ends_at', 'payment_status', 'payment_reference']
    list_filter = ['payment_status']
    raw_id_fields = ['job']


# ---------- Live fashion news ----------


@admin.register(NewsSource)
class NewsSourceAdmin(admin.ModelAdmin):
    list_display = ['name', 'is_active', 'last_success_at', 'consecutive_failures', 'last_error', 'next_attempt_at']
    list_filter = ['is_active']
    list_editable = ['is_active']
    search_fields = ['name', 'feed_url']
    readonly_fields = [
        'etag', 'last_modified', 'last_attempt_at', 'last_success_at', 'next_attempt_at',
        'consecutive_failures', 'last_error',
    ]
    fieldsets = [
        (None, {
            'fields': ['name', 'feed_url', 'site_url', 'is_active', 'min_interval_seconds'],
            'description': 'Only add feeds whose terms allow showing headlines and links on HIRE.MOD.',
        }),
        ('Status', {'fields': readonly_fields}),
    ]


@admin.register(FeedArticle)
class FeedArticleAdmin(admin.ModelAdmin):
    list_display = ['title', 'source', 'published_at', 'fetched_at', 'is_hidden']
    list_filter = ['is_hidden', 'source']
    list_editable = ['is_hidden']
    search_fields = ['title', 'url']
    readonly_fields = ['source', 'title', 'url', 'image_url', 'published_at', 'fetched_at']


@admin.register(NewsSyncRun)
class NewsSyncRunAdmin(admin.ModelAdmin):
    """The sync log: one row per aggregator run."""
    list_display = ['started_at', 'status', 'new_articles', 'sources_ok', 'sources_failed', 'sources_skipped']
    list_filter = ['status']

    def has_add_permission(self, request):
        return False

    def has_change_permission(self, request, obj=None):
        return False
