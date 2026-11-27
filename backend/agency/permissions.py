"""
Who may do what inside an agency: the single source of truth.

Every agency endpoint calls `workspace(request)` and then `ws.require(...)`
before touching data, so permissions are enforced by the API, not by what the
interface happens to show.

- The agency account itself (role `agency`) is the Company Owner.
- A team member who was given a sign-in (role `staff`) gets the union of the
  permissions of the roles explicitly assigned to them, plus any single
  permissions explicitly granted (e.g. finance access for an administrator).
- Role preview ("Log in as") lets someone holding `roles.preview` see the
  platform as another role. The previewed permissions are always intersected
  with the person's own, so previewing can only ever remove access.
"""
from dataclasses import dataclass, field

from django.conf import settings
from rest_framework.exceptions import PermissionDenied

from accounts.models import Role

from .models import AgencyRole, TeamMember

# ---------- Permissions ----------

OVERVIEW = 'agency.overview'          # agency-wide KPIs and the summary page
SETTINGS = 'agency.settings'          # the agency's own profile and global settings
FINANCE_VIEW = 'finance.view'
FINANCE_MANAGE = 'finance.manage'
TEAM_VIEW = 'team.view'
TEAM_MANAGE = 'team.manage'           # add/edit members and shifts (within own permissions)
TEAM_ACCESS = 'team.access'           # give sign-ins, grant extra permissions
BOOKINGS_VIEW = 'bookings.view'
BOOKINGS_MANAGE = 'bookings.manage'
TALENT_VIEW = 'talent.view'
TALENT_MANAGE = 'talent.manage'
CASTINGS_VIEW = 'castings.view'
CASTINGS_MANAGE = 'castings.manage'
EVENTS_VIEW = 'events.view'
EVENTS_MANAGE = 'events.manage'
PRODUCTIONS_VIEW = 'productions.view'
PRODUCTIONS_MANAGE = 'productions.manage'
TASKS_VIEW_ALL = 'tasks.view_all'     # every task in the agency, not only one's own
TASKS_ASSIGN = 'tasks.assign'         # create tasks for other people or roles
JOBS_POST = 'jobs.post'
PREVIEW = 'roles.preview'             # "Log in as" another role

ALL_PERMISSIONS = frozenset({
    OVERVIEW, SETTINGS, FINANCE_VIEW, FINANCE_MANAGE, TEAM_VIEW, TEAM_MANAGE, TEAM_ACCESS,
    BOOKINGS_VIEW, BOOKINGS_MANAGE, TALENT_VIEW, TALENT_MANAGE, CASTINGS_VIEW, CASTINGS_MANAGE,
    EVENTS_VIEW, EVENTS_MANAGE, PRODUCTIONS_VIEW, PRODUCTIONS_MANAGE, TASKS_VIEW_ALL, TASKS_ASSIGN,
    JOBS_POST, PREVIEW,
})

# Single permissions that may be granted to a member on top of their roles.
# Owner-only powers (settings, sign-ins, preview) are deliberately not grantable.
GRANTABLE = frozenset({FINANCE_VIEW, FINANCE_MANAGE, OVERVIEW, TASKS_VIEW_ALL})

# ---------- Role → permission matrix ----------

ROLE_PERMISSIONS = {
    AgencyRole.COMPANY_OWNER: ALL_PERMISSIONS,
    # Operations and coordination. No finance unless granted explicitly.
    AgencyRole.AGENCY_ADMINISTRATOR: frozenset({
        OVERVIEW, TEAM_VIEW, TEAM_MANAGE, BOOKINGS_VIEW, BOOKINGS_MANAGE, TALENT_VIEW, TALENT_MANAGE,
        CASTINGS_VIEW, CASTINGS_MANAGE, EVENTS_VIEW, EVENTS_MANAGE, PRODUCTIONS_VIEW, PRODUCTIONS_MANAGE,
        TASKS_VIEW_ALL, TASKS_ASSIGN,
    }),
    AgencyRole.BOOKING_MANAGER: frozenset({BOOKINGS_VIEW, BOOKINGS_MANAGE, TALENT_VIEW, CASTINGS_VIEW, TASKS_ASSIGN}),
    AgencyRole.TALENT_MANAGER: frozenset({
        TALENT_VIEW, TALENT_MANAGE, CASTINGS_VIEW, CASTINGS_MANAGE, BOOKINGS_VIEW, TASKS_ASSIGN,
    }),
    AgencyRole.EVENT_MANAGER: frozenset({EVENTS_VIEW, EVENTS_MANAGE, TEAM_VIEW, TALENT_VIEW, TASKS_ASSIGN}),
    AgencyRole.PH_VM_COORDINATOR: frozenset({
        PRODUCTIONS_VIEW, PRODUCTIONS_MANAGE, TALENT_VIEW, BOOKINGS_VIEW, TASKS_ASSIGN,
    }),
    # Financial data only: no operational management, no user management.
    AgencyRole.FINANCIAL_MANAGER: frozenset({FINANCE_VIEW, FINANCE_MANAGE, BOOKINGS_VIEW, TASKS_ASSIGN}),
    # Own tasks, schedule and assignments only (always allowed; see tasks.py).
    AgencyRole.TEAM_MEMBER: frozenset(),
}

