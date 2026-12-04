from hashlib import sha256
from django.conf import settings
from django.http import FileResponse

from .downstream import current_amount, effective_used, reserved
from .models import (
    Assessment, Audit, Correction, DiscrepancyClosure, Evidence, Lot, Material, QUALITY_LABEL,
    QualityProfile, Receipt, Recipient, ReleaseRequest, SafetyControl, Shipment, UsageClaim,
)
from .quality import candidate, decisions, final_state, release_gate
from .transactions import db_now, get_record
from .upstream import available, balance
from .values import require, timestamp

PROCESS = ("TER", "OLH", "MUT", "LEP")
QUALITY = ("MUT", "LEP")
RELEASE = ("OLH", "MUT", "LEP")
DOWNSTREAM = ("DIS", "LEP", "VER")

EVIDENCE_ACTIONS = {
    "NERACA": ("OLH", "LOT", Lot, ("outputs",)),
    "MUTU": ("MUT", "LOT", Lot, ("assessment",)),
    "KIRIM": ("DIS", "LOT", Lot, ("dispatch",)),
    "TERIMA": ("DIS", "SHIPMENT", Shipment, ("receipt",)),
    "APLIKASI": ("VER", "RECEIPT", Receipt, ("usage",)),
    "SELISIH": ("LEP", "SHIPMENT", Shipment, ("closure",)),
    "KONTROL": ("LEP", "LOT", Lot, ("safety",)),
    "KOREKSI": (("DIS", "VER"), "RECEIPT", Receipt, ("correction",)),
}


def copy_fields(obj, names):
    return {field: getattr(obj, field) for field in names.split()}


def permit(role, roles):
    require(role in roles, "Akses rekaman dibatasi.", status=403, code="FORBIDDEN")


def collection(query, params, view, *, sort=("-pk",)):
    raw = params.get("page", "1")
    require(isinstance(raw, str) and raw.isascii() and raw.isdigit() and len(raw) < 9 and int(raw) > 0,
            "Nomor halaman tidak valid.", field="page")
    page = int(raw)
    start = (page - 1) * 25
    if hasattr(query, "order_by"):
        total = query.count()
        rows = query.order_by(*sort)[start:start + 25]
    else:
        total, rows = len(query), query[start:start + 25]
    return {"items": [view(row) for row in rows], "page": page, "page_size": 25, "total": total}


def material_projection(m):
    result = copy_fields(m, "id code version record_kind material_class path state parent_id source_code origin_unknown_reason hold_reason "
                            "inspection_note inspection weighed_at gross_g tare_g assessed_g accepted_g rejected_g posted_at")
    result["actor"] = m.actor.alias
    result["parent_code"] = m.parent.code if m.parent_id else None
    result["net_g"] = None if m.gross_g is None or m.tare_g is None else m.gross_g - m.tare_g
    result["held_g"] = result["net_g"] - m.accepted_g - m.rejected_g if m.state == "POSTED" else None
    result["available_g"] = available(m)
    return result


def lot_projection(lot, role):
    gate = release_gate(lot, db_now())
    result = copy_fields(lot, "id code status ended_at")
    result.update(quality=QUALITY_LABEL if gate["quality"] == "PASS" else gate["quality"],
                  release=gate["decision"].decision if gate["decision"] else None, safety=gate["safety"])
    if role == "DIS":
        result.update(version=lot.version, eligible_g=gate["eligible_g"], stock_g=gate["stock_g"])
    if role in PROCESS:
        result.update(copy_fields(lot, "version method started_at posted_at compost_g residue_g additive_g other_output_g measured_loss_g "
                                       "measured_loss_detail additive_detail other_output_detail unmeasured_loss_note balance_reason"))
        result["actor"] = lot.actor.alias
        result["input_g"], result["gap_g"] = balance(lot)
    return result


def lot_balance_projection(lot):
    result = copy_fields(lot, "id code version status compost_g residue_g additive_g other_output_g measured_loss_g balance_reason "
                             "unmeasured_loss_note additive_detail other_output_detail measured_loss_detail")
    result["input_g"], result["gap_g"] = balance(lot)
    return result


def profile_projection(profile):
    result = copy_fields(profile, "id version_code numeric_label numeric_method numeric_unit numeric_min numeric_max category_label "
                                 "category_method category_allowed category_pass validity_seconds")
    result["label_demo"] = QUALITY_LABEL
    return result


