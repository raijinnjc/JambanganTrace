import json
from uuid import uuid4

from django.http import HttpResponse, JsonResponse
from django.middleware.csrf import get_token
from django.views.decorators.csrf import csrf_protect
from django.views.decorators.http import require_http_methods
from rest_framework.decorators import api_view
from rest_framework.exceptions import AuthenticationFailed, NotAuthenticated, ParseError, PermissionDenied
from rest_framework.response import Response
from rest_framework.views import exception_handler

from . import downstream as down, quality as quality, read, reporting, spatial, upstream as up
from .auth import sign_in, sign_out
from .models import Assessment, Audit, Lot, Material, QualityProfile, Receipt, Recipient, Shipment, UsageClaim
from .transactions import commit, db_now, get_record
from .values import Problem, require, timestamp

COMMANDS = {
    "material.new": (up.new_material, ("TER",), True),
    "material.edit": (up.edit_material, ("TER",), False),
    "material.post": (up.post_material, ("TER",), False),
    "lot.new": (up.new_lot, ("OLH",), True),
    "lot.edit": (up.edit_lot, ("OLH",), False),
    "lot.cancel": (up.cancel_lot, ("OLH",), False),
    "lot.start": (up.start_lot, ("OLH",), False),
    "lot.outputs": (up.outputs, ("OLH",), False),
    "lot.close": (up.close_lot, ("OLH",), False),
    "assessment.new": (quality.new_assessment, ("MUT",), True),
    "assessment.edit": (quality.edit_assessment, ("MUT",), False),
    "assessment.submit": (quality.submit_assessment, ("MUT",), False),
    "assessment.decide": (quality.decide_assessment, ("MUT",), False),
    "release.request": (quality.request_release, ("OLH",), True),
    "release.decide": (quality.decide_release, ("LEP",), False),
    "lot.control": (quality.control_lot, ("LEP",), True),
    "shipment.post": (down.post_shipment, ("DIS",), True),
    "receipt.post": (down.post_receipt, ("DIS",), True),
    "shipment.close": (down.close_discrepancy, ("LEP",), True),
    "claim.new": (down.new_claim, ("VER",), True),
    "claim.edit": (down.edit_claim, ("VER",), False),
    "claim.submit": (down.submit_claim, ("VER",), False),
    "claim.decide": (down.decide_claim, ("VER",), False),
    "correction.new": (down.new_correction, ("DIS", "VER"), True),
    "correction.decide": (down.decide_correction, ("LEP",), False),
}


def error_payload(exc, request_id):
    return {"error": {"code": exc.code, "message": str(exc), "fields": exc.fields}, "meta": {"request_id": request_id}}


def api_error(exc, context):
    if isinstance(exc, Problem):
        return Response(error_payload(exc, str(uuid4())), status=exc.status)
    if isinstance(exc, (NotAuthenticated, AuthenticationFailed, PermissionDenied, ParseError)):
        status = 403 if isinstance(exc, PermissionDenied) else 400 if isinstance(exc, ParseError) else 401
        code, message = {403: ("FORBIDDEN", "Akses atau token formulir tidak sah."),
                         400: ("BAD_JSON", "Format permintaan tidak sah."),
                         401: ("SESSION_EXPIRED", "Sesi berakhir. Silakan masuk kembali.")}[status]
        return Response(error_payload(Problem(message, code=code), str(uuid4())), status=status)
    return exception_handler(exc, context)


def principal(actor):
    return {"id": actor.pk, "alias": actor.alias, "role": actor.role,
            "capabilities": sorted(k for k, (_, roles, _) in COMMANDS.items() if actor.role in roles)}


