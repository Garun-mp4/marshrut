from core.api import api
from django.urls import path

urlpatterns = [path("api/v1/<path:path>", api)]
