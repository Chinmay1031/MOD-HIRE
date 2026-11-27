from django.contrib import admin
from django.contrib.auth.admin import UserAdmin as BaseUserAdmin

from .models import Consent, User


@admin.register(User)
class UserAdmin(BaseUserAdmin):
    ordering = ['-date_joined']
    list_display = ['email', 'role', 'first_name', 'last_name', 'email_verified_at', 'onboarding_completed_at']
    list_filter = ['role', 'is_staff']
    search_fields = ['email', 'first_name', 'last_name', 'display_name']
    fieldsets = [
        (None, {'fields': ['email', 'password', 'role']}),
        ('Personal', {'fields': ['first_name', 'last_name', 'display_name', 'date_of_birth']}),
        ('Verification', {'fields': ['email_verified_at', 'phone', 'phone_verified_at']}),
        ('Onboarding', {'fields': ['onboarding_step', 'onboarding_completed_at']}),
        ('Permissions', {'fields': ['is_active', 'is_staff', 'is_superuser', 'groups', 'user_permissions']}),
    ]
    add_fieldsets = [(None, {'classes': ['wide'], 'fields': ['email', 'role', 'password1', 'password2']})]


@admin.register(Consent)
class ConsentAdmin(admin.ModelAdmin):
    list_display = ['user', 'kind', 'granted', 'document_version', 'recorded_at']
    list_filter = ['kind', 'granted']
    readonly_fields = ['user', 'kind', 'granted', 'document_version', 'recorded_at']
