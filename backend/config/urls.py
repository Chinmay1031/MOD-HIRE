from django.contrib import admin
from django.urls import include, path

# Uploaded images are not served from /media/: they go through permission-checked
# views (profiles.views.media_file for the owner, dashboard.views.public_media
# for published images), so drafts and private photos have no public URL.
urlpatterns = [
    path('admin/', admin.site.urls),
    path('api/auth/', include('accounts.urls')),
    path('api/', include('profiles.urls')),
    path('api/', include('dashboard.urls')),
    path('api/', include('community.urls')),
    path('api/', include('legal.urls')),
    path('api/', include('agency.urls')),
    path('api/', include('hiring.urls')),
]
