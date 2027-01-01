import os
import secrets
from pathlib import Path

from django.core.exceptions import ImproperlyConfigured

BASE = Path(__file__).resolve().parent.parent
LOCAL = Path(os.getenv("MR_LOCAL", BASE / ".local"))
LOCAL.mkdir(exist_ok=True, parents=True)


def secret(name):
    path = LOCAL / name
    if not path.exists():
        path.write_text(secrets.token_urlsafe(32))
    return path.read_text().strip()


SECRET_KEY = secret("django")
ALLOWED_HOSTS = ["localhost", "127.0.0.1", "testserver"]
if os.getenv("MR_DEMO_HOST"):
    ALLOWED_HOSTS.append(os.environ["MR_DEMO_HOST"])
ROOT_URLCONF = "urls"
INSTALLED_APPS = [
    "django.contrib.contenttypes",
    "django.contrib.sessions",
    "django.contrib.postgres",
    "rest_framework",
    "drf_spectacular",
    "core",
]
MIDDLEWARE = [
    "django.middleware.security.SecurityMiddleware",
    "django.contrib.sessions.middleware.SessionMiddleware",
    "django.middleware.csrf.CsrfViewMiddleware",
    "django.middleware.clickjacking.XFrameOptionsMiddleware",
]
SESSION_COOKIE_NAME = "marshrut"
CSRF_COOKIE_NAME = "mr_csrf"
SESSION_COOKIE_SAMESITE = "Strict"
SESSION_COOKIE_AGE = 43200
SESSION_COOKIE_SECURE = CSRF_COOKIE_SECURE = os.getenv("HTTPS") == "1"
REST_FRAMEWORK = {
    "DEFAULT_AUTHENTICATION_CLASSES": [],
    "UNAUTHENTICATED_USER": None,
    "DEFAULT_SCHEMA_CLASS": "drf_spectacular.openapi.AutoSchema",
    "DEFAULT_RENDERER_CLASSES": ["rest_framework.renderers.JSONRenderer"],
}
DATABASES = {
    "default": dict(
        ENGINE="django.db.backends.postgresql",
        HOST=os.getenv("MR_PG_HOST", "127.0.0.1"),
        PORT=os.getenv("MR_PG_PORT", "55437"),
        OPTIONS={"pool": {"min_size": 2, "max_size": 56}},
        NAME=os.getenv("MR_DB", "marshrut_demo"),
        USER="postgres",
        PASSWORD=os.getenv("PGPASSWORD", "local-demo-only"),
    )
}
DEFAULT_AUTO_FIELD = "django.db.models.BigAutoField"
USE_TZ = True
TIME_ZONE = "Europe/Astrakhan"
LANGUAGE_CODE = "ru"
CSRF_TRUSTED_ORIGINS = ["http://localhost:5173", "http://127.0.0.1:5173"]
DOC_KEY = secret("documents")

WAIT_SECONDS = min(300, max(1, int(os.getenv("MR_WAIT_SECONDS", "300"))))

# Absolute links never use Host or forwarded headers from a request.
MR_SITE_URL = os.getenv("MR_SITE_URL", "http://127.0.0.1:5173").rstrip("/")
MR_FIXTURES = os.getenv("MR_FIXTURES") == "1" and not SESSION_COOKIE_SECURE
SESSION_COOKIE_HTTPONLY = True
SECURE_REFERRER_POLICY = "no-referrer"
EMAIL_HOST = os.getenv("MR_EMAIL_HOST", "127.0.0.1")
EMAIL_PORT = int(os.getenv("MR_EMAIL_PORT", "1025"))
EMAIL_HOST_USER = os.getenv("MR_EMAIL_USER", "")
EMAIL_HOST_PASSWORD = os.getenv("MR_EMAIL_PASSWORD", "")
EMAIL_USE_TLS = os.getenv("MR_EMAIL_TLS") == "1"
EMAIL_USE_SSL = os.getenv("MR_EMAIL_SSL") == "1"
if EMAIL_USE_TLS and EMAIL_USE_SSL:
    raise ImproperlyConfigured(
        "Выберите один режим SMTP: MR_EMAIL_TLS или MR_EMAIL_SSL"
    )
EMAIL_TIMEOUT = 5
DEFAULT_FROM_EMAIL = os.getenv("MR_EMAIL_FROM", "MARSHRUT <mail@marshrut.test>")
PASSWORD_HASHERS = [
    "django.contrib.auth.hashers.Argon2PasswordHasher",
    "django.contrib.auth.hashers.PBKDF2PasswordHasher",
]

# Only sandbox credentials are accepted. Local simulation never calls a bank.
CHECKOUT = os.getenv("MR_CHECKOUT", "local")
if CHECKOUT not in ("local", "yookassa"):
    raise ImproperlyConfigured("MR_CHECKOUT: local или yookassa")
PREPAY = True
YOO_SHOP_ID = os.getenv("MR_YOO_SHOP_ID", "")
YOO_SHOP_KEY = os.getenv("MR_YOO_SHOP_KEY", "")
YOO_AGENT_ID = os.getenv("MR_YOO_AGENT_ID", "")
YOO_AGENT_KEY = os.getenv("MR_YOO_AGENT_KEY", "")
TEST_RESERVE = int(os.getenv("MR_TEST_RESERVE_KOPECKS", "10000000"))
SALES_PAUSED = os.getenv("MR_SALES_PAUSED") == "1"
PAYOUTS_PAUSED = os.getenv("MR_PAYOUTS_PAUSED") == "1"
