from django.contrib import admin

from .models import Application, ApplicationEvent


class EventInline(admin.TabularInline):
    model = ApplicationEvent
    extra = 0
    readonly_fields = ['actor', 'action', 'amount', 'round', 'note', 'status_after', 'created_at']
    can_delete = False


@admin.register(Application)
class ApplicationAdmin(admin.ModelAdmin):
    list_display = ['job', 'professional', 'status', 'current_price', 'agreed_price', 'client_counteroffers', 'updated_at']
    list_filter = ['status']
    search_fields = ['job__title', 'professional__email']
    readonly_fields = ['assignment']
    inlines = [EventInline]