def assessment_projection(a):
    current_state = final_state(a, db_now()) if a.submitted_at else ("DRAFT" if a.evidence_id else "INCOMPLETE")
    result = copy_fields(a, "id lot_id profile_id version version_no lab_code numeric_method numeric_unit category_method numeric_value category_value "
                           "sampled_at tested_at submitted_at decided_at state decision_reason evidence_id")
    result.update(actor=a.actor.alias, reviewer=a.reviewer.alias if a.reviewer_id else None, current_state=current_state,
                  label_demo=QUALITY_LABEL if a.state == "PASS" else None)
    return result


def release_projection(lot):
    gate = release_gate(lot, db_now())
    result = {key: gate[key] for key in ("capacity_g", "stock_g", "eligible_g", "safety", "quality")}
    if result["quality"] == "PASS":
        result["quality"] = QUALITY_LABEL
    result["requests"] = [copy_fields(r, "id state version reason posted_at") for r in lot.release_requests.order_by("-lot_ord")]
    result["history"] = [copy_fields(r, "id decision reason released_snapshot_g assessment_id posted_at") for r in decisions(lot).order_by("-lot_ord")]
    return result


def safety_projection(lot, role):
    gate = release_gate(lot, db_now())
    result = {"safety": gate["safety"], "history": [copy_fields(r, "id kind reason posted_at evidence_id")
                                                   for r in lot.controls.order_by("-lot_ord")]}
    if role == "LEP" and gate["safety"] == "RECALL":
        result["affected"] = [{"code": s.code, "recipient": s.recipient.synthetic_name} for s in lot.shipments.select_related("recipient")]
    return result


def claim_projection(c):
    result = copy_fields(c, "id code receipt_id proposed_g applied_at use_note area_code version state submitted_at evidence_id")
    result["actor"] = c.actor.alias
    result["decision"] = copy_fields(c.outcome, "id decision reason posted_at") if hasattr(c, "outcome") else None
    if result["decision"]:
        result["decision"]["actor"] = c.outcome.actor.alias
        result["decision"]["cancelled"] = Correction.objects.filter(usage_decision=c.outcome, state="APPROVED").exists()
    return result


def receipt_projection(r):
    result = copy_fields(r, "id shipment_id version received_at posted_at amount_original_g evidence_id")
    result.update(effective_g=current_amount(r), verified_g=effective_used(r), reserved_g=reserved(r))
    result["remaining_g"] = result["effective_g"] - result["verified_g"]
    return result


def shipment_projection(s):
    result = copy_fields(s, "id code lot_id recipient_id release_decision_id version destination_code amount_g posted_at evidence_id")
    result.update(lot=s.lot.code, recipient=s.recipient.synthetic_name)
    receipts = [receipt_projection(r) for r in s.receipts.order_by("received_at", "pk")]
    received = sum(r["effective_g"] for r in receipts)
    verified = sum(r["verified_g"] for r in receipts)
    closure = s.closure if hasattr(s, "closure") else None
    result.update(receipts=receipts, received_g=received, verified_g=verified,
                  reserved_g=sum(r["reserved_g"] for r in receipts), transit_g=0 if closure else s.amount_g - received,
                  closure=copy_fields(closure, "id amount_g reason posted_at evidence_id") if closure else None,
                  status="CLOSED" if closure else "FULL" if received == s.amount_g else "PARTIAL" if received else "SHIPPED",
                  usage_status="NO_RECEIPT" if not received else "NO_USAGE_EVIDENCE" if not verified else
                  "FULL" if verified == received else "PARTIAL")
    return result


def corrections_for(role):
    rows = Correction.objects.select_related("proposer", "decider", "usage_decision__claim")
    if role == "DIS":
        return rows.filter(kind="REPLACE_RECEIPT")
    if role == "VER":
        return rows.filter(kind="CANCEL_USAGE")
    permit(role, ("LEP",))
    return rows


