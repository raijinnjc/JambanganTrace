import os
from pathlib import Path

from django.core.exceptions import ImproperlyConfigured

BASE_DIR = Path(__file__).resolve().parent.parent
SECRET_KEY = os.getenv("JT_SECRET_KEY", "")
if len(SECRET_KEY) < 32:
    raise ImproperlyConfigured("JT_SECRET_KEY wajib diisi dengan nilai privat minimal 32 karakter.")
ALLOWED_HOSTS = ["localhost", "127.0.0.1", "[::1]"]
DEBUG = os.getenv("JT_DEBUG") == "1"
INSTALLED_APPS = [
    "django.contrib.auth", "django.contrib.contenttypes", "django.contrib.sessions",
    "django.contrib.staticfiles", "rest_framework", "jt.apps.TraceConfig",
]
MIDDLEWARE = [
    "django.middleware.security.SecurityMiddleware", "django.contrib.sessions.middleware.SessionMiddleware",
    "django.middleware.common.CommonMiddleware", "django.middleware.csrf.CsrfViewMiddleware",
    "django.contrib.auth.middleware.AuthenticationMiddleware", "jt.auth.SessionLifetimeMiddleware",
    "django.middleware.clickjacking.XFrameOptionsMiddleware",
]
ROOT_URLCONF = "config.urls"
TEMPLATES = [{
    "BACKEND": "django.template.backends.django.DjangoTemplates", "DIRS": [BASE_DIR / "templates"],
    "APP_DIRS": True, "OPTIONS": {"context_processors": ["django.template.context_processors.request"]},
}]
WSGI_APPLICATION = "config.wsgi.application"
DATABASES = {"default": {
    "ENGINE": "django.db.backends.postgresql",
    "NAME": os.getenv("JT_DB_NAME", "jambangan_live"),
    "USER": os.getenv("JT_DB_USER", "jt_app"),
    "PASSWORD": os.getenv("JT_DB_PASSWORD", ""),
    "HOST": os.getenv("JT_DB_HOST", "127.0.0.1"),
    "PORT": os.getenv("JT_DB_PORT", "55417"),
    "OPTIONS": {"connect_timeout": 4},
}}
AUTH_USER_MODEL = "jt.Account"
LANGUAGE_CODE = "id"
TIME_ZONE = "Asia/Jakarta"
USE_TZ = True
STATIC_URL = "/static/"
STATICFILES_DIRS = [BASE_DIR / "static"]
EVIDENCE_ROOT = (BASE_DIR / os.getenv("JT_EVIDENCE_ROOT", "private_evidence/live")).resolve()
if any(
    EVIDENCE_ROOT.is_relative_to(path) or path.is_relative_to(EVIDENCE_ROOT)
    for path in STATICFILES_DIRS
):
    raise ImproperlyConfigured("Direktori bukti harus terpisah dari static.")
SESSION_ENGINE = "django.contrib.sessions.backends.db"
SESSION_COOKIE_AGE = 8 * 60 * 60
SESSION_COOKIE_NAME = "jt_session"
SESSION_COOKIE_HTTPONLY = True
SESSION_COOKIE_SAMESITE = "Lax"
SESSION_COOKIE_SECURE = os.getenv("JT_HTTPS") == "1"
CSRF_COOKIE_SECURE = SESSION_COOKIE_SECURE
CSRF_COOKIE_SAMESITE = "Lax"
CSRF_FAILURE_VIEW = "jt.auth.csrf_failure"
X_FRAME_OPTIONS = "DENY"
DATA_UPLOAD_MAX_MEMORY_SIZE = 262144
REST_FRAMEWORK = {
    "DEFAULT_AUTHENTICATION_CLASSES": ["rest_framework.authentication.SessionAuthentication"],
    "DEFAULT_RENDERER_CLASSES": ["rest_framework.renderers.JSONRenderer"],
    "DEFAULT_PARSER_CLASSES": ["rest_framework.parsers.JSONParser"],
    "UNAUTHENTICATED_USER": None,
    "EXCEPTION_HANDLER": "jt.api.api_error",
}
DEFAULT_AUTO_FIELD = "django.db.models.BigAutoField"
