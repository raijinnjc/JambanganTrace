from datetime import timedelta
from decimal import Decimal, InvalidOperation

from .models import Assessment, Lot, QualityProfile, ReleaseDecision, ReleaseRequest, SafetyControl, Shipment
from .transactions import check_version, db_now, evidence, evidence_active, get_record, ordinal, owner, save_version, state
from .upstream import balance, sum_field
from .values import require, select, text, timestamp


def candidate(lot, cutoff=None):
    rows = lot.assessments.filter(submitted_at__isnull=False)
    if cutoff is not None:
        rows = rows.filter(submitted_at__lt=cutoff)
    return rows.select_related("profile", "evidence").order_by("-submit_ord").first()


def final_state(assessment, when, *, historical=False):
    if not assessment:
        return "NOT_TESTED"
    if not assessment.decided_at or (historical and assessment.decided_at >= when):
        return "IN_REVIEW"
    expiry = assessment.tested_at + timedelta(seconds=assessment.profile.validity_seconds)
    if not evidence_active(assessment.evidence, when, snapshot=historical):
        return "REVOKED"
    if expiry < when or (expiry == when and not historical):
        return "EXPIRED"
    return assessment.state


def safety(lot, cutoff=None):
    events = lot.controls.exclude(kind="REOPEN")
    if cutoff is not None:
        events = events.filter(posted_at__lt=cutoff)
    last = events.order_by("-lot_ord").first()
    return last.kind if last and last.kind in ("HOLD", "RECALL") else ""


def decisions(lot):
    return ReleaseDecision.objects.filter(request__lot=lot)


def release_gate(lot, now, cutoff=None):
    history = decisions(lot)
    if cutoff:
        history = history.filter(posted_at__lt=cutoff)
    first = history.filter(decision="APPROVE").order_by("lot_ord").first()
    latest = history.order_by("-lot_ord").first()
    assess = candidate(lot, cutoff)
    control = safety(lot, cutoff)
    reset = lot.controls.filter(kind__in=("LIFT_HOLD", "REOPEN"))
    if cutoff:
        reset = reset.filter(posted_at__lt=cutoff)
    reset = reset.order_by("-lot_ord").first()
    capacity = first.released_snapshot_g if first else 0
    shipments = lot.shipments.all()
    if cutoff:
        shipments = shipments.filter(posted_at__lt=cutoff)
    stock = capacity - sum_field(shipments, "amount_g")
    qstate = final_state(assess, now, historical=cutoff is not None)
    eligible = (latest and latest.decision == "APPROVE" and assess and latest.assessment_id == assess.pk
                and qstate == "PASS" and not control and (not reset or latest.lot_ord > reset.lot_ord))
    return {"capacity_g": capacity, "stock_g": stock, "eligible_g": stock if eligible else 0,
            "decision": latest, "first": first, "quality": qstate, "safety": control}


def assessment_values(data):
    fields = {"lab_code": 48, "category_value": 32, "numeric_method": 32,
              "numeric_unit": 20, "category_method": 32}
    values = {name: text(data, name, size, required=False) for name, size in fields.items() if name in data}
    for name in ("sampled_at", "tested_at"):
        if name in data:
            values[name] = timestamp(data[name], name) if data[name] else None
    if "numeric_value" in data:
        raw = data["numeric_value"]
        if raw in (None, ""):
            values["numeric_value"] = None
        else:
            try:
                value = Decimal(str(raw))
                require(value.is_finite() and abs(value) < 10**12 and value.as_tuple().exponent >= -6,
                        "Nilai numerik di luar presisi.", field="numeric_value")
            except InvalidOperation:
                require(False, "Nilai parameter bukan angka.", field="numeric_value")
            values["numeric_value"] = value
    return values


def new_assessment(actor, target, data):
    lot = get_record(Lot, target, lock=True)
    check_version(lot, data)
    state(lot.status == "FINISHED", "Asesmen membutuhkan lot selesai.")
    profile = get_record(QualityProfile, data.get("profile_id"))
    previous = lot.assessments.order_by("-version_no").first()
    assessment = Assessment.objects.create(actor=actor, lot=lot, profile=profile,
                                          version_no=(previous.version_no + 1 if previous else 1))
    save_version(lot)
    return {"id": assessment.pk, "lot_id": lot.pk, "version": assessment.version, "state": assessment.state}


def locked_assessment(target, data):
    identity = get_record(Assessment, target)
    lot = get_record(Lot, identity.lot_id, lock=True)
    assessment = get_record(Assessment, target, lock=True)
    check_version(assessment, data)
    return lot, assessment


def edit_assessment(actor, target, data):
    lot, assessment = locked_assessment(target, data)
    owner(assessment, actor)
    state(assessment.state == "DRAFT", "Hanya draf asesmen dapat diubah.")
    values = assessment_values(data)
    if "evidence_id" in data:
        values["evidence"] = evidence(data["evidence_id"], "MUTU", db_now(), "LOT", lot.pk) if data["evidence_id"] else None
    save_version(assessment, **values)
    return {"id": assessment.pk, "version": assessment.version, "state": assessment.state}


def validate_assessment(lot, assessment, now):
    require(assessment.sampled_at and assessment.tested_at and lot.ended_at <= assessment.sampled_at <= assessment.tested_at <= now,
            "Urutan waktu selesai, sampel dan uji tidak sah.", field="tested_at")
    profile = assessment.profile
    require(assessment.lab_code and assessment.numeric_value is not None, "Lengkapi lab dan hasil uji.", field="numeric_value")
    require(assessment.numeric_method == profile.numeric_method and assessment.numeric_unit == profile.numeric_unit
            and assessment.category_method == profile.category_method, "Metode atau satuan tidak sesuai profil demo.")
    require(assessment.category_value in profile.category_allowed, "Kategori uji tidak valid.", field="category_value")
    item = evidence(assessment.evidence_id, "MUTU", now, "LOT", lot.pk)
    return item, profile.numeric_min <= assessment.numeric_value <= profile.numeric_max and assessment.category_value == profile.category_pass


