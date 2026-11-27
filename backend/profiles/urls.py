from django.urls import path

from . import views

urlpatterns = [
    path('registration/options/', views.registration_options, name='registration-options'),
    path('registration/account/', views.create_account, name='registration-account'),
    path('registration/me/', views.onboarding_state, name='registration-me'),
    path('registration/step/', views.save_step, name='registration-step'),
    path('registration/complete/', views.complete_onboarding, name='registration-complete'),
    path('registration/media/', views.upload_media, name='media-upload'),
    path('registration/media/order/', views.reorder_media, name='media-order'),
    path('registration/media/<uuid:item_id>/', views.media_item, name='media-item'),
    path('media/<uuid:item_id>/file/', views.media_file, name='media-file'),
    path('registration/videos/', views.add_video, name='video-add'),
    path('registration/videos/<uuid:video_id>/', views.delete_video, name='video-delete'),
    path('agency/invitations/', views.agency_invitations, name='agency-invitations'),
    path('invitations/', views.my_invitations, name='my-invitations'),
    path('invitations/<uuid:invitation_id>/respond/', views.respond_to_invitation, name='invitation-respond'),
]
