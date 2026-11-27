from django.utils import timezone
from rest_framework import serializers

from accounts.models import Role
from community.models import Job
from dashboard import drafts
from profiles import options

from . import permissions as perms
from . import queries
from .models import (
    AgencyEvent,
    AgencyRole,
    Assignment,
    AvailabilityBlock,
    BookingRequest,
    Casting,
    Expense,
    Invoice,
    Production,
    Shift,
    TalentApplication,
    TeamMember,
    TeamTask,
)


def agency_of(serializer):
    """The agency the request acts for (the workspace's, never just request.user)."""
    return serializer.context['agency']


def display_name(user):
    """The name the person chose to show; never their full legal name."""
    return user.display_name or user.first_name


def profile_photo(user):
    published = getattr(user, 'published_profile', None)
    if published is None or not drafts.profile_of(user).is_published:
        return None
    photo = published.public_data.get('profile_photo')
    return photo['url'] if photo else None


def talent_brief(user):
    return {'id': str(user.pk), 'name': display_name(user), 'role': user.role, 'photo': profile_photo(user)}


def talent_card(user, *, on_roster, current):
    """A directory row: the public profile when published, otherwise (roster
    members only) just name and city, which they shared with the agency."""
    profile = drafts.profile_of(user)
    public = user.published_profile.public_data if profile.is_published and hasattr(user, 'published_profile') else None
    return {
        **talent_brief(user),
        'role_label': Role(user.role).label,
        'city': (public or {}).get('city') or profile.city,
        'country': (public or {}).get('country') or profile.country,
        'specializations': (public or {}).get('specializations', []),
        'availability': (public or {}).get('availability_status', ''),
        'availability_label': (public or {}).get('availability_label', ''),
        'is_published': public is not None,
        'on_roster': on_roster,
        'current_assignment': {'id': str(current.pk), 'title': current.title, 'ends_at': current.ends_at} if current else None,
    }


class TalentCardSerializer(serializers.BaseSerializer):
    """Directory rows; context: `roster_ids` and `working` (talent id → running assignment)."""

    def to_representation(self, user):
        return talent_card(
            user, on_roster=user.pk in self.context['roster_ids'], current=self.context['working'].get(user.pk)
        )


class AssignmentSerializer(serializers.ModelSerializer):
    talent = serializers.SerializerMethodField()
    talent_id = serializers.UUIDField(write_only=True)
    job_id = serializers.UUIDField(write_only=True, required=False, allow_null=True)
    event_id = serializers.PrimaryKeyRelatedField(
        source='event', queryset=AgencyEvent.objects.all(), required=False, allow_null=True
    )
    production_id = serializers.PrimaryKeyRelatedField(
        source='production', queryset=Production.objects.all(), required=False, allow_null=True
    )
    state = serializers.SerializerMethodField()

    class Meta:
        model = Assignment
        fields = [
            'id', 'talent', 'talent_id', 'job_id', 'event_id', 'production_id', 'title', 'client_name', 'city',
            'country', 'starts_at', 'ends_at', 'fee_amount', 'currency', 'status', 'state', 'contract_status',
            'payment_status', 'paid_at', 'notes', 'created_at', 'responded_at',
        ]
        read_only_fields = ['status', 'contract_status', 'payment_status', 'paid_at', 'created_at', 'responded_at']

    def get_talent(self, obj):
        return talent_brief(obj.talent)

    def get_state(self, obj):
        return queries.state_of(obj, timezone.now())

    def validate_talent_id(self, value):
        agency = agency_of(self)
        talent = queries.hireable(agency, queries.TALENT_ROLES).filter(pk=value).first()
        if talent is None:
            raise serializers.ValidationError('Choose someone from the directory.')
        return talent

    def validate_job_id(self, value):
        if value is None:
            return None
        job = Job.objects.filter(pk=value, posted_by=agency_of(self)).first()
        if job is None:
            raise serializers.ValidationError('Choose one of your own jobs.')
        return job

    def validate_country(self, value):
        return valid_country(value)

    def validate_event_id(self, value):
        return own(self, value)

    def validate_production_id(self, value):
        return own(self, value)

    def validate(self, attrs):
        if attrs['ends_at'] <= attrs['starts_at']:
            raise serializers.ValidationError({'ends_at': 'The end must be after the start.'})
        return attrs

    def create(self, validated_data):
        validated_data['talent'] = validated_data.pop('talent_id')
        validated_data['job'] = validated_data.pop('job_id', None)
        return super().create(validated_data)


