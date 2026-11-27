from django.urls import reverse
from django.utils import timezone
from rest_framework import serializers

from profiles.serializers import check_country

from .models import URGENT_WINDOW, Event, Job, JobStatus, NewsArticle, Pricing
from .queries import PRIORITY_CLOSING_SOON, PRIORITY_PROMOTED

SUMMARY_LENGTH = 220


def image_url(obj, field, route):
    return reverse(route, args=[obj.pk]) if getattr(obj, field) else None


class NewsCardSerializer(serializers.ModelSerializer):
    category_label = serializers.CharField(source='get_category_display')
    cover_url = serializers.SerializerMethodField()

    class Meta:
        model = NewsArticle
        fields = ['id', 'title', 'summary', 'category', 'category_label', 'cover_url', 'published_at']

    def get_cover_url(self, obj):
        return image_url(obj, 'cover', 'community-news-cover')


class NewsDetailSerializer(NewsCardSerializer):
    class Meta(NewsCardSerializer.Meta):
        fields = NewsCardSerializer.Meta.fields + ['body', 'source_url']


class EventCardSerializer(serializers.ModelSerializer):
    category_label = serializers.CharField(source='get_category_display')
    image_url = serializers.SerializerMethodField()

    class Meta:
        model = Event
        fields = [
            'id', 'title', 'summary', 'category', 'category_label', 'image_url',
            'starts_at', 'ends_at', 'is_online', 'venue', 'city', 'country',
        ]

    def get_image_url(self, obj):
        return image_url(obj, 'image', 'community-event-image')


class EventDetailSerializer(EventCardSerializer):
    class Meta(EventCardSerializer.Meta):
        fields = EventCardSerializer.Meta.fields + ['description', 'url']


class JobCardSerializer(serializers.ModelSerializer):
    """Public job fields only: nothing about the account that posted it."""
    category_label = serializers.CharField(source='get_category_display')
    job_type_label = serializers.CharField(source='get_job_type_display')
    summary = serializers.SerializerMethodField()
    budget = serializers.SerializerMethodField()
    badge = serializers.SerializerMethodField()

    class Meta:
        model = Job
        fields = [
            'id', 'title', 'brand_name', 'category', 'category_label', 'job_type', 'job_type_label',
            'city', 'country', 'is_remote', 'shoot_date', 'shoot_starts_at', 'deadline', 'budget', 'pricing',
            'positions', 'summary', 'badge', 'published_at',
        ]

    def get_summary(self, obj):
        text = ' '.join(obj.description.split())
        return text if len(text) <= SUMMARY_LENGTH else text[: SUMMARY_LENGTH - 1].rsplit(' ', 1)[0] + '…'

    def get_budget(self, obj):
        if not obj.show_budget or obj.budget_amount is None:
            return None
        return {'amount': str(obj.budget_amount), 'currency': obj.currency, 'unit': obj.budget_unit}

    def get_badge(self, obj):
        priority = getattr(obj, 'priority', None)
        if priority == PRIORITY_CLOSING_SOON:
            return 'closing_soon'
        if priority == PRIORITY_PROMOTED:
            return 'promoted'
        return None


class JobDetailSerializer(JobCardSerializer):
    is_owner = serializers.SerializerMethodField()
    is_open = serializers.SerializerMethodField()

    class Meta(JobCardSerializer.Meta):
        fields = JobCardSerializer.Meta.fields + [
            'description', 'requirements', 'shoot_ends_at', 'is_private', 'status', 'is_owner', 'is_open',
        ]

    def get_is_owner(self, obj):
        request = self.context.get('request')
        return bool(request and obj.posted_by_id == request.user.pk)

    def get_is_open(self, obj):
        now = timezone.now()
        return obj.status == JobStatus.OPEN and obj.deadline > now

    def to_representation(self, obj):
        data = super().to_representation(obj)
        request = self.context.get('request')
        from hiring import serializers as hiring  # hiring imports community

        data.update(hiring.job_extras(obj, request.user if request else None))
        # The author edits the budget as saved, including one hidden from the card.
        if data['is_owner']:
            data['budget_settings'] = {
                'amount': None if obj.budget_amount is None else str(obj.budget_amount),
                'currency': obj.currency,
                'unit': obj.budget_unit,
                'show': obj.show_budget,
            }
        return data


