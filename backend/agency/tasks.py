"""
One task system for every role; what each person sees is a filter on it.

- "Mine": assigned to me, to one of my roles, or shared with me.
- Visible: mine, plus tasks I created; everything with `tasks.view_all`.
- Anyone can update the progress of a task they can see. Editing the task
  itself (title, assignee, due date …) or deleting it needs `tasks.view_all`
  or being its creator.
"""
from django.db.models import Q
from django.utils import timezone

from . import permissions as perms
from .models import TeamTask


def mine_filter(ws):
    me = ws.me_members()
    q = Q(assigned_role__in=ws.active_roles) | Q(member__in=me) | Q(shared_with__in=me)
    if ws.is_owner_account and not ws.preview_role:
        # The agency account also owns everything nobody in particular was given.
        q |= Q(member__isnull=True, assigned_role='')
    return q


def mine(ws):
    return TeamTask.objects.filter(agency=ws.agency).filter(mine_filter(ws)).distinct()


def visible(ws):
    tasks = TeamTask.objects.filter(agency=ws.agency)
    if ws.has(perms.TASKS_VIEW_ALL):
        return tasks
    q = mine_filter(ws)
    if ws.member is not None and not ws.preview_role:
        q |= Q(created_by=ws.member)
    return tasks.filter(q).distinct()


def can_edit(ws, task):
    """Change what the task is, or delete it (not only its progress)."""
    if ws.has(perms.TASKS_VIEW_ALL):
        return True
    if ws.preview_role:
        return False
    if ws.member is not None:
        return task.created_by_id == ws.member.pk
    return ws.is_owner_account


def with_status(tasks, status):
    """`overdue` is not stored: it is an open task whose due date has passed."""
    today = timezone.localdate()
    if status == 'overdue':
        return tasks.exclude(status=TeamTask.Status.COMPLETED).filter(due_date__lt=today)
    if status == 'open':
        return tasks.exclude(status=TeamTask.Status.COMPLETED)
    if status in TeamTask.Status.values:
        return tasks.filter(status=status)
    return tasks
