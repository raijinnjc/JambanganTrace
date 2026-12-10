from django.shortcuts import redirect, render
from django.views.decorators.cache import never_cache
from django.views.decorators.csrf import ensure_csrf_cookie
from django.views.decorators.http import require_GET

from .api import principal


@require_GET
@never_cache
@ensure_csrf_cookie
def workspace(request, login=False):
    account = principal(request.user) if request.user.is_authenticated else None
    if account and login:
        return redirect("dashboard")
    if not account and not login:
        target = "/masuk/?expired=1" if getattr(request, "jt_session_expired", False) else "/masuk/"
        return redirect(target)
    return render(request, "workspace.html", {
        "account": account,
        "session_expired": request.GET.get("expired") == "1",
    })


@require_GET
def explore(request, screen="intro"):
    return render(request, "explore.html", {"screen": screen})