class JobWriteSerializer(serializers.ModelSerializer):
    """What a photographer, videomaker, agency or client can set on their own job."""

    class Meta:
        model = Job
        fields = [
            'title', 'brand_name', 'category', 'job_type', 'description', 'requirements', 'city', 'country',
            'is_remote', 'shoot_date', 'shoot_starts_at', 'shoot_ends_at', 'deadline', 'budget_amount', 'currency',
            'budget_unit', 'show_budget', 'pricing', 'positions', 'status',
        ]

    def validate_country(self, value):
        return check_country(value)

    def validate_budget_amount(self, value):
        if value is not None and value < 0:
            raise serializers.ValidationError('The budget cannot be negative.')
        return value

    def validate(self, attrs):
        get = lambda name: attrs.get(name, getattr(self.instance, name, None))
        status = get('status') or JobStatus.DRAFT
        if not (get('city') or '').strip() and not get('country') and not get('is_remote'):
            raise serializers.ValidationError({'city': 'Add a city or country, or mark the job as remote.'})
        # Opening (or re-dating an open job) needs a deadline that hasn't passed.
        if status == JobStatus.OPEN and ('deadline' in attrs or 'status' in attrs) and get('deadline') <= timezone.now():
            raise serializers.ValidationError({'deadline': 'Choose an application deadline in the future.'})
        if self.instance and self.instance.published_at and attrs.get('status') == JobStatus.DRAFT:
            raise serializers.ValidationError({'status': 'A published job can be closed, but not turned back into a draft.'})
        validate_pricing(self.instance, attrs, get, status)
        return attrs

    def validate_positions(self, value):
        if not 1 <= value <= 50:
            raise serializers.ValidationError('Choose between 1 and 50 people.')
        return value


def validate_pricing(instance, attrs, get, status):
    """Shoot times, the 72-hour rule for urgent jobs, and fixed prices that can't
    change once published (cancel and publish a new job instead)."""
    now = timezone.now()
    starts, ends = get('shoot_starts_at'), get('shoot_ends_at')
    if starts and ends and ends <= starts:
        raise serializers.ValidationError({'shoot_ends_at': 'The end must be after the start.'})
    opening = status == JobStatus.OPEN and (instance is None or instance.status != JobStatus.OPEN)
    if opening and starts and starts <= now:
        raise serializers.ValidationError({'shoot_starts_at': 'The shoot has already started; a job can’t be published for it.'})
    published = instance is not None and instance.published_at is not None
    if published:
        if 'pricing' in attrs and attrs['pricing'] != instance.pricing:
            raise serializers.ValidationError({'pricing': 'The job type can’t change after publishing.'})
        if 'shoot_starts_at' in attrs and attrs['shoot_starts_at'] != instance.shoot_starts_at:
            if instance.is_urgent:
                raise serializers.ValidationError({
                    'shoot_starts_at': 'An urgent job’s date is part of its terms. Cancel it and publish a new one to change it.'
                })
            if attrs['shoot_starts_at'] and attrs['shoot_starts_at'] <= now and status == JobStatus.OPEN:
                raise serializers.ValidationError({'shoot_starts_at': 'The shoot can’t start in the past.'})
        if instance.is_urgent:
            for field in ('budget_amount', 'currency', 'budget_unit', 'show_budget'):
                if field in attrs and attrs[field] != getattr(instance, field):
                    raise serializers.ValidationError({
                        'budget_amount': 'An urgent job’s price is fixed. Cancel this job and publish a new one to change it.'
                    })
    if get('pricing') == Pricing.URGENT:
        if get('budget_amount') is None:
            raise serializers.ValidationError({'budget_amount': 'An urgent job needs its fixed price.'})
        if not starts:
            raise serializers.ValidationError({'shoot_starts_at': 'An urgent job needs the shoot’s start date and time.'})
        if attrs.get('show_budget') is False:
            raise serializers.ValidationError({'show_budget': 'An urgent job’s fixed price is always shown.'})
        if not published:
            attrs['show_budget'] = True  # e.g. a draft once saved with a hidden price
        if opening and not now < starts <= now + URGENT_WINDOW:
            raise serializers.ValidationError({
                'pricing': 'Urgent jobs are only for shoots starting within the next 72 hours.'
            })
