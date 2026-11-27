"""
Agency management: bookings of talent (assignments) and the agency's own team.

An agency's roster is not stored here: it is the talent who accepted one of its
invitations (profiles.AgencyInvitation). Every row belongs to one agency account
and is only ever queried through it.
"""
import uuid

from django.conf import settings
from django.db import models
from django.db.models import F, Q

from community.models import Currency


class Assignment(models.Model):
    """One booking of a model, photographer or videomaker for a job.

    `agency` is whoever books: an agency, or a client who hired someone through
    a job's negotiation (hiring app). Agency queries only ever read their own.

    The agency makes an offer; nothing is booked until the talent accepts.
    Whether it is upcoming, running or finished follows from its dates, so an
    accepted future booking never counts as "working".
    """

    class Status(models.TextChoices):
        OFFERED = 'offered', 'Offered'
        ACCEPTED = 'accepted', 'Accepted'
        DECLINED = 'declined', 'Declined'
        CANCELLED = 'cancelled', 'Cancelled'

    class Contract(models.TextChoices):
        NONE = 'none', 'No contract yet'
        SENT = 'sent', 'Sent'
        SIGNED = 'signed', 'Signed'

    class Payment(models.TextChoices):
        UNPAID = 'unpaid', 'Unpaid'
        INVOICED = 'invoiced', 'Invoiced'
        PAID = 'paid', 'Paid'

    id = models.UUIDField(primary_key=True, default=uuid.uuid4, editable=False)
    agency = models.ForeignKey(settings.AUTH_USER_MODEL, on_delete=models.CASCADE, related_name='agency_assignments')
    talent = models.ForeignKey(settings.AUTH_USER_MODEL, on_delete=models.CASCADE, related_name='talent_assignments')
    # Optional link to one of the agency's posted jobs.
    job = models.ForeignKey('community.Job', on_delete=models.SET_NULL, null=True, blank=True, related_name='+')
    # Optional link to the agency event or production the booking is for.
    event = models.ForeignKey('AgencyEvent', on_delete=models.SET_NULL, null=True, blank=True, related_name='bookings')
    production = models.ForeignKey('Production', on_delete=models.SET_NULL, null=True, blank=True, related_name='bookings')
    title = models.CharField(max_length=140)
    client_name = models.CharField(max_length=120, blank=True)
    city = models.CharField(max_length=100, blank=True)
    country = models.CharField(max_length=2, blank=True)
    starts_at = models.DateTimeField()
    ends_at = models.DateTimeField()
    fee_amount = models.DecimalField(max_digits=10, decimal_places=2, null=True, blank=True)
    currency = models.CharField(max_length=3, choices=Currency.choices, default=Currency.EUR)
    status = models.CharField(max_length=10, choices=Status.choices, default=Status.OFFERED)
    contract_status = models.CharField(max_length=10, choices=Contract.choices, default=Contract.NONE)
    payment_status = models.CharField(max_length=10, choices=Payment.choices, default=Payment.UNPAID)
    # When the payment was recorded as made (set with payment_status "paid").
    paid_at = models.DateTimeField(null=True, blank=True)
    notes = models.TextField(max_length=1000, blank=True)
    created_at = models.DateTimeField(auto_now_add=True)
    responded_at = models.DateTimeField(null=True, blank=True)

    class Meta:
        ordering = ['starts_at']
        indexes = [models.Index(fields=['agency', 'status', 'starts_at', 'ends_at'], name='assignment_window')]
        constraints = [models.CheckConstraint(condition=Q(ends_at__gt=F('starts_at')), name='assignment_ends_after_start')]

    def __str__(self):
        return f'{self.title} ({self.talent})'


class AgencyRole(models.TextChoices):
    """The eight roles inside an agency. What each may do is in permissions.py."""

    COMPANY_OWNER = 'company_owner', 'Company Owner'
    AGENCY_ADMINISTRATOR = 'agency_administrator', 'Agency Administrator'
    BOOKING_MANAGER = 'booking_manager', 'Booking Manager'
    TALENT_MANAGER = 'talent_manager', 'Talent Manager'
    EVENT_MANAGER = 'event_manager', 'Event Manager'
    PH_VM_COORDINATOR = 'ph_vm_coordinator', 'Photographer/Videomaker Coordinator'
    FINANCIAL_MANAGER = 'financial_manager', 'Financial Manager'
    TEAM_MEMBER = 'team_member', 'Team Member'


