from django.contrib import admin

from .models import DeletionRequest, PublishedProfile


@admin.register(DeletionRequest)
class DeletionRequestAdmin(admin.ModelAdmin):
    list_display = ['user', 'requested_at', 'reason']
    search_fields = ['user__email']
    readonly_fields = ['user', 'requested_at', 'reason']


@admin.register(PublishedProfile)
class PublishedProfileAdmin(admin.ModelAdmin):
    list_display = ['user', 'published_at']
    search_fields = ['user__email']
    readonly_fields = ['user', 'content', 'public_data', 'published_at']