class AssignmentUpdateSerializer(serializers.ModelSerializer):
    """What the agency can change after the offer: paperwork, payment, notes, or cancel."""

    status = serializers.ChoiceField(choices=[Assignment.Status.CANCELLED], required=False)

    class Meta:
        model = Assignment
        fields = ['status', 'contract_status', 'payment_status', 'notes']

    def update(self, instance, validated_data):
        new = validated_data.get('payment_status')
        if new and new != instance.payment_status:
            instance.paid_at = timezone.now() if new == Assignment.Payment.PAID else None
        return super().update(instance, validated_data)

    def validate_status(self, value):
        instance = self.instance
        if instance.status not in (Assignment.Status.OFFERED, Assignment.Status.ACCEPTED):
            raise serializers.ValidationError('Only open offers and bookings can be cancelled.')
        if instance.status == Assignment.Status.ACCEPTED and instance.ends_at <= timezone.now():
            raise serializers.ValidationError('A finished booking can’t be cancelled.')
        return value


class TalentOfferSerializer(serializers.ModelSerializer):
    """An offer as the booked model/photographer/videomaker sees it."""

    agency_name = serializers.SerializerMethodField()
    state = serializers.SerializerMethodField()

    class Meta:
        model = Assignment
        fields = [
            'id', 'agency_name', 'title', 'client_name', 'city', 'country', 'starts_at', 'ends_at',
            'fee_amount', 'currency', 'status', 'state', 'created_at',
        ]

    def get_agency_name(self, obj):
        profile = getattr(obj.agency, 'agencyprofile', None)
        return (profile.agency_name if profile else '') or display_name(obj.agency)

    def get_state(self, obj):
        return queries.state_of(obj, timezone.now())


class ShiftSerializer(serializers.ModelSerializer):
    member_id = serializers.UUIDField()

    class Meta:
        model = Shift
        fields = ['id', 'member_id', 'starts_at', 'ends_at', 'note']

    def validate_member_id(self, value):
        if not TeamMember.objects.filter(pk=value, agency=agency_of(self)).exists():
            raise serializers.ValidationError('Choose one of your team members.')
        return value

    def validate(self, attrs):
        return ends_after_start(attrs)


class TeamMemberSerializer(serializers.ModelSerializer):
    """Roles and extra permissions can only be handed out by someone who holds
    them (permissions.can_assign); views check team.manage / team.access."""

    on_duty = serializers.SerializerMethodField()
    role_label = serializers.CharField(source='get_role_display', read_only=True)
    roles = serializers.SerializerMethodField()
    has_login = serializers.SerializerMethodField()
    login_pending = serializers.SerializerMethodField()
    # Annotated by the team list (views.team); 0 elsewhere.
    open_tasks = serializers.IntegerField(read_only=True, default=0)
    additional_roles = serializers.ListField(
        child=serializers.ChoiceField(choices=AgencyRole.choices), required=False, max_length=7
    )
    granted_permissions = serializers.ListField(
        child=serializers.ChoiceField(choices=sorted(perms.GRANTABLE)), required=False, max_length=len(perms.GRANTABLE)
    )

    class Meta:
        model = TeamMember
        fields = [
            'id', 'name', 'email', 'role', 'role_label', 'additional_roles', 'roles', 'granted_permissions',
            'department', 'is_active', 'on_duty', 'has_login', 'login_pending', 'invited_at', 'open_tasks', 'created_at',
        ]
        read_only_fields = ['created_at', 'invited_at']

    def get_on_duty(self, obj):
        return obj.pk in self.context.get('on_duty', set())

    def get_roles(self, obj):
        return [{'value': r, 'label': AgencyRole(r).label} for r in obj.roles]

    def get_has_login(self, obj):
        return obj.has_login

    def get_login_pending(self, obj):
        return obj.user_id is not None and not obj.has_login

    def validate_email(self, value):
        value = value.strip().lower()
        if self.instance and self.instance.user_id and value != self.instance.user.email:
            raise serializers.ValidationError('This person signs in with this address; it can’t be changed here.')
        return value

    def validate(self, attrs):
        ws = self.context['workspace']
        role = attrs.get('role', self.instance.role if self.instance else AgencyRole.TEAM_MEMBER)
        extra = attrs.get('additional_roles', self.instance.additional_roles if self.instance else [])
        granted = attrs.get('granted_permissions', self.instance.granted_permissions if self.instance else [])
        attrs['additional_roles'] = [r for r in dict.fromkeys(extra) if r != role]
        attrs['granted_permissions'] = sorted(set(granted))
        touches_access = {'role', 'additional_roles', 'granted_permissions'} & set(self.initial_data or {})
        if self.instance is not None and not touches_access:
            return attrs
        if 'granted_permissions' in (self.initial_data or {}) and not ws.has(perms.TEAM_ACCESS):
            raise serializers.ValidationError({'granted_permissions': 'Only the company owner can grant permissions.'})
        if not perms.can_assign(ws, [role, *attrs['additional_roles']], attrs['granted_permissions']):
            raise serializers.ValidationError({'role': 'You can only assign roles and permissions you hold yourself.'})
        return attrs