class TeamMember(models.Model):
    """Someone who works inside the agency.

    A member can be given a sign-in (`user`, an account with role `staff`);
    they then see the workspace of their role(s). Roles and extra permissions
    are always assigned explicitly by someone allowed to (permissions.py).
    """

    # Kept as an alias so `TeamMember.Role` keeps working.
    Role = AgencyRole

    id = models.UUIDField(primary_key=True, default=uuid.uuid4, editable=False)
    agency = models.ForeignKey(settings.AUTH_USER_MODEL, on_delete=models.CASCADE, related_name='team_members')
    # The member's own sign-in, once invited. Never the agency account itself.
    user = models.OneToOneField(
        settings.AUTH_USER_MODEL, on_delete=models.SET_NULL, null=True, blank=True, related_name='team_membership'
    )
    name = models.CharField(max_length=120)
    email = models.EmailField(blank=True)
    role = models.CharField(max_length=30, choices=AgencyRole.choices, default=AgencyRole.TEAM_MEMBER)
    # Further roles held by the same person, e.g. booking and talent manager.
    additional_roles = models.JSONField(default=list, blank=True)
    # Single permissions granted on top of the roles, e.g. finance.view for an administrator.
    granted_permissions = models.JSONField(default=list, blank=True)
    department = models.CharField(max_length=80, blank=True)
    is_active = models.BooleanField(default=True)
    invited_at = models.DateTimeField(null=True, blank=True)
    created_at = models.DateTimeField(auto_now_add=True)

    class Meta:
        ordering = ['name']

    def __str__(self):
        return self.name

    @property
    def roles(self):
        """Primary role first, then any additional ones, without duplicates."""
        extra = [r for r in self.additional_roles if r in AgencyRole.values and r != self.role]
        return [self.role, *dict.fromkeys(extra)]

    @property
    def has_login(self):
        return self.user_id is not None and self.user.onboarding_completed_at is not None


class Shift(models.Model):
    """A block of working time. A member is "on duty" while one is running."""

    id = models.UUIDField(primary_key=True, default=uuid.uuid4, editable=False)
    member = models.ForeignKey(TeamMember, on_delete=models.CASCADE, related_name='shifts')
    starts_at = models.DateTimeField()
    ends_at = models.DateTimeField()
    note = models.CharField(max_length=140, blank=True)

    class Meta:
        ordering = ['starts_at']
        constraints = [models.CheckConstraint(condition=Q(ends_at__gt=F('starts_at')), name='shift_ends_after_start')]


# ---------- Bookings, talent, events, productions ----------


class BookingRequest(models.Model):
    """A client asking the agency for talent. Confirming it can create a booking."""

    class Status(models.TextChoices):
        NEW = 'new', 'New'
        CONFIRMED = 'confirmed', 'Confirmed'
        REJECTED = 'rejected', 'Rejected'

    class Group(models.TextChoices):
        MODELS = 'models', 'Models'
        CREATIVES = 'creatives', 'Photographers & videomakers'
        ANY = 'any', 'Any talent'

    id = models.UUIDField(primary_key=True, default=uuid.uuid4, editable=False)
    agency = models.ForeignKey(settings.AUTH_USER_MODEL, on_delete=models.CASCADE, related_name='booking_requests')
    client_name = models.CharField(max_length=120)
    client_email = models.EmailField(blank=True)
    title = models.CharField(max_length=140)
    talent_group = models.CharField(max_length=10, choices=Group.choices, default=Group.MODELS)
    starts_at = models.DateTimeField()
    ends_at = models.DateTimeField()
    city = models.CharField(max_length=100, blank=True)
    country = models.CharField(max_length=2, blank=True)
    budget_amount = models.DecimalField(max_digits=10, decimal_places=2, null=True, blank=True)
    currency = models.CharField(max_length=3, choices=Currency.choices, default=Currency.EUR)
    notes = models.TextField(max_length=1000, blank=True)
    status = models.CharField(max_length=10, choices=Status.choices, default=Status.NEW)
    assignment = models.ForeignKey(Assignment, on_delete=models.SET_NULL, null=True, blank=True, related_name='+')
    created_at = models.DateTimeField(auto_now_add=True)
    decided_at = models.DateTimeField(null=True, blank=True)

    class Meta:
        ordering = ['-created_at']
        constraints = [models.CheckConstraint(condition=Q(ends_at__gt=F('starts_at')), name='request_ends_after_start')]


