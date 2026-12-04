from django.shortcuts import render
from django.views.decorators.csrf import ensure_csrf_cookie
from django.views.decorators.http import require_GET

from .api import principal


@require_GET
@ensure_csrf_cookie
def workspace(request):
    account = principal(request.user) if request.user.is_authenticated else None
    return render(request, "workspace.html", {
        "account": account,
        "session_expired": getattr(request, "jt_session_expired", False),
    })