assert set(ROLE_PERMISSIONS) == set(AgencyRole.values)

PREVIEW_SESSION_KEY = 'agency_preview_role'


def permissions_for_roles(roles, granted=()):
    perms = set()
    for role in roles:
        perms |= ROLE_PERMISSIONS.get(role, frozenset())
    perms |= {p for p in granted if p in GRANTABLE}
    return frozenset(perms)


def preview_enabled():
    return getattr(settings, 'AGENCY_ROLE_PREVIEW', True)


@dataclass
class Workspace:
    """The agency a request acts for, and with which permissions."""

    agency: object
    user: object
    member: TeamMember | None
    roles: tuple
    base_permissions: frozenset
    preview_role: str | None = None
    permissions: frozenset = field(default=frozenset())

    @property
    def is_owner_account(self):
        return self.member is None

    @property
    def active_roles(self):
        """The roles the workspace is shown as: the previewed one, or the real ones."""
        return (self.preview_role,) if self.preview_role else self.roles

    @property
    def can_preview(self):
        return preview_enabled() and PREVIEW in self.base_permissions

    def has(self, *perms):
        """True when every permission is held."""
        return all(p in self.permissions for p in perms)

    def has_any(self, *perms):
        return any(p in self.permissions for p in perms)

    def require(self, *perms):
        if not self.has(*perms):
            raise PermissionDenied('Your role does not allow this.')

    def require_any(self, *perms):
        if not self.has_any(*perms):
            raise PermissionDenied('Your role does not allow this.')

    def me_members(self):
        """The team members whose personal data ("my tasks", "my schedule") this
        workspace shows: the signed-in member, or everyone holding the previewed role."""
        if self.preview_role:
            return holders_of(self.agency, self.preview_role)
        if self.member is not None:
            return TeamMember.objects.filter(pk=self.member.pk)
        return TeamMember.objects.none()


def holders_of(agency, role):
    """Active members who hold `role`, as primary or additional role."""
    members = TeamMember.objects.filter(agency=agency, is_active=True)
    ids = [m.pk for m in members if role in m.roles]
    return TeamMember.objects.filter(pk__in=ids)


def _resolve(request):
    user = request.user
    if not user.is_authenticated:
        raise PermissionDenied('Sign in first.')
    if user.role == Role.AGENCY:
        if user.onboarding_completed_at is None:
            raise PermissionDenied('Finish your agency registration first.')
        return Workspace(
            agency=user, user=user, member=None,
            roles=(AgencyRole.COMPANY_OWNER.value,), base_permissions=ALL_PERMISSIONS,
        )
    if user.role == Role.STAFF:
        member = (
            TeamMember.objects.select_related('agency').filter(user=user, is_active=True).first()
        )
        if member is None or not member.agency.is_active or member.agency.onboarding_completed_at is None:
            raise PermissionDenied('Your access to this agency is not active.')
        return Workspace(
            agency=member.agency, user=user, member=member, roles=tuple(member.roles),
            base_permissions=permissions_for_roles(member.roles, member.granted_permissions),
        )
    raise PermissionDenied('Only agency accounts and their team can manage the agency.')


def workspace(request):
    """The request's workspace, with the preview role (if any) applied. Cached per request."""
    cached = getattr(request, '_agency_workspace', None)
    if cached is not None:
        return cached
    ws = _resolve(request)
    preview = request.session.get(PREVIEW_SESSION_KEY) if hasattr(request, 'session') else None
    if preview and ws.can_preview and preview in AgencyRole.values and preview not in ws.roles:
        ws.preview_role = preview
        # Never more than the person really has.
        ws.permissions = ROLE_PERMISSIONS[preview] & ws.base_permissions
    else:
        ws.permissions = ws.base_permissions
    request._agency_workspace = ws
    return ws


def can_assign(ws, roles, granted=()):
    """Someone may only hand out roles and permissions they hold themselves."""
    wanted = permissions_for_roles(roles, granted)
    return wanted <= ws.permissions