class MemberBriefSerializer(serializers.ModelSerializer):
    """Who can be assigned work: name and roles, nothing private."""

    roles = serializers.SerializerMethodField()

    class Meta:
        model = TeamMember
        fields = ['id', 'name', 'role', 'roles', 'department']

    def get_roles(self, obj):
        return [{'value': r, 'label': AgencyRole(r).label} for r in obj.roles]


# ---------- Shared helpers ----------


def valid_country(value):
    if value and value not in options.COUNTRY_CODES:
        raise serializers.ValidationError('Choose a country from the list.')
    return value


def own(serializer, obj):
    """A related record must belong to the same agency."""
    if obj is not None and getattr(obj, 'agency_id', None) != agency_of(serializer).pk:
        raise serializers.ValidationError('Choose one of your own records.')
    return obj


def ends_after_start(attrs, start='starts_at', end='ends_at', instance=None):
    s = attrs.get(start, getattr(instance, start, None))
    e = attrs.get(end, getattr(instance, end, None))
    if s and e and e <= s:
        raise serializers.ValidationError({end: 'The end must be after the start.'})
    return attrs


def roster_talent(serializer, user, roles=None):
    if user is None:
        return None
    roster = queries.roster(agency_of(serializer))
    if roles:
        roster = roster.filter(role__in=roles)
    if not roster.filter(pk=user.pk).exists():
        raise serializers.ValidationError('Choose someone on your roster.')
    return user


def team_members(serializer, members):
    agency = agency_of(serializer)
    if any(m.agency_id != agency.pk for m in members):
        raise serializers.ValidationError('Choose members of your own team.')
    return members


class AgencyScoped(serializers.ModelSerializer):
    """Common base: the agency comes from the view, records from this agency only."""

    def validate_country(self, value):
        return valid_country(value)


# ---------- Tasks ----------


def _related_label(task):
    for kind, obj in (
        ('booking', task.related_assignment), ('event', task.related_event),
        ('production', task.related_production), ('casting', task.related_casting),
    ):
        if obj is not None:
            return {'kind': kind, 'id': str(obj.pk), 'label': obj.title}
    if task.related_talent is not None:
        return {'kind': 'talent', 'id': str(task.related_talent.pk), 'label': display_name(task.related_talent)}
    return None


class TeamTaskSerializer(AgencyScoped):
    member_id = serializers.PrimaryKeyRelatedField(
        source='member', queryset=TeamMember.objects.all(), required=False, allow_null=True
    )
    shared_with_ids = serializers.PrimaryKeyRelatedField(
        source='shared_with', queryset=TeamMember.objects.all(), many=True, required=False
    )
    related_assignment_id = serializers.PrimaryKeyRelatedField(
        source='related_assignment', queryset=Assignment.objects.all(), required=False, allow_null=True
    )
    related_event_id = serializers.PrimaryKeyRelatedField(
        source='related_event', queryset=AgencyEvent.objects.all(), required=False, allow_null=True
    )
    related_production_id = serializers.PrimaryKeyRelatedField(
        source='related_production', queryset=Production.objects.all(), required=False, allow_null=True
    )
    related_casting_id = serializers.PrimaryKeyRelatedField(
        source='related_casting', queryset=Casting.objects.all(), required=False, allow_null=True
    )
    related_talent_id = serializers.PrimaryKeyRelatedField(
        source='related_talent', queryset=queries.User.objects.all(), required=False, allow_null=True
    )
    member_name = serializers.SerializerMethodField()
    created_by_name = serializers.SerializerMethodField()
    assigned_role_label = serializers.SerializerMethodField()
    related = serializers.SerializerMethodField()
    is_overdue = serializers.SerializerMethodField()
    is_done = serializers.SerializerMethodField()
    can_edit = serializers.SerializerMethodField()

    class Meta:
        model = TeamTask
        fields = [
            'id', 'title', 'description', 'member_id', 'member_name', 'assigned_role', 'assigned_role_label',
            'shared_with_ids', 'department', 'priority', 'status', 'progress', 'due_date', 'is_overdue', 'is_done',
            'related_assignment_id', 'related_event_id', 'related_production_id', 'related_casting_id',
            'related_talent_id', 'related', 'created_by_name', 'can_edit', 'created_at', 'updated_at', 'completed_at',
        ]
        read_only_fields = ['created_at', 'updated_at', 'completed_at']

    def get_member_name(self, obj):
        return obj.member.name if obj.member else ''

    def get_created_by_name(self, obj):
        return obj.created_by.name if obj.created_by else 'Company owner'

    def get_assigned_role_label(self, obj):
        return AgencyRole(obj.assigned_role).label if obj.assigned_role else ''

    def get_related(self, obj):
        return _related_label(obj)

    def get_is_overdue(self, obj):
        return obj.is_overdue(timezone.localdate())

    def get_is_done(self, obj):
        return obj.status == TeamTask.Status.COMPLETED

    def get_can_edit(self, obj):
        from . import tasks  # tasks imports this module's models only

        return tasks.can_edit(self.context['workspace'], obj)

    def validate_member_id(self, value):
        return value and team_members(self, [value])[0]

    def validate_shared_with_ids(self, value):
        return team_members(self, value)

    def validate_related_assignment_id(self, value):
        return own(self, value)

    def validate_related_event_id(self, value):
        return own(self, value)

    def validate_related_production_id(self, value):
        return own(self, value)

    def validate_related_casting_id(self, value):
        return own(self, value)

    def validate_related_talent_id(self, value):
        return roster_talent(self, value)

    def validate(self, attrs):
        if 'progress' in attrs and not 0 <= attrs['progress'] <= 100:
            raise serializers.ValidationError({'progress': 'Use a value from 0 to 100.'})
        return attrs

    def update(self, instance, validated_data):
        status_ = validated_data.get('status')
        if status_ and status_ != instance.status:
            done = status_ == TeamTask.Status.COMPLETED
            instance.completed_at = timezone.now() if done else None
            if done:
                validated_data['progress'] = 100
        return super().update(instance, validated_data)


