from django.urls import path, re_path

from jt.api import auth_view, resource
from jt.ui import explore, workspace

ROUTES = {
    "dashboard": {"GET": "dashboard"}, "kpis": {"GET": "kpis"}, "recap/lots": {"GET": "recap"},
    "audit": {"GET": "audit"},
    "materials": {"GET": "materials", "POST": "material.new"},
    "materials/<uuid:pk>": {"GET": "material", "PATCH": "material.edit"},
    "materials/<uuid:pk>/post": {"POST": "material.post"},
    "lots": {"GET": "lots", "POST": "lot.new"},
    "lots/<uuid:pk>": {"GET": "lot", "PATCH": "lot.edit"},
    "lots/<uuid:pk>/cancel": {"POST": "lot.cancel"},
    "lots/<uuid:pk>/start": {"POST": "lot.start"},
    "lots/<uuid:pk>/outputs": {"GET": "outputs", "PUT": "lot.outputs"},
    "lots/<uuid:pk>/allocations": {"GET": "allocations"},
    "lots/<uuid:pk>/close": {"POST": "lot.close"},
    "lots/<uuid:pk>/timeline": {"GET": "timeline"},
    "lots/<uuid:pk>/spatial": {"GET": "spatial"},
    "quality/profiles": {"GET": "profiles"},
    "lots/<uuid:pk>/assessments": {"GET": "assessments", "POST": "assessment.new"},
    "assessments/<uuid:pk>": {"GET": "assessment", "PATCH": "assessment.edit"},
    "assessments/<uuid:pk>/submit": {"POST": "assessment.submit"},
    "assessments/<uuid:pk>/decision": {"POST": "assessment.decide"},
    "lots/<uuid:pk>/release": {"GET": "release"},
    "lots/<uuid:pk>/release-requests": {"POST": "release.request"},
    "release-requests/<uuid:pk>/decision": {"POST": "release.decide"},
    "lots/<uuid:pk>/safety": {"GET": "safety"},
    "lots/<uuid:pk>/safety-controls": {"POST": "lot.control"},
    "recipients": {"GET": "recipients"},
    "shipments": {"GET": "shipments", "POST": "shipment.post"},
    "shipments/<uuid:pk>": {"GET": "shipment"},
    "shipments/<uuid:pk>/receipts": {"POST": "receipt.post"},
    "shipments/<uuid:pk>/close-discrepancy": {"POST": "shipment.close"},
    "receipts/<uuid:pk>": {"GET": "receipt"},
    "receipts/<uuid:pk>/usage-claims": {"GET": "claims", "POST": "claim.new"},
    "usage-claims/<uuid:pk>": {"GET": "claim", "PATCH": "claim.edit"},
    "usage-claims/<uuid:pk>/submit": {"POST": "claim.submit"},
    "usage-claims/<uuid:pk>/decision": {"POST": "claim.decide"},
    "corrections": {"GET": "corrections", "POST": "correction.new"},
    "corrections/<uuid:pk>": {"GET": "correction"},
    "corrections/<uuid:pk>/decision": {"POST": "correction.decide"},
    "evidence/catalog": {"GET": "catalog"},
    "evidence/<uuid:pk>/download": {"GET": "download"},
}

urlpatterns = [
    path("", explore, name="intro"),
    path("explore/", explore, {"screen": "explore"}, name="explore"),
    path("explore/map/", explore, {"screen": "map"}, name="explore-map"),
    path("explore/journey/", explore, {"screen": "journey"}, name="explore-journey"),
    path("login/", workspace, {"login": True}),
    path("masuk/", workspace, {"login": True}, name="login"),
    path("ringkasan/", workspace, name="dashboard"),
    re_path(r"^material/(?:[\da-f-]{36}/|baru/)?$", workspace),
    re_path(r"^lot/(?:(?:[\da-f-]{36}|baru)/(?:[a-z]+/)?)?$", workspace),
    re_path(r"^distribusi/(?:(?:[\da-f-]{36}|baru)/(?:[\da-f-]{36}/)?)?$", workspace),
]
urlpatterns += [path(f"api/v1/auth/{a}", auth_view, {"action": a}) for a in ("csrf", "login", "logout", "me")]
urlpatterns += [path(f"api/v1/{route}", resource(methods)) for route, methods in ROUTES.items()]
