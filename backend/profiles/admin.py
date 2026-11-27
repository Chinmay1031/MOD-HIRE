from django.contrib import admin

from .models import (
    AgencyInvitation,
    AgencyProfile,
    ClientProfile,
    MediaItem,
    ModelMeasurements,
    ModelProfile,
    PhotographerProfile,
    Specialization,
    VideoLink,
    VideomakerProfile,
)


@admin.register(Specialization)
class SpecializationAdmin(admin.ModelAdmin):
    list_display = ['label', 'role', 'slug', 'position', 'is_active']
    list_filter = ['role', 'is_active']
    list_editable = ['position', 'is_active']


@admin.register(AgencyProfile)
class AgencyProfileAdmin(admin.ModelAdmin):
    list_display = ['agency_name', 'user', 'country', 'city', 'verification_status']
    list_filter = ['verification_status', 'agency_type']
    search_fields = ['agency_name', 'user__email']


for model in [ModelProfile, PhotographerProfile, VideomakerProfile, ClientProfile]:
    admin.site.register(
        model,
        list_display=['user', 'country', 'city', 'is_published', 'updated_at'],
        search_fields=['user__email'],
    )

admin.site.register(ModelMeasurements, list_display=['user', 'height_cm', 'is_public'])
admin.site.register(MediaItem, list_display=['user', 'kind', 'position', 'created_at'], list_filter=['kind'])
admin.site.register(VideoLink, list_display=['user', 'platform', 'url', 'position'])
admin.site.register(
    AgencyInvitation, list_display=['agency', 'email', 'invited_role', 'status', 'created_at'], list_filter=['status']
)
