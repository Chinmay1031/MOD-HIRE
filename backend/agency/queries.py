"""
Every agency query starts from the agency account, so one agency can never
read another's roster, bookings or team.
"""
from django.contrib.auth import get_user_model
from django.db.models import Q

from accounts.models import Role
from profiles.models import AgencyInvitation

from .models import Assignment, Shift, TeamMember

User = get_user_model()

# The two hiring pages: models, and photographers/videomakers ("PH/VM").
GROUPS = {
    'models': [Role.MODEL],
    'creatives': [Role.PHOTOGRAPHER, Role.VIDEOMAKER],
}
TALENT_ROLES = [role for roles in GROUPS.values() for role in roles]


def group_of(role):
    return next((group for group, roles in GROUPS.items() if role in roles), None)


def roster(agency):
    """Talent who accepted one of the agency's invitations."""
    accepted = AgencyInvitation.objects.filter(agency=agency, status=AgencyInvitation.Status.ACCEPTED)
    return User.objects.filter(pk__in=accepted.values('invitee'), role__in=TALENT_ROLES)


def active(users):
    """Approved talent: the account is enabled and registration is finished."""
    return users.filter(is_active=True, onboarding_completed_at__isnull=False)


def published(users):
    return users.filter(
        Q(role=Role.MODEL, modelprofile__is_published=True)
        | Q(role=Role.PHOTOGRAPHER, photographerprofile__is_published=True)
        | Q(role=Role.VIDEOMAKER, videomakerprofile__is_published=True)
    )


def hireable(agency, roles):
    """Who the agency can see and book: published talent, plus its own roster."""
    candidates = active(User.objects.filter(role__in=roles))
    return candidates.filter(Q(pk__in=published(candidates).values('pk')) | Q(pk__in=roster(agency).values('pk')))


def city_filter(text):
    return (
        Q(modelprofile__city__icontains=text)
        | Q(photographerprofile__city__icontains=text)
        | Q(videomakerprofile__city__icontains=text)
    )


# ---------- Assignments by state ----------
# Only accepted bookings are ever upcoming, running or finished: an offer that
# hasn't been answered, or was declined, is not work.


def booked(agency):
    return Assignment.objects.filter(agency=agency, status=Assignment.Status.ACCEPTED)


def working(agency, now):
    return booked(agency).filter(starts_at__lte=now, ends_at__gt=now)


def upcoming(agency, now):
    return booked(agency).filter(starts_at__gt=now)


def completed(agency, now):
    return booked(agency).filter(ends_at__lte=now)


def offers(agency):
    return Assignment.objects.filter(
        agency=agency, status__in=[Assignment.Status.OFFERED, Assignment.Status.DECLINED, Assignment.Status.CANCELLED]
    )


ASSIGNMENT_STATES = {
    'working': lambda agency, now: working(agency, now),
    'upcoming': lambda agency, now: upcoming(agency, now),
    'completed': lambda agency, now: completed(agency, now).order_by('-ends_at'),
    'offers': lambda agency, now: offers(agency).order_by('-created_at'),
}


def state_of(assignment, now):
    if assignment.status != Assignment.Status.ACCEPTED:
        return assignment.status
    if assignment.starts_at > now:
        return 'upcoming'
    return 'working' if assignment.ends_at > now else 'completed'


# ---------- Team ----------


def on_duty(agency, now):
    """Active members with a shift running right now."""
    running = Shift.objects.filter(member__agency=agency, starts_at__lte=now, ends_at__gt=now)
    return TeamMember.objects.filter(agency=agency, is_active=True, pk__in=running.values('member'))