# ---------- Bookings, talent, events, productions ----------


class BookingRequestSerializer(AgencyScoped):
    assignment_id = serializers.UUIDField(source='assignment.pk', read_only=True, default=None)

    class Meta:
        model = BookingRequest
        fields = [
            'id', 'client_name', 'client_email', 'title', 'talent_group', 'starts_at', 'ends_at', 'city', 'country',
            'budget_amount', 'currency', 'notes', 'status', 'assignment_id', 'created_at', 'decided_at',
        ]
        read_only_fields = ['status', 'created_at', 'decided_at']

    def validate(self, attrs):
        return ends_after_start(attrs, instance=self.instance)


class CastingSerializer(AgencyScoped):
    talent_ids = serializers.PrimaryKeyRelatedField(
        source='talents', queryset=queries.User.objects.all(), many=True, required=False
    )
    talents = serializers.SerializerMethodField()

    class Meta:
        model = Casting
        fields = ['id', 'title', 'client_name', 'starts_at', 'location', 'status', 'talent_ids', 'talents', 'notes', 'created_at']
        read_only_fields = ['created_at']

    def get_talents(self, obj):
        return [talent_brief(u) for u in obj.talents.all()]

    def validate_talent_ids(self, value):
        return [roster_talent(self, u) for u in value]


class TalentApplicationSerializer(AgencyScoped):
    class Meta:
        model = TalentApplication
        fields = ['id', 'name', 'email', 'role', 'portfolio_url', 'message', 'status', 'created_at', 'decided_at']
        read_only_fields = ['created_at', 'decided_at']


class AgencyEventSerializer(AgencyScoped):
    staff_ids = serializers.PrimaryKeyRelatedField(
        source='staff', queryset=TeamMember.objects.all(), many=True, required=False
    )
    staff = serializers.SerializerMethodField()

    class Meta:
        model = AgencyEvent
        fields = [
            'id', 'title', 'client_name', 'venue', 'city', 'country', 'starts_at', 'ends_at', 'status', 'progress',
            'staff_ids', 'staff', 'staff_needed', 'budget_amount', 'currency', 'notes', 'created_at',
        ]
        read_only_fields = ['created_at']

    def get_staff(self, obj):
        return [{'id': str(m.pk), 'name': m.name} for m in obj.staff.all()]

    def validate_staff_ids(self, value):
        return team_members(self, value)

    def validate_progress(self, value):
        if value > 100:
            raise serializers.ValidationError('Use a value from 0 to 100.')
        return value

    def validate(self, attrs):
        return ends_after_start(attrs, instance=self.instance)


