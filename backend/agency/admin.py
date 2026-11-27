from django.contrib import admin

from .models import (
    AgencyEvent,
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


@admin.register(Assignment)
class AssignmentAdmin(admin.ModelAdmin):
    list_display = ['title', 'agency', 'talent', 'starts_at', 'ends_at', 'status', 'payment_status']
    list_filter = ['status', 'contract_status', 'payment_status']
    search_fields = ['title', 'client_name', 'agency__email', 'talent__email']


@admin.register(TeamMember)
class TeamMemberAdmin(admin.ModelAdmin):
    list_display = ['name', 'agency', 'role', 'department', 'is_active', 'user']
    list_filter = ['role', 'is_active']
    search_fields = ['name', 'email', 'agency__email']
    raw_id_fields = ['user']


@admin.register(TeamTask)
class TeamTaskAdmin(admin.ModelAdmin):
    list_display = ['title', 'agency', 'member', 'assigned_role', 'priority', 'status', 'due_date']
    list_filter = ['status', 'priority', 'assigned_role']
    search_fields = ['title', 'agency__email']


admin.site.register(Shift, list_display=['member', 'starts_at', 'ends_at'])
admin.site.register(BookingRequest, list_display=['title', 'agency', 'client_name', 'status', 'starts_at'])
admin.site.register(Casting, list_display=['title', 'agency', 'status', 'starts_at'])
admin.site.register(TalentApplication, list_display=['name', 'agency', 'role', 'status', 'created_at'])
admin.site.register(AgencyEvent, list_display=['title', 'agency', 'status', 'starts_at'])
admin.site.register(Production, list_display=['title', 'agency', 'kind', 'status', 'shoot_starts_at'])
admin.site.register(AvailabilityBlock, list_display=['agency', 'talent', 'member', 'kind', 'starts_at', 'ends_at'])
admin.site.register(Invoice, list_display=['number', 'agency', 'direction', 'counterparty', 'amount', 'currency', 'status'])
admin.site.register(Expense, list_display=['description', 'agency', 'category', 'amount', 'currency', 'spent_on'])