class Casting(models.Model):
    class Status(models.TextChoices):
        PLANNED = 'planned', 'Planned'
        OPEN = 'open', 'Open'
        CLOSED = 'closed', 'Closed'
        CANCELLED = 'cancelled', 'Cancelled'

    id = models.UUIDField(primary_key=True, default=uuid.uuid4, editable=False)
    agency = models.ForeignKey(settings.AUTH_USER_MODEL, on_delete=models.CASCADE, related_name='castings')
    title = models.CharField(max_length=140)
    client_name = models.CharField(max_length=120, blank=True)
    starts_at = models.DateTimeField()
    location = models.CharField(max_length=160, blank=True)
    status = models.CharField(max_length=10, choices=Status.choices, default=Status.PLANNED)
    # Talent from the agency's roster put forward for this casting.
    talents = models.ManyToManyField(settings.AUTH_USER_MODEL, blank=True, related_name='casting_shortlists')
    notes = models.TextField(max_length=1000, blank=True)
    created_at = models.DateTimeField(auto_now_add=True)

    class Meta:
        ordering = ['starts_at']


class TalentApplication(models.Model):
    """Someone who wants to be represented. Recorded by the agency; accepting
    one invites the person through the usual invitation (profiles.AgencyInvitation)."""

    class Status(models.TextChoices):
        NEW = 'new', 'New'
        REVIEWING = 'reviewing', 'Reviewing'
        ACCEPTED = 'accepted', 'Accepted'
        REJECTED = 'rejected', 'Rejected'

    class Kind(models.TextChoices):
        MODEL = 'model', 'Model'
        PHOTOGRAPHER = 'photographer', 'Photographer'
        VIDEOMAKER = 'videomaker', 'Videomaker'

    id = models.UUIDField(primary_key=True, default=uuid.uuid4, editable=False)
    agency = models.ForeignKey(settings.AUTH_USER_MODEL, on_delete=models.CASCADE, related_name='talent_applications')
    name = models.CharField(max_length=120)
    email = models.EmailField()
    role = models.CharField(max_length=20, choices=Kind.choices, default=Kind.MODEL)
    portfolio_url = models.URLField(blank=True)
    message = models.TextField(max_length=1000, blank=True)
    status = models.CharField(max_length=10, choices=Status.choices, default=Status.NEW)
    created_at = models.DateTimeField(auto_now_add=True)
    decided_at = models.DateTimeField(null=True, blank=True)

    class Meta:
        ordering = ['-created_at']


class AgencyEvent(models.Model):
    """An event the agency itself organises or staffs (shows, presentations, launches).
    Not the public HIRE.MOD events calendar (community.Event)."""

    class Status(models.TextChoices):
        PLANNING = 'planning', 'Planning'
        PENDING = 'pending_confirmation', 'Awaiting confirmation'
        CONFIRMED = 'confirmed', 'Confirmed'
        COMPLETED = 'completed', 'Completed'
        CANCELLED = 'cancelled', 'Cancelled'

    id = models.UUIDField(primary_key=True, default=uuid.uuid4, editable=False)
    agency = models.ForeignKey(settings.AUTH_USER_MODEL, on_delete=models.CASCADE, related_name='agency_events')
    title = models.CharField(max_length=140)
    client_name = models.CharField(max_length=120, blank=True)
    venue = models.CharField(max_length=160, blank=True)
    city = models.CharField(max_length=100, blank=True)
    country = models.CharField(max_length=2, blank=True)
    starts_at = models.DateTimeField()
    ends_at = models.DateTimeField()
    status = models.CharField(max_length=24, choices=Status.choices, default=Status.PLANNING)
    progress = models.PositiveSmallIntegerField(default=0)
    staff = models.ManyToManyField(TeamMember, blank=True, related_name='events')
    staff_needed = models.PositiveSmallIntegerField(default=0)
    budget_amount = models.DecimalField(max_digits=10, decimal_places=2, null=True, blank=True)
    currency = models.CharField(max_length=3, choices=Currency.choices, default=Currency.EUR)
    notes = models.TextField(max_length=1000, blank=True)
    created_at = models.DateTimeField(auto_now_add=True)

    class Meta:
        ordering = ['starts_at']
        constraints = [
            models.CheckConstraint(condition=Q(ends_at__gt=F('starts_at')), name='agency_event_ends_after_start'),
            models.CheckConstraint(condition=Q(progress__lte=100), name='agency_event_progress_max_100'),
        ]


