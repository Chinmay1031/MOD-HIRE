from django.contrib import admin, messages
from django.core.exceptions import ValidationError

from .models import LegalDocument, LegalDocumentVersion, VersionStatus


class VersionInline(admin.TabularInline):
    model = LegalDocumentVersion
    extra = 0
    fields = ['version', 'status', 'effective_at', 'approved_at', 'approved_by']
    readonly_fields = fields
    show_change_link = True
    can_delete = False


@admin.register(LegalDocument)
class LegalDocumentAdmin(admin.ModelAdmin):
    list_display = ['title', 'slug', 'position']
    readonly_fields = ['slug']
    inlines = [VersionInline]

    def has_add_permission(self, request):
        return False  # the nine documents are fixed (see DocumentSlug)

    def has_delete_permission(self, request, obj=None):
        return False


@admin.register(LegalDocumentVersion)
class LegalDocumentVersionAdmin(admin.ModelAdmin):
    list_display = ['document', 'version', 'status', 'effective_at', 'approved_by']
    list_filter = ['status', 'document']
    actions = ['approve']

    def get_readonly_fields(self, request, obj=None):
        locked = ['status', 'approved_at', 'approved_by']
        if obj and obj.status == VersionStatus.APPROVED:
            return locked + ['document', 'version', 'body', 'effective_at', 'change_note']
        return locked

    def has_delete_permission(self, request, obj=None):
        # Approved versions are the record of what users accepted.
        return obj is None or obj.status == VersionStatus.DRAFT

    @admin.action(description='Approve and publish the selected versions', permissions=['approve'])
    def approve(self, request, queryset):
        for version in queryset:
            try:
                version.approve(request.user)
            except ValidationError as err:
                self.message_user(request, f'{version}: {err.messages[0]}', messages.ERROR)
            else:
                self.message_user(request, f'{version} approved.', messages.SUCCESS)

    def has_approve_permission(self, request):
        return request.user.has_perm('legal.approve_legaldocumentversion')
