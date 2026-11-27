from django.urls import path

from . import views

urlpatterns = [
    path('dashboard/', views.dashboard, name='dashboard'),
    path('dashboard/draft/', views.save_draft, name='dashboard-draft'),
    path('dashboard/publish/', views.publish, name='dashboard-publish'),
    path('dashboard/discard/', views.discard, name='dashboard-discard'),
    path('dashboard/visibility/', views.visibility, name='dashboard-visibility'),
    path('dashboard/preview/', views.preview, name='dashboard-preview'),
    path('dashboard/media/<uuid:item_id>/crop/', views.crop_media, name='dashboard-media-crop'),
    path('dashboard/media/<uuid:item_id>/blurred/', views.draft_blurred_media, name='dashboard-media-blurred'),
    path('dashboard/media/<uuid:item_id>/video/', views.draft_video, name='dashboard-media-video'),
    path('dashboard/videos/', views.upload_video, name='dashboard-video-upload'),
    path('dashboard/media/<uuid:item_id>/replace/', views.replace_media, name='dashboard-media-replace'),
    path('dashboard/settings/', views.update_settings, name='dashboard-settings'),
    path('dashboard/account/email/', views.request_email_change, name='dashboard-email'),
    path('dashboard/account/email/confirm/', views.confirm_email_change, name='dashboard-email-confirm'),
    path('dashboard/account/password/', views.change_password, name='dashboard-password'),
    path('dashboard/export/', views.export_data, name='dashboard-export'),
    path('dashboard/deletion/', views.deletion_request, name='dashboard-deletion'),
    path('public/profiles/<uuid:user_id>/', views.public_profile, name='public-profile'),
    path('public/models/<uuid:user_id>/', views.public_profile, name='public-model'),
    path('public/media/<uuid:media_id>/', views.public_media, name='public-media'),
    path('public/media/<uuid:media_id>/blurred/', views.public_blurred_media, name='public-media-blurred'),
    path('public/media/<uuid:media_id>/video/', views.public_video, name='public-media-video'),
]