class Production(models.Model):
    """A photo or video production. Photographers and videomakers are booked
    onto it with ordinary bookings (Assignment.production)."""

    class Kind(models.TextChoices):
        PHOTO = 'photo', 'Photo'
        VIDEO = 'video', 'Video'
        BOTH = 'photo_video', 'Photo & video'

    class Status(models.TextChoices):
        REQUESTED = 'requested', 'Requested'
        PLANNED = 'planned', 'Planned'
        IN_PRODUCTION = 'in_production', 'In production'
        POST_PRODUCTION = 'post_production', 'Post-production'
        DELIVERED = 'delivered', 'Delivered'
        CANCELLED = 'cancelled', 'Cancelled'

    ACTIVE = [Status.PLANNED, Status.IN_PRODUCTION, Status.POST_PRODUCTION]

    id = models.UUIDField(primary_key=True, default=uuid.uuid4, editable=False)
    agency = models.ForeignKey(settings.AUTH_USER_MODEL, on_delete=models.CASCADE, related_name='productions')
    title = models.CharField(max_length=140)
    client_name = models.CharField(max_length=120, blank=True)
    kind = models.CharField(max_length=12, choices=Kind.choices, default=Kind.PHOTO)
    status = models.CharField(max_length=16, choices=Status.choices, default=Status.REQUESTED)
    shoot_starts_at = models.DateTimeField(null=True, blank=True)
    shoot_ends_at = models.DateTimeField(null=True, blank=True)
    location = models.CharField(max_length=160, blank=True)
    progress = models.PositiveSmallIntegerField(default=0)
    # Agency staff working on it (the creatives themselves are booked via Assignment).
    team = models.ManyToManyField(TeamMember, blank=True, related_name='productions')
    notes = models.TextField(max_length=1000, blank=True)
    created_at = models.DateTimeField(auto_now_add=True)

    class Meta:
        ordering = [F('shoot_starts_at').asc(nulls_last=True), '-created_at']
        constraints = [models.CheckConstraint(condition=Q(progress__lte=100), name='production_progress_max_100')]


class AvailabilityBlock(models.Model):
    """Time when a talent or a team member is not available (or only on hold)."""

    class Kind(models.TextChoices):
        UNAVAILABLE = 'unavailable', 'Unavailable'
        HOLD = 'hold', 'On hold'

    id = models.UUIDField(primary_key=True, default=uuid.uuid4, editable=False)
    agency = models.ForeignKey(settings.AUTH_USER_MODEL, on_delete=models.CASCADE, related_name='availability_blocks')
    talent = models.ForeignKey(
        settings.AUTH_USER_MODEL, on_delete=models.CASCADE, null=True, blank=True, related_name='availability_blocks_as_talent'
    )
    member = models.ForeignKey(TeamMember, on_delete=models.CASCADE, null=True, blank=True, related_name='availability_blocks')
    kind = models.CharField(max_length=12, choices=Kind.choices, default=Kind.UNAVAILABLE)
    starts_at = models.DateTimeField()
    ends_at = models.DateTimeField()
    note = models.CharField(max_length=140, blank=True)

    class Meta:
        ordering = ['starts_at']
        constraints = [
            models.CheckConstraint(condition=Q(ends_at__gt=F('starts_at')), name='availability_ends_after_start'),
            models.CheckConstraint(
                condition=(Q(talent__isnull=False) & Q(member__isnull=True)) | (Q(talent__isnull=True) & Q(member__isnull=False)),
                name='availability_for_one_person',
            ),
        ]


# ---------- Finance ----------


class Invoice(models.Model):
    class Direction(models.TextChoices):
        RECEIVABLE = 'receivable', 'To a client (money in)'
        PAYABLE = 'payable', 'To pay (money out)'

    class Status(models.TextChoices):
        DRAFT = 'draft', 'Draft'
        SENT = 'sent', 'Sent'
        PAID = 'paid', 'Paid'
        VOID = 'void', 'Void'

    id = models.UUIDField(primary_key=True, default=uuid.uuid4, editable=False)
    agency = models.ForeignKey(settings.AUTH_USER_MODEL, on_delete=models.CASCADE, related_name='invoices')
    direction = models.CharField(max_length=10, choices=Direction.choices, default=Direction.RECEIVABLE)
    number = models.CharField(max_length=40)
    counterparty = models.CharField(max_length=120)
    assignment = models.ForeignKey(Assignment, on_delete=models.SET_NULL, null=True, blank=True, related_name='invoices')
    issue_date = models.DateField()
    due_date = models.DateField()
    amount = models.DecimalField(max_digits=12, decimal_places=2)
    currency = models.CharField(max_length=3, choices=Currency.choices, default=Currency.EUR)
    status = models.CharField(max_length=6, choices=Status.choices, default=Status.DRAFT)
    paid_on = models.DateField(null=True, blank=True)
    notes = models.TextField(max_length=1000, blank=True)
    created_at = models.DateTimeField(auto_now_add=True)

    class Meta:
        ordering = ['-issue_date', '-created_at']
        constraints = [
            models.UniqueConstraint(fields=['agency', 'direction', 'number'], name='unique_invoice_number'),
            models.CheckConstraint(condition=Q(amount__gte=0), name='invoice_amount_not_negative'),
            models.CheckConstraint(condition=Q(due_date__gte=F('issue_date')), name='invoice_due_after_issue'),
        ]

    def is_overdue(self, today):
        return self.status == self.Status.SENT and self.due_date < today


