from .models import (
    Correction, DiscrepancyClosure, Lot, Receipt, Recipient, Shipment, UsageClaim, UsageDecision,
)
from .quality import release_gate, safety
from .transactions import (
    BALANCE_MESSAGE, check_version, db_now, evidence, get_record, owner, ref, save_version, state,
)
from .values import grams, require, select, text, timestamp


def current_amount(receipt, cutoff=None):
    rows = Correction.objects.filter(receipt=receipt, state="APPROVED")
    if cutoff:
        rows = rows.filter(decided_at__lt=cutoff)
    effective = rows.order_by("-decided_at", "-pk").first()
    return effective.revised_g if effective else receipt.amount_original_g


def receipt_rows(shipment, cutoff=None):
    rows = shipment.receipts.all()
    return rows.filter(posted_at__lt=cutoff) if cutoff else rows


def effective_used(receipt, cutoff=None):
    decisions = UsageDecision.objects.filter(claim__receipt=receipt, decision="VERIFY")
    cancelled = Correction.objects.filter(usage_decision__isnull=False, state="APPROVED")
    if cutoff:
        decisions = decisions.filter(posted_at__lt=cutoff)
        cancelled = cancelled.filter(decided_at__lt=cutoff)
    return sum(decisions.exclude(pk__in=cancelled.values("usage_decision_id")).values_list("claim__proposed_g", flat=True))


def reserved(receipt):
    return sum(receipt.claims.filter(state="SUBMITTED", outcome__isnull=True).values_list("proposed_g", flat=True))


def locked_chain(*, shipment=None, receipt=None, claim=None):
    if claim:
        receipt = get_record(Receipt, claim.receipt_id)
    if receipt:
        shipment = get_record(Shipment, receipt.shipment_id)
    lot = get_record(Lot, shipment.lot_id, lock=True)
    shipment = get_record(Shipment, shipment.pk, lock=True)
    receipt = get_record(Receipt, receipt.pk, lock=True) if receipt else None
    claim = get_record(UsageClaim, claim.pk, lock=True) if claim else None
    return lot, shipment, receipt, claim


def post_shipment(actor, _target, data):
    lot = get_record(Lot, data.get("lot_id"), lock=True)
    check_version(lot, data)
    now = db_now()
    gate = release_gate(lot, now)
    require(gate["decision"] and gate["decision"].decision == "APPROVE" and gate["quality"] == "PASS"
            and not gate["safety"], "Lot belum memenuhi syarat pelepasan.", code="RELEASE_BLOCKED")
    amount = grams(data.get("amount_kg"), positive=True)
    require(amount <= gate["eligible_g"], BALANCE_MESSAGE, status=409, code="BALANCE_CHANGED")
    item = evidence(data.get("evidence_id"), "KIRIM", now, "LOT", lot.pk)
    require(not Shipment.objects.filter(evidence=item).exists(), "Bukti ini sudah digunakan untuk peristiwa lain.",
            status=409, code="DUPLICATE_EVIDENCE")
    shipment = Shipment.objects.create(
        code=ref("K"), actor=actor, lot=lot, recipient=get_record(Recipient, data.get("recipient_id")),
        amount_g=amount, destination_code=text(data, "destination_code", 64),
        posted_at=now, release_decision=gate["decision"], evidence=item,
    )
    save_version(lot)
    return {"id": shipment.pk, "lot_id": lot.pk, "code": shipment.code, "version": shipment.version,
            "stock_g": gate["stock_g"] - amount}


def post_receipt(actor, target, data):
    lot, shipment, _, _ = locked_chain(shipment=get_record(Shipment, target))
    check_version(shipment, data)
    state(not hasattr(shipment, "closure"), "Selisih sudah ditutup.")
    now = db_now()
    received_at = timestamp(data.get("received_at"), "received_at")
    require(shipment.posted_at <= received_at <= now, "Waktu terima harus sesudah kirim dan tidak di masa depan.", field="received_at")
    amount = grams(data.get("amount_kg"), positive=True)
    prior = sum(current_amount(r) for r in receipt_rows(shipment))
    require(prior + amount <= shipment.amount_g, BALANCE_MESSAGE, status=409, code="BALANCE_CHANGED")
    item = evidence(data.get("evidence_id"), "TERIMA", now, "SHIPMENT", shipment.pk)
    require(not Receipt.objects.filter(evidence=item).exists(), "Bukti ini sudah digunakan untuk peristiwa lain.",
            status=409, code="DUPLICATE_EVIDENCE")
    receipt = Receipt.objects.create(shipment=shipment, actor=actor, amount_original_g=amount,
                                     received_at=received_at, posted_at=now, evidence=item)
    save_version(shipment)
    return {"id": receipt.pk, "shipment_id": shipment.pk, "version": receipt.version,
            "shipment_version": shipment.version, "received_g": prior + amount,
            "outstanding_g": shipment.amount_g - prior - amount, "safety": safety(lot)}