@csrf_protect
@require_http_methods(["GET", "POST"])
def auth_view(request, action):
    reqid = str(uuid4())
    try:
        if action == "csrf" and request.method == "GET":
            result = {"csrf": get_token(request)}
        elif action == "login" and request.method == "POST":
            try:
                data = json.loads(request.body)
            except (ValueError, UnicodeError):
                raise Problem("Format permintaan tidak sah.", code="BAD_JSON", status=400) from None
            require(isinstance(data, dict), "Format permintaan tidak sah.", status=400, code="BAD_JSON")
            result = principal(sign_in(request, data))
        else:
            require(request.user.is_authenticated, "Sesi berakhir. Silakan masuk kembali.", status=401, code="SESSION_EXPIRED")
            if action == "me" and request.method == "GET":
                result = principal(request.user)
            elif action == "logout" and request.method == "POST":
                sign_out(request)
                return HttpResponse(status=204)
            else:
                return HttpResponse(status=405)
    except Problem as exc:
        return JsonResponse(error_payload(exc, reqid), status=exc.status)
    return JsonResponse({"data": result, "meta": {"request_id": reqid}})


def fetch(action, target, role, q):
    if action in ("dashboard", "kpis", "recap"):
        result = reporting.report(q)
        if action == "kpis":
            return {"period": result["period"], "kpis": result["kpis"]}
        rows = read.collection(result["recap"], q, lambda x: x)
        if action == "recap":
            return {"period": result["period"], **rows}
        return {**result, "recap": rows}
    if action in ("materials", "material"):
        read.permit(role, ("TER", "OLH"))
        if target:
            material = get_record(Material, target)
            value = read.material_projection(material)
            value["fractions"] = list(material.fractions.filter(state="POSTED").values("id", "code"))
            value["allocations"] = list(material.allocations.values("lot_id", "lot__code", "amount_g"))
            return value
        rows = Material.objects.select_related("actor", "parent")
        for field, query in (("record_kind", "type"), ("material_class", "class")):
            if q.get(query):
                rows = rows.filter(**{field: q[query]})
        if q.get("q"):
            from django.db.models import Q
            lookup = q["q"][:96]
            rows = rows.filter(Q(code__icontains=lookup) | Q(source_code__icontains=lookup))
        if q.get("eligible") == "1":
            rows = [row for row in rows.filter(state="POSTED", record_kind="INTERNAL",
                    material_class="SORTED_FOOD", path="COMPOST").order_by("-created_at", "-pk") if up.available(row) > 0]
        return read.collection(rows, q, read.material_projection, sort=("-created_at", "-pk"))
    if action == "lots":
        rows = Lot.objects.all()
        if q.get("q"):
            rows = rows.filter(code__icontains=q["q"][:96])
        if q.get("phase"):
            rows = rows.filter(status=q["phase"])
        return read.collection(rows, q, lambda lot: read.lot_projection(lot, role), sort=("-created_at", "-pk"))
    if action == "lot":
        return read.lot_projection(get_record(Lot, target), role)
    if action == "spatial":
        cutoff = timestamp(q["cutoff"], "cutoff") if q.get("cutoff") else None
        return spatial.projection(get_record(Lot, target), role, cutoff)
    if action == "timeline":
        cutoff = timestamp(q["cutoff"], "cutoff") if q.get("cutoff") else None
        return reporting.timeline(get_record(Lot, target), role, cutoff)
    if action in ("allocations", "outputs", "assessments", "release", "safety"):
        read.permit(role, read.PROCESS if action in ("allocations", "outputs") else read.QUALITY if action == "assessments" else read.RELEASE)
        lot = get_record(Lot, target)
        if action == "allocations":
            return [{"id": row.pk, "material_id": row.material_id, "code": row.material.code,
                     "amount_g": row.amount_g, "origin": row.material.parent.code if row.material.parent_id else None}
                    for row in lot.allocations.select_related("material__parent").order_by("pk")]
        if action == "outputs":
            return read.lot_balance_projection(lot)
        if action == "assessments":
            return read.collection(lot.assessments.all(), q, read.assessment_projection, sort=("-version_no", "-pk"))
        if action == "release":
            return read.release_projection(lot)
        return read.safety_projection(lot, role)
    if action in ("profiles", "assessment"):
        read.permit(role, read.QUALITY)
        if action == "profiles":
            return read.collection(QualityProfile.objects.all(), q, read.profile_projection, sort=("version_code", "pk"))
        return read.assessment_projection(get_record(Assessment, target))
    if action in ("recipients", "shipments", "shipment", "receipt", "claims", "claim"):
        read.permit(role, read.DOWNSTREAM)
        if action == "recipients":
            return read.collection(Recipient.objects.all(), q, lambda o: read.copy_fields(o, "id code synthetic_name category area_code"),
                                   sort=("code", "pk"))
        if action == "shipments":
            rows = Shipment.objects.select_related("lot", "recipient")
            for name in ("lot", "recipient"):
                if q.get(name):
                    from .values import identifier
                    rows = rows.filter(**{name + "_id": identifier(q[name], name)})
            return read.collection(rows, q, read.shipment_projection, sort=("-posted_at", "-pk"))
        if action == "shipment":
            return read.shipment_projection(get_record(Shipment, target))
        if action == "receipt":
            return read.receipt_projection(get_record(Receipt, target))
        if action == "claims":
            return read.collection(get_record(Receipt, target).claims.all(), q, read.claim_projection, sort=("-created_at", "-pk"))
        return read.claim_projection(get_record(UsageClaim, target))
    if action in ("correction", "corrections"):
        rows = read.corrections_for(role)
        if target:
            from .values import identifier
            row = rows.filter(pk=identifier(target)).first()
            require(row is not None, "Rekaman tidak tersedia.", status=404, code="NOT_FOUND")
            return read.correction_projection(row)
        if q.get("state"):
            rows = rows.filter(state=q["state"])
        if q.get("shipment"):
            from django.db.models import Q
            from .values import identifier

            shipment = identifier(q["shipment"], "shipment")
            rows = rows.filter(Q(receipt__shipment_id=shipment) | Q(usage_decision__claim__receipt__shipment_id=shipment))
        return read.collection(rows, q, read.correction_projection, sort=("-created_at", "-pk"))
    if action == "catalog":
        return read.catalog(role, q)
    if action == "audit":
        read.permit(role, ("ADM",))
        rows = Audit.objects.select_related("actor")
        if q.get("target"):
            rows = rows.filter(target_ref=q["target"][:64])
        return read.collection(rows, q, lambda row: {
            **read.copy_fields(row, "action target_type target_ref occurred_at result reason"),
            "actor": row.actor.alias if row.actor else None,
        }, sort=("-occurred_at", "-pk"))
    raise Problem("Rute tidak tersedia.", status=404, code="NOT_FOUND")


