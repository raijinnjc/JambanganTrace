from datetime import timedelta

from django.conf import settings
from django.contrib.auth import authenticate, login, logout
from django.db import transaction
from django.http import JsonResponse
from django.utils import timezone
from django.utils.crypto import salted_hmac

from .models import Audit, SignInBucket
from .transactions import advisory
from .values import Problem, require, text

IDLE = timedelta(minutes=30)
MAX_AGE = timedelta(hours=8)
LOGIN_WINDOW = timedelta(minutes=5)


class SessionLifetimeMiddleware:
    def __init__(self, get_response):
        self.get_response = get_response

    def __call__(self, request):
        session = request.session
        if "_auth_user_id" in session:
            now = timezone.now().timestamp()
            created = session.get("jt_started", 0)
            touched = session.get("jt_activity", 0)
            if (not request.user.is_authenticated or not request.user.is_active
                    or session.get("jt_auth_epoch") != request.user.auth_epoch
                    or now - created >= MAX_AGE.total_seconds()
                    or now - touched >= IDLE.total_seconds()):
                logout(request)
                request.jt_session_expired = True
            else:
                session["jt_activity"] = now
                session.set_expiry(MAX_AGE - timedelta(seconds=now - created))
        response = self.get_response(request)
        if not request.path.startswith(settings.STATIC_URL):
            response["Cache-Control"] = "no-store"
        return response


def csrf_failure(request, reason=""):
    return JsonResponse({"error": {"code": "CSRF_FAILED", "message": "Sesi formulir tidak sah. Muat ulang halaman."}}, status=403)


def sign_in(request, data):
    alias = text(data, "alias", 64).upper()
    password = data.get("password")
    require(isinstance(password, str) and 0 < len(password) <= 300, "Isi kata sandi sesuai batas karakter.", field="password")
    now = timezone.now()
    source = request.META.get("REMOTE_ADDR", "local")
    keys = sorted((salted_hmac("jt-login-alias", alias, algorithm="sha256").hexdigest(),
                   salted_hmac("jt-login-source", source, algorithm="sha256").hexdigest()))
    alias_key = salted_hmac("jt-login-alias", alias, algorithm="sha256").hexdigest()
    with transaction.atomic():
        buckets = []
        for key in keys:
            advisory(int(key[:15], 16))
            row, _ = SignInBucket.objects.get_or_create(key=key, defaults={"window_at": now})
            if now - row.window_at >= LOGIN_WINDOW:
                row.window_at, row.attempts = now, 0
                row.save(update_fields=["window_at", "attempts"])
            buckets.append(row)
        require(all(row.attempts < (5 if row.key == alias_key else 20) for row in buckets),
                "Terlalu banyak percobaan. Coba kembali dalam beberapa menit.", status=429, code="RATE_LIMITED")
        user = authenticate(request, username=alias, password=password)
        if user is None:
            for row in buckets:
                row.attempts += 1
                row.save(update_fields=["attempts"])
            Audit.objects.create(action="auth.login", result="DENIED", reason="INVALID_CREDENTIALS")
        else:
            Audit.objects.create(action="auth.login", actor=user, result="SUCCESS")
    if user is None:
        raise Problem("Alias atau kata sandi tidak sesuai.", status=401, code="INVALID_CREDENTIALS")
    login(request, user)
    request.session["jt_started"] = now.timestamp()
    request.session["jt_activity"] = now.timestamp()
    request.session["jt_auth_epoch"] = user.auth_epoch
    request.session.set_expiry(MAX_AGE)
    return user


def sign_out(request):
    if request.user.is_authenticated:
        Audit.objects.create(action="auth.logout", actor=request.user, result="SUCCESS")
    logout(request)