def correction_projection(row):
    result = copy_fields(row, "id kind receipt_id usage_decision_id version state target_version original_g revised_g proposal_reason "
                             "created_at decided_at decision_reason evidence_id")
    result.update(proposer=row.proposer.alias, decider=row.decider.alias if row.decider_id else None)
    result["receipt_context_id"] = row.receipt_id or row.usage_decision.claim.receipt_id
    if row.receipt_id:
        result["effective_g"] = current_amount(row.receipt)
    else:
        cancelled = Correction.objects.filter(usage_decision_id=row.usage_decision_id, state="APPROVED").exists()
        result["effective_g"] = 0 if cancelled else row.original_g
    return result


def catalog(role, params):
    kind = params.get("kind")
    spec = EVIDENCE_ACTIONS.get(kind)
    require(spec is not None, "Pilih jenis bukti yang sah.", field="kind")
    actors, scope, model, actions = spec
    permit(role, (actors,) if isinstance(actors, str) else actors)
    require(params.get("action") in actions, "Tindakan bukan konteks jenis bukti ini.", field="action")
    rows = Evidence.objects.filter(kind=kind, check_status="CLEAN", revoked_at__isnull=True)
    if kind == "KIRIM":
        rows = rows.exclude(pk__in=Shipment.objects.values("evidence_id"))
    if kind == "TERIMA":
        rows = rows.exclude(pk__in=Receipt.objects.values("evidence_id"))
    if kind == "APLIKASI":
        rows = rows.exclude(pk__in=UsageClaim.objects.filter(state="SUBMITTED").values("evidence_id"))
    from django.db.models import Q
    context = params.get("context_id")
    if context:
        require(params.get("context_type") == scope, "Konteks bukti tidak sesuai.", field="context_type")
        record = get_record(model, context)
        rows = rows.filter(Q(scope_kind="") | Q(scope_kind=scope, scope_ref=str(record.pk)))
    else:
        rows = rows.filter(scope_kind="")
    return collection(rows, params, lambda item: copy_fields(item, "id activity_code kind label_demo size_bytes"),
                      sort=("activity_code", "pk"))


CONTEXT_EVIDENCE = {
    "LOT": (Lot, PROCESS, {"loss": "loss_evidence_id", "revision": "revision_evidence_id"}),
    "ASSESSMENT": (Assessment, QUALITY, {"main": "evidence_id"}),
    "SHIPMENT": (Shipment, DOWNSTREAM, {"main": "evidence_id"}),
    "RECEIPT": (Receipt, DOWNSTREAM, {"main": "evidence_id"}),
    "CLAIM": (UsageClaim, DOWNSTREAM, {"main": "evidence_id"}),
    "CORRECTION": (Correction, DOWNSTREAM, {"main": "evidence_id"}),
    "CLOSURE": (DiscrepancyClosure, DOWNSTREAM, {"main": "evidence_id"}),
    "CONTROL": (SafetyControl, RELEASE, {"main": "evidence_id"}),
}


def evidence_download(role, eid, params):
    context_type = params.get("context_type")
    spec = CONTEXT_EVIDENCE.get(context_type)
    require(spec is not None, "Bukti tidak tersedia.", status=404, code="NOT_FOUND")
    model, roles, slots = spec
    permit(role, roles)
    slot = slots.get(params.get("slot", "main"))
    require(slot is not None, "Bukti tidak tersedia.", status=404, code="NOT_FOUND")
    row = get_record(model, params.get("context_id"))
    if context_type == "CORRECTION":
        require(corrections_for(role).filter(pk=row.pk).exists(), "Bukti tidak tersedia.", status=404, code="NOT_FOUND")
    require(str(getattr(row, slot)) == str(eid), "Bukti tidak tersedia.", status=404, code="NOT_FOUND")
    item = get_record(Evidence, eid)
    root = settings.EVIDENCE_ROOT
    path = (root / item.object_key).resolve()
    require(path.is_relative_to(root) and path.is_file(), "Bukti tidak tersedia.", status=404, code="NOT_FOUND")
    require(path.stat().st_size == item.size_bytes and item.size_bytes <= 262144,
            "Bukti tidak tersedia.", status=404, code="NOT_FOUND")
    blob = path.read_bytes()
    require(sha256(blob).hexdigest() == item.sha256, "Bukti tidak tersedia.", status=404, code="NOT_FOUND")
    from io import BytesIO
    response = FileResponse(BytesIO(blob), as_attachment=True, filename=f"{item.activity_code}.txt", content_type="text/plain")
    response["X-Content-Type-Options"] = "nosniff"
    return response