def submit_assessment(actor, target, data):
    lot, assessment = locked_assessment(target, data)
    owner(assessment, actor)
    state(assessment.state == "DRAFT", "Asesmen sudah diajukan.")
    now = db_now()
    validate_assessment(lot, assessment, now)
    save_version(assessment, state="IN_REVIEW", submitted_at=now, submit_ord=ordinal(lot))
    save_version(lot)
    return {"id": assessment.pk, "version": assessment.version, "state": assessment.state}


def decide_assessment(actor, target, data):
    lot, assessment = locked_assessment(target, data)
    state(assessment.state == "IN_REVIEW", "Asesmen belum siap diberi putusan.")
    now = db_now()
    item, meets = validate_assessment(lot, assessment, now)
    outcome = select(data, "decision", ("PASS", "FAIL"))
    reason = text(data, "reason")
    require((outcome == "PASS") == meets, "Putusan harus sesuai kedua kriteria profil demo.", field="decision")
    save_version(assessment, state=outcome, reviewer=actor, decided_at=now, decision_ord=ordinal(lot), decision_reason=reason)
    if outcome == "FAIL" and decisions(lot).filter(decision="APPROVE").exists() and safety(lot) != "RECALL":
        SafetyControl.objects.create(lot=lot, actor=actor, kind="HOLD", evidence=item,
                                     triggered_assessment=assessment, reason=reason, posted_at=now, lot_ord=ordinal(lot))
    save_version(lot)
    return {"id": assessment.pk, "version": assessment.version, "state": outcome, "reason": reason}


def request_release(actor, target, data):
    lot = get_record(Lot, target, lock=True)
    check_version(lot, data)
    state(lot.status == "FINISHED" and lot.compost_g > 0, "Lot harus selesai dengan kompos positif.")
    state(safety(lot) != "RECALL", "Potensi recall bersifat terminal.")
    now = db_now()
    last = decisions(lot).order_by("-lot_ord").first()
    if last and last.decision == "REJECT":
        assess = candidate(lot)
        reopened = lot.controls.filter(kind="REOPEN", lot_ord__gt=last.lot_ord).exists()
        require(reopened or (final_state(assess, now) == "PASS" and assess.decision_ord > last.lot_ord),
                "Diperlukan asesmen sesuai baru atau pembukaan ulang tercatat.", code="RELEASE_BLOCKED")
    request = ReleaseRequest.objects.create(actor=actor, lot=lot, reason=text(data, "reason"),
                                            posted_at=now, lot_ord=ordinal(lot))
    save_version(lot)
    return {"id": request.pk, "lot_id": lot.pk, "version": request.version, "state": request.state}


def decide_release(actor, target, data):
    identity = get_record(ReleaseRequest, target)
    lot = get_record(Lot, identity.lot_id, lock=True)
    request = get_record(ReleaseRequest, target, lock=True)
    check_version(request, data)
    state(request.state == "OPEN", "Permohonan telah diputus.")
    now = db_now()
    outcome = select(data, "decision", ("APPROVE", "REJECT"))
    reason = text(data, "reason")
    assess = None
    if outcome == "APPROVE":
        assess = candidate(lot)
        last_lift = lot.controls.filter(kind="LIFT_HOLD").order_by("-lot_ord").first()
        require(lot.status == "FINISHED" and lot.compost_g > 0 and balance(lot)[1] == 0
                and final_state(assess, now) == "PASS" and not safety(lot)
                and (not last_lift or request.lot_ord > last_lift.lot_ord),
                "Lot belum memenuhi syarat pelepasan.", code="RELEASE_BLOCKED")
    decision = ReleaseDecision.objects.create(
        request=request, actor=actor, assessment=assess, decision=outcome, posted_at=now,
        lot_ord=ordinal(lot), reason=reason, released_snapshot_g=lot.compost_g if assess else None,
    )
    save_version(request, state="CLOSED")
    save_version(lot)
    return {"id": decision.pk, "lot_id": lot.pk, "decision": outcome, "reason": reason}


def control_lot(actor, target, data):
    lot = get_record(Lot, target, lock=True)
    check_version(lot, data)
    current = safety(lot)
    state(current != "RECALL", "Potensi recall bersifat terminal.")
    now = db_now()
    kind = select(data, "kind", ("HOLD", "LIFT_HOLD", "RECALL", "REOPEN"))
    if kind == "LIFT_HOLD":
        state(current == "HOLD" and final_state(candidate(lot), now) == "PASS",
              "Pengangkatan tahan memerlukan asesmen sesuai dan valid.")
        # A new request must be filed after lifting. An earlier open request can still be rejected explicitly.
    if kind == "REOPEN":
        last = decisions(lot).order_by("-lot_ord").first()
        state(last and last.decision == "REJECT", "Pembukaan ulang hanya berlaku setelah penolakan rilis.")
    item = evidence(data.get("evidence_id"), "KONTROL", now, "LOT", lot.pk)
    reason = text(data, "reason")
    control = SafetyControl.objects.create(lot=lot, actor=actor, evidence=item, kind=kind, reason=reason,
                                           posted_at=now, lot_ord=ordinal(lot))
    save_version(lot)
    return {"id": control.pk, "lot_id": lot.pk, "version": lot.version, "kind": kind, "reason": reason}
