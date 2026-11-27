"""
Applications to jobs and their structured price negotiation.

One application per professional per job. Prices move only through fixed
actions (accept, request a price, counteroffer, decline); every step is kept
as an ApplicationEvent, so the history survives whatever the outcome. There is
no free-text conversation: a request or counteroffer carries at most a
300-character justification.

Agreeing on a price never hires anyone: only the job's poster confirming
("hire") does, and that creates the booking (agency.Assignment).
"""
import uuid

from django.conf import settings
from django.db import models


class Application(models.Model):
    MAX_CLIENT_COUNTEROFFERS = 2

    class Status(models.TextChoices):
        INVITED = 'invited', 'Invited'
        REQUESTED = 'requested', 'Negotiation requested'
        COUNTERED = 'countered', 'Client counteroffer'
        AGREED = 'agreed', 'Price agreed — awaiting client selection'
        WAITLISTED = 'waitlisted', 'Waitlisted'
        HIRED = 'hired', 'Hired / Confirmed'
        DECLINED = 'declined', 'Offer declined'
        NOT_SELECTED = 'not_selected', 'Not selected'

    # Still in play (not hired, declined or turned down).
    OPEN = [Status.INVITED, Status.REQUESTED, Status.COUNTERED, Status.AGREED, Status.WAITLISTED]

    id = models.UUIDField(primary_key=True, default=uuid.uuid4, editable=False)
    job = models.ForeignKey('community.Job', on_delete=models.CASCADE, related_name='applications')
    professional = models.ForeignKey(settings.AUTH_USER_MODEL, on_delete=models.CASCADE, related_name='job_applications')
    status = models.CharField(max_length=14, choices=Status.choices)
    # The job's price when the application started (null: no price published).
    initial_price = models.DecimalField(max_digits=10, decimal_places=2, null=True, blank=True)
    # The price currently on the table (the last request or counteroffer).
    current_price = models.DecimalField(max_digits=10, decimal_places=2, null=True, blank=True)
    agreed_price = models.DecimalField(max_digits=10, decimal_places=2, null=True, blank=True)
    client_counteroffers = models.PositiveSmallIntegerField(default=0)
    # Set when hired: the confirmed booking.
    assignment = models.OneToOneField(
        'agency.Assignment', on_delete=models.SET_NULL, null=True, blank=True, related_name='application'
    )
    created_at = models.DateTimeField(auto_now_add=True)
    updated_at = models.DateTimeField(auto_now=True)

    class Meta:
        ordering = ['-updated_at']
        constraints = [
            models.UniqueConstraint(fields=['job', 'professional'], name='one_application_per_job'),
            models.CheckConstraint(condition=models.Q(client_counteroffers__lte=2), name='max_two_client_counteroffers'),
        ]

    def __str__(self):
        return f'{self.professional} → {self.job}'


class ApplicationEvent(models.Model):
    """One step of the negotiation or selection: who did what, at which price."""

    class Actor(models.TextChoices):
        CLIENT = 'client', 'Client'
        PROFESSIONAL = 'professional', 'Professional'

    class Action(models.TextChoices):
        INVITED = 'invited', 'Invited to the job'
        APPLIED = 'applied', 'Applied at the offered price'
        REQUESTED = 'requested', 'Requested a different price'
        COUNTERED = 'countered', 'Counteroffer'
        ACCEPTED = 'accepted', 'Accepted the price'
        DECLINED = 'declined', 'Declined'
        WAITLISTED = 'waitlisted', 'Added to the waiting list'
        HIRED = 'hired', 'Confirmed and hired'
        NOT_SELECTED = 'not_selected', 'Not selected'

    id = models.UUIDField(primary_key=True, default=uuid.uuid4, editable=False)
    application = models.ForeignKey(Application, on_delete=models.CASCADE, related_name='events')
    actor = models.CharField(max_length=12, choices=Actor.choices)
    action = models.CharField(max_length=14, choices=Action.choices)
    amount = models.DecimalField(max_digits=10, decimal_places=2, null=True, blank=True)
    # Client counteroffer round (1 or 2) for counteroffers; 0 otherwise.
    round = models.PositiveSmallIntegerField(default=0)
    note = models.CharField(max_length=300, blank=True)
    status_after = models.CharField(max_length=14, choices=Application.Status.choices)
    created_at = models.DateTimeField(auto_now_add=True)

    class Meta:
        ordering = ['created_at']