class ProductionSerializer(AgencyScoped):
    team_ids = serializers.PrimaryKeyRelatedField(
        source='team', queryset=TeamMember.objects.all(), many=True, required=False
    )
    team = serializers.SerializerMethodField()
    crew = serializers.SerializerMethodField()

    class Meta:
        model = Production
        fields = [
            'id', 'title', 'client_name', 'kind', 'status', 'shoot_starts_at', 'shoot_ends_at', 'location', 'progress',
            'team_ids', 'team', 'crew', 'notes', 'created_at',
        ]
        read_only_fields = ['created_at']

    def get_team(self, obj):
        return [{'id': str(m.pk), 'name': m.name} for m in obj.team.all()]

    def get_crew(self, obj):
        """Photographers and videomakers booked onto it (offers included)."""
        rows = obj.bookings.exclude(status__in=[Assignment.Status.DECLINED, Assignment.Status.CANCELLED])
        return [{**talent_brief(a.talent), 'status': a.status} for a in rows.select_related('talent')]

    def validate_team_ids(self, value):
        return team_members(self, value)

    def validate_progress(self, value):
        if value > 100:
            raise serializers.ValidationError('Use a value from 0 to 100.')
        return value

    def validate(self, attrs):
        return ends_after_start(attrs, 'shoot_starts_at', 'shoot_ends_at', instance=self.instance)


class AvailabilityBlockSerializer(AgencyScoped):
    talent_id = serializers.PrimaryKeyRelatedField(
        source='talent', queryset=queries.User.objects.all(), required=False, allow_null=True
    )
    member_id = serializers.PrimaryKeyRelatedField(
        source='member', queryset=TeamMember.objects.all(), required=False, allow_null=True
    )
    person = serializers.SerializerMethodField()

    class Meta:
        model = AvailabilityBlock
        fields = ['id', 'talent_id', 'member_id', 'person', 'kind', 'starts_at', 'ends_at', 'note']

    def get_person(self, obj):
        if obj.talent_id:
            return {**talent_brief(obj.talent), 'kind': 'talent'}
        return {'id': str(obj.member.pk), 'name': obj.member.name, 'kind': 'member'}

    def validate_talent_id(self, value):
        return roster_talent(self, value)

    def validate_member_id(self, value):
        return value and team_members(self, [value])[0]

    def validate(self, attrs):
        if bool(attrs.get('talent')) == bool(attrs.get('member')):
            raise serializers.ValidationError({'detail': 'Choose either a talent or a team member.'})
        return ends_after_start(attrs)


class InvoiceSerializer(AgencyScoped):
    assignment_id = serializers.PrimaryKeyRelatedField(
        source='assignment', queryset=Assignment.objects.all(), required=False, allow_null=True
    )
    is_overdue = serializers.SerializerMethodField()

    class Meta:
        model = Invoice
        fields = [
            'id', 'direction', 'number', 'counterparty', 'assignment_id', 'issue_date', 'due_date', 'amount',
            'currency', 'status', 'is_overdue', 'paid_on', 'notes', 'created_at',
        ]
        read_only_fields = ['created_at', 'paid_on']

    def get_is_overdue(self, obj):
        return obj.is_overdue(timezone.localdate())

    def validate_assignment_id(self, value):
        return own(self, value)

    def validate_amount(self, value):
        if value < 0:
            raise serializers.ValidationError('The amount can’t be negative.')
        return value

    def validate(self, attrs):
        issue = attrs.get('issue_date', getattr(self.instance, 'issue_date', None))
        due = attrs.get('due_date', getattr(self.instance, 'due_date', None))
        if issue and due and due < issue:
            raise serializers.ValidationError({'due_date': 'The due date can’t be before the issue date.'})
        number = attrs.get('number')
        direction = attrs.get('direction', getattr(self.instance, 'direction', Invoice.Direction.RECEIVABLE))
        if number:
            clash = Invoice.objects.filter(agency=agency_of(self), direction=direction, number=number)
            if self.instance:
                clash = clash.exclude(pk=self.instance.pk)
            if clash.exists():
                raise serializers.ValidationError({'number': 'This invoice number is already used.'})
        return attrs

    def update(self, instance, validated_data):
        new = validated_data.get('status')
        if new and new != instance.status:
            instance.paid_on = timezone.localdate() if new == Invoice.Status.PAID else None
        return super().update(instance, validated_data)

    def create(self, validated_data):
        if validated_data.get('status') == Invoice.Status.PAID:
            validated_data['paid_on'] = timezone.localdate()
        return super().create(validated_data)


class ExpenseSerializer(AgencyScoped):
    class Meta:
        model = Expense
        fields = ['id', 'spent_on', 'category', 'description', 'amount', 'currency', 'created_at']
        read_only_fields = ['created_at']

    def validate_amount(self, value):
        if value < 0:
            raise serializers.ValidationError('The amount can’t be negative.')
        return value
