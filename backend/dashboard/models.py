"""
Model dashboard: private drafts versus the published profile.

The draft is the live profile data (profiles.ModelProfile, ModelMeasurements,
MediaItem and the user's display name): registration and the dashboard both
edit it, and autosave writes to it. Clients never see it.

What clients see is a snapshot taken by "Publish changes": PublishedProfile
(text) and PublishedMedia (images). Discarding a draft copies the snapshot back.
Draft and published copies of an image share one file; a file is deleted only
when neither copy refers to it any more (see drafts.release_file).
"""
import uuid

from django.conf import settings
from django.db import models


class DraftState(models.Model):
    """Per-model bookkeeping for the draft: version for conflict detection."""

    user = models.OneToOneField(settings.AUTH_USER_MODEL, on_delete=models.CASCADE, related_name='draft_state')
    # Increases on every saved change; a save based on an older version is refused.
    version = models.PositiveIntegerField(default=1)
    saved_at = models.DateTimeField(null=True, blank=True)
    # Notification preferences (no notifications are sent yet; stored for when they are).
    notifications = models.JSONField(default=dict, blank=True)


class PublishedProfile(models.Model):
    user = models.OneToOneField(
        settings.AUTH_USER_MODEL, on_delete=models.CASCADE, related_name='published_profile'
    )
    # Full draft content at publish time (incl. private settings), used to discard drafts.
    content = models.JSONField(default=dict)
    # What clients see: content filtered by every visibility setting.
    public_data = models.JSONField(default=dict)
    published_at = models.DateTimeField()


class PublishedMedia(models.Model):
    """One image as it was at publish time. Private ones are kept for discarding
    drafts but never served publicly."""

    id = models.UUIDField(primary_key=True, default=uuid.uuid4, editable=False)
    user = models.ForeignKey(settings.AUTH_USER_MODEL, on_delete=models.CASCADE, related_name='published_media')
    # The draft MediaItem this was published from (and is restored to on discard).
    source_id = models.UUIDField()
    kind = models.CharField(max_length=20)
    file = models.CharField(max_length=255)
    width = models.PositiveIntegerField(default=0)
    height = models.PositiveIntegerField(default=0)
    title = models.CharField(max_length=150, blank=True)
    description = models.CharField(max_length=300, blank=True)
    copyright_notice = models.CharField(max_length=200, blank=True)
    credits = models.CharField(max_length=300, blank=True)
    project_credits = models.CharField(max_length=300, blank=True)
    is_public = models.BooleanField(default=True)
    is_main = models.BooleanField(default=False)
    video = models.CharField(max_length=255, blank=True)
    focal_x = models.PositiveSmallIntegerField(default=50)
    focal_y = models.PositiveSmallIntegerField(default=50)
    position = models.PositiveIntegerField(default=0)

    class Meta:
        ordering = ['kind', 'position']


class EmailChangeRequest(models.Model):
    """A new address takes effect only after a code sent to it is entered."""

    user = models.ForeignKey(settings.AUTH_USER_MODEL, on_delete=models.CASCADE, related_name='email_changes')
    new_email = models.EmailField()
    code_hash = models.CharField(max_length=64)
    created_at = models.DateTimeField(auto_now_add=True)
    expires_at = models.DateTimeField()
    attempts = models.PositiveSmallIntegerField(default=0)
    used_at = models.DateTimeField(null=True, blank=True)

    class Meta:
        ordering = ['-created_at']


class DeletionRequest(models.Model):
    """A request to delete the account. Staff carry it out (legal retention
    checks, published content); the user can cancel until then."""

    user = models.OneToOneField(settings.AUTH_USER_MODEL, on_delete=models.CASCADE, related_name='deletion_request')
    requested_at = models.DateTimeField(auto_now_add=True)
    reason = models.CharField(max_length=500, blank=True)