def close_discrepancy(actor, target, data):
    _, shipment, _, _ = locked_chain(shipment=get_record(Shipment, target))
    check_version(shipment, data)
    state(not hasattr(shipment, "closure"), "Selisih sudah ditutup.")
    outstanding = shipment.amount_g - sum(current_amount(r) for r in receipt_rows(shipment))
    require(outstanding > 0, "Tidak ada selisih terbuka.")
    now = db_now()
    item = evidence(data.get("evidence_id"), "SELISIH", now, "SHIPMENT", shipment.pk)
    reason = text(data, "reason")
    closure = DiscrepancyClosure.objects.create(actor=actor, shipment=shipment, evidence=item,
                                                posted_at=now, amount_g=outstanding, reason=reason)
    save_version(shipment)
    return {"id": closure.pk, "shipment_id": shipment.pk, "closed_g": outstanding,
            "version": shipment.version, "reason": reason}


def claim_values(data, receipt):
    values = {}
    for field, maximum in (("use_note", 240), ("area_code", 32)):
        if field in data:
            values[field] = text(data, field, maximum, required=False)
    if "amount_kg" in data:
        values["proposed_g"] = grams(data["amount_kg"], positive=True) if data["amount_kg"] else None
    if "applied_at" in data:
        values["applied_at"] = timestamp(data["applied_at"], "applied_at") if data["applied_at"] else None
    if "evidence_id" in data:
        values["evidence"] = evidence(data["evidence_id"], "APLIKASI", db_now(), "RECEIPT", receipt.pk) if data["evidence_id"] else None
    return values


def new_claim(actor, target, data):
    _, _, receipt, _ = locked_chain(receipt=get_record(Receipt, target))
    check_version(receipt, data)
    claim = UsageClaim.objects.create(actor=actor, receipt=receipt, code=ref("P"), **claim_values(data, receipt))
    return {"id": claim.pk, "receipt_id": receipt.pk, "version": claim.version, "state": claim.state}


def edit_claim(actor, target, data):
    _, _, receipt, claim = locked_chain(claim=get_record(UsageClaim, target))
    owner(claim, actor)
    check_version(claim, data)
    state(claim.state == "DRAFT", "Klaim yang telah diajukan tidak dapat diubah.")
    save_version(claim, **claim_values(data, receipt))
    return {"id": claim.pk, "version": claim.version, "state": claim.state}


def submit_claim(actor, target, data):
    _, _, receipt, claim = locked_chain(claim=get_record(UsageClaim, target))
    owner(claim, actor)
    check_version(claim, data)
    state(claim.state == "DRAFT", "Klaim sudah diajukan.")
    check_version(receipt, data, "expected_receipt_version")
    now = db_now()
    require(claim.applied_at and receipt.received_at <= claim.applied_at <= now,
            "Waktu aplikasi harus sesudah terima dan tidak di masa depan.", field="applied_at")
    require(claim.use_note and claim.area_code and claim.proposed_g, "Lengkapi massa, lokasi, dan peruntukan.")
    item = evidence(claim.evidence_id, "APLIKASI", now, "RECEIPT", receipt.pk)
    require(not UsageClaim.objects.filter(state="SUBMITTED", evidence=item).exists(),
            "Bukti ini sudah digunakan untuk peristiwa lain.", status=409, code="DUPLICATE_EVIDENCE")
    require(claim.proposed_g + reserved(receipt) + effective_used(receipt) <= current_amount(receipt),
            BALANCE_MESSAGE, status=409, code="BALANCE_CHANGED")
    save_version(claim, state="SUBMITTED", submitted_at=now)
    return {"id": claim.pk, "receipt_id": receipt.pk, "version": claim.version,
            "state": claim.state, "reserved_g": reserved(receipt)}