def resource(mapping):
    @api_view(list(mapping))
    def endpoint(request, pk=None):
        reqid = str(uuid4())
        action = mapping.get("GET" if request.method == "HEAD" else request.method)
        if action is None:
            return Response(status=405)
        require(request.user and request.user.is_authenticated, "Sesi berakhir. Silakan masuk kembali.",
                status=401, code="SESSION_EXPIRED")
        try:
            if request.method in ("GET", "HEAD"):
                if action == "download":
                    return read.evidence_download(request.user.role, pk, request.query_params)
                result = fetch(action, pk, request.user.role, request.query_params)
                return Response({"data": result, "meta": {"request_id": reqid}})
            data = request.data
            require(isinstance(data, dict), "Badan permintaan harus berupa objek JSON.", status=400, code="BAD_JSON")
            command, roles, created = COMMANDS[action]
            result, status, replay = commit(request.user, action, pk, data, request.headers.get("Idempotency-Key"),
                                            lambda: command(request.user, pk, data), expected_role=roles, created=created)
            if status == 409:
                payload = error_payload(Problem(result["reason"], code="VERSION_CHANGED"), reqid)
                payload["data"] = result
                return Response(payload, status=status)
            return Response({"data": result, "meta": {"request_id": reqid, "replayed": replay}}, status=status)
        except Problem as exc:
            if exc.status in (403, 404, 409, 422):
                Audit.objects.create(actor=request.user, action=action, target_ref=str(pk or ""), result="DENIED",
                                     reason=exc.code, occurred_at=db_now())
            return Response(error_payload(exc, reqid), status=exc.status)
    return endpoint
