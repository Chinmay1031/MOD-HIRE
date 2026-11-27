from django.urls import path

from . import views

urlpatterns = [
    path('csrf/', views.csrf, name='csrf'),
    path('login/', views.sign_in, name='login'),
    path('logout/', views.sign_out, name='logout'),
    path('me/', views.me, name='me'),
    path('password-reset/', views.request_password_reset, name='password-reset'),
    path('password-reset/confirm/', views.confirm_password_reset, name='password-reset-confirm'),
    path('phone/send-code/', views.send_phone_code, name='phone-send-code'),
    path('phone/verify/', views.verify_phone_code, name='phone-verify'),
    path('verify-email/', views.verify_email, name='verify-email'),
    path('resend-verification/', views.resend_verification, name='resend-verification'),
]