class Expense(models.Model):
    class Category(models.TextChoices):
        TRAVEL = 'travel', 'Travel'
        PRODUCTION = 'production', 'Production'
        VENUE = 'venue', 'Venue'
        MARKETING = 'marketing', 'Marketing'
        OFFICE = 'office', 'Office'
        FEES = 'fees', 'Fees & commissions'
        OTHER = 'other', 'Other'

    id = models.UUIDField(primary_key=True, default=uuid.uuid4, editable=False)
    agency = models.ForeignKey(settings.AUTH_USER_MODEL, on_delete=models.CASCADE, related_name='expenses')
    spent_on = models.DateField()
    category = models.CharField(max_length=12, choices=Category.choices, default=Category.OTHER)
    description = models.CharField(max_length=160)
    amount = models.DecimalField(max_digits=12, decimal_places=2)
    currency = models.CharField(max_length=3, choices=Currency.choices, default=Currency.EUR)
    created_at = models.DateTimeField(auto_now_add=True)

    class Meta:
        ordering = ['-spent_on', '-created_at']
        constraints = [models.CheckConstraint(condition=Q(amount__gte=0), name='expense_amount_not_negative')]


# ---------- Tasks: one system for every role ----------


class TeamTask(models.Model):
    """A to-do. Who sees it follows from `assignee`, `assigned_role` and
    `shared_with` (see tasks.py); every role's To-Do list reads this table."""

    class Priority(models.TextChoices):
        LOW = 'low', 'Low'
        MEDIUM = 'medium', 'Medium'
        HIGH = 'high', 'High'
        URGENT = 'urgent', 'Urgent'

    class Status(models.TextChoices):
        TODO = 'todo', 'To do'
        IN_PROGRESS = 'in_progress', 'In progress'
        COMPLETED = 'completed', 'Completed'

    id = models.UUIDField(primary_key=True, default=uuid.uuid4, editable=False)
    agency = models.ForeignKey(settings.AUTH_USER_MODEL, on_delete=models.CASCADE, related_name='team_tasks')
    title = models.CharField(max_length=140)
    description = models.TextField(max_length=2000, blank=True)
    # Assigned person (null: nobody in particular).
    member = models.ForeignKey(TeamMember, on_delete=models.SET_NULL, null=True, blank=True, related_name='tasks')
    # Or a whole role, e.g. "every booking manager".
    assigned_role = models.CharField(max_length=30, choices=AgencyRole.choices, blank=True)
    shared_with = models.ManyToManyField(TeamMember, blank=True, related_name='shared_tasks')
    department = models.CharField(max_length=80, blank=True)
    priority = models.CharField(max_length=6, choices=Priority.choices, default=Priority.MEDIUM)
    status = models.CharField(max_length=12, choices=Status.choices, default=Status.TODO)
    progress = models.PositiveSmallIntegerField(default=0)
    due_date = models.DateField(null=True, blank=True)
    # Who created it: a member, or null for the agency account (company owner).
    created_by = models.ForeignKey(TeamMember, on_delete=models.SET_NULL, null=True, blank=True, related_name='created_tasks')
    related_assignment = models.ForeignKey(Assignment, on_delete=models.SET_NULL, null=True, blank=True, related_name='+')
    related_event = models.ForeignKey(AgencyEvent, on_delete=models.SET_NULL, null=True, blank=True, related_name='tasks')
    related_production = models.ForeignKey(Production, on_delete=models.SET_NULL, null=True, blank=True, related_name='tasks')
    related_casting = models.ForeignKey(Casting, on_delete=models.SET_NULL, null=True, blank=True, related_name='tasks')
    related_talent = models.ForeignKey(settings.AUTH_USER_MODEL, on_delete=models.SET_NULL, null=True, blank=True, related_name='+')
    created_at = models.DateTimeField(auto_now_add=True)
    updated_at = models.DateTimeField(auto_now=True)
    completed_at = models.DateTimeField(null=True, blank=True)

    class Meta:
        ordering = [F('due_date').asc(nulls_last=True), 'created_at']
        constraints = [models.CheckConstraint(condition=Q(progress__lte=100), name='task_progress_max_100')]

    def __str__(self):
        return self.title

    def is_overdue(self, today):
        return self.status != self.Status.COMPLETED and self.due_date is not None and self.due_date < today