def decide_claim(actor, target, data):
    lot, _, receipt, claim = locked_chain(claim=get_record(UsageClaim, target))
    check_version(claim, data)
    require(claim.actor_id != actor.pk, "Klaim harus diperiksa oleh verifikator lain.",
            status=403, code="SELF_VERIFICATION")
    state(claim.state == "SUBMITTED" and not hasattr(claim, "outcome"), "Klaim belum siap atau sudah diputus.")
    outcome = select(data, "decision", ("VERIFY", "REJECT"))
    reason = text(data, "reason", required=outcome == "REJECT")
    now = db_now()
    if outcome == "VERIFY":
        require(not safety(lot), "Ada pembatasan mutu aktif pada lot ini.", code="SAFETY_ACTIVE")
        evidence(claim.evidence_id, "APLIKASI", now, "RECEIPT", receipt.pk)
        require(reserved(receipt) + effective_used(receipt) <= current_amount(receipt),
                BALANCE_MESSAGE, status=409, code="BALANCE_CHANGED")
    outcome = UsageDecision.objects.create(claim=claim, actor=actor, decision=outcome, reason=reason, posted_at=now)
    save_version(claim)
    return {"id": outcome.pk, "claim_id": claim.pk, "receipt_id": receipt.pk, "decision": outcome.decision,
            "verified_g": effective_used(receipt), "reason": reason}


def new_correction(actor, _target, data):
    kind = select(data, "kind", ("REPLACE_RECEIPT", "CANCEL_USAGE"))
    require(actor.role == ("DIS" if kind == "REPLACE_RECEIPT" else "VER"),
            "Aksi ini memerlukan peran yang berwenang.", status=403, code="FORBIDDEN")
    target = data.get("target_id")
    kwargs = {}
    if kind == "REPLACE_RECEIPT":
        _, shipment, receipt, _ = locked_chain(receipt=get_record(Receipt, target))
        state(not hasattr(shipment, "closure"), "Pengiriman ditutup berselisih.")
        check_version(receipt, data, "target_version")
        kwargs.update(receipt=receipt, original_g=current_amount(receipt), revised_g=grams(data.get("revised_kg"), positive=True))
        version = receipt.version
    else:
        decision = get_record(UsageDecision, target)
        _, _, receipt, _ = locked_chain(claim=get_record(UsageClaim, decision.claim_id))
        state(decision.decision == "VERIFY" and not Correction.objects.filter(usage_decision=decision, state="APPROVED").exists(),
              "Putusan pemakaian tidak dapat dibatalkan.")
        require(data.get("target_version") == 1, "Versi putusan pemakaian tidak valid.", field="target_version")
        version = 1
        kwargs["usage_decision"] = decision
    now = db_now()
    item = evidence(data.get("evidence_id"), "KOREKSI", now, "RECEIPT", receipt.pk)
    correction = Correction.objects.create(kind=kind, proposer=actor, evidence=item, created_at=now,
        target_version=version, proposal_reason=text(data, "reason"), **kwargs)
    return {"id": correction.pk, "receipt_id": receipt.pk, "state": correction.state, "version": correction.version}


def decide_correction(actor, target, data):
    initial = get_record(Correction, target)
    if initial.receipt_id:
        _, shipment, receipt, _ = locked_chain(receipt=initial.receipt)
    else:
        _, shipment, receipt, _ = locked_chain(claim=initial.usage_decision.claim)
    correction = get_record(Correction, target, lock=True)
    check_version(correction, data)
    state(correction.state == "PENDING", "Usulan sudah diputus.")
    require(correction.proposer_id != actor.pk, "Pengusul tidak dapat memutus koreksinya.", status=403, code="FORBIDDEN")
    outcome = select(data, "decision", ("APPROVE", "REJECT"))
    reason = text(data, "reason")
    now = db_now()
    conflict = correction.receipt_id is not None and receipt.version != correction.target_version
    if outcome == "APPROVE" and not conflict:
        evidence(correction.evidence_id, "KOREKSI", now, "RECEIPT", receipt.pk)
        if correction.receipt_id:
            state(not hasattr(shipment, "closure"), "Pengiriman ditutup berselisih.")
            others = sum(current_amount(r) for r in shipment.receipts.exclude(pk=receipt.pk))
            require(others + correction.revised_g <= shipment.amount_g
                    and correction.revised_g >= reserved(receipt) + effective_used(receipt),
                    BALANCE_MESSAGE, status=409, code="BALANCE_CHANGED")
            save_version(receipt)
            save_version(shipment)
    status = "APPROVED" if outcome == "APPROVE" and not conflict else "REJECTED"
    if conflict:
        reason = "Versi penerimaan berubah sejak usulan."
    save_version(correction, state=status, decider=actor, decision_reason=reason, decided_at=now)
    return {"id": correction.pk, "receipt_id": receipt.pk, "version": correction.version,
            "state": status, "reason": reason, "effective_g": current_amount(receipt), "decision_conflict": conflict}
