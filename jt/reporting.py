from datetime import date, datetime, time
from decimal import Decimal
from zoneinfo import ZoneInfo

from django.db import transaction

from .downstream import current_amount, effective_used, receipt_rows
from .models import (
    Audit, CohortCost, Correction, Lot, Material, QUALITY_LABEL, Receipt,
)
from .quality import candidate, decisions, final_state, release_gate, safety
from .transactions import REPORT_FENCE, advisory, db_now, get_record
from .upstream import OUTPUTS
from .values import kg, percent, require, timestamp

JAKARTA = ZoneInfo("Asia/Jakarta")
KPI = (
    ("A", "Kelengkapan ketertelusuran bahan", "Lot selesai berkompos positif", "Lot berjejak lengkap ÷ lot selesai berkompos"),
    ("B", "Verifikasi ujung ke ujung", "Lot selesai berkompos positif", "Lot dengan massa utuh diverifikasi ÷ lot selesai berkompos"),
    ("C", "Verifikasi mutu efektif", "Lot selesai berkompos positif", "Lot dengan hasil final efektif ÷ lot selesai berkompos"),
    ("D", "Kesesuaian profil demo", "Lot dengan putusan mutu final", "Final sesuai ÷ final historis"),
    ("E", "Tingkat distribusi", "Rilis pertama dalam periode", "Kirim sah ÷ massa beku rilis pertama"),
    ("F", "Tingkat pemakaian aktual", "Waktu penerimaan dalam periode", "Pakai efektif terverifikasi ÷ terima efektif"),
    ("G", "Tingkat residu proses", "Lot selesai dengan data massa berpasangan", "Residu padat ÷ input terukur"),
    ("H", "Biaya operasi per kg sesuai dan dipakai", "Lot selesai dan biaya lengkap", "Biaya relevan ÷ kg sesuai dan dipakai"),
)


def period_date(value, field):
    try:
        return datetime.combine(date.fromisoformat(value), time.min, JAKARTA)
    except (TypeError, ValueError):
        require(False, "Gunakan tanggal valid (YYYY-MM-DD).", field=field)


def quantity_chain(lot, cutoff):
    shipments = list(lot.shipments.filter(posted_at__lt=cutoff))
    receipts = [row for shipment in shipments for row in receipt_rows(shipment, cutoff)]
    return sum(x.amount_g for x in shipments), sum(current_amount(r, cutoff) for r in receipts), sum(
        effective_used(r, cutoff) for r in receipts
    )


def report(params):
    with transaction.atomic():
        # Every reporting mutation acquires the same fence in shared mode.
        advisory(REPORT_FENCE)
        now = db_now()
        start = period_date(params.get("dari", "2026-01-01"), "dari")
        end = period_date(params.get("sampai", "2026-02-01"), "sampai")
        cutoff = timestamp(params["cutoff"], "cutoff") if params.get("cutoff") else min(now, end)
        require(start < end and cutoff <= now, "Periode atau cutoff tidak sah.")
        lots = Lot.objects.all()
        lot_id = params.get("lot")
        if lot_id:
            lots = lots.filter(pk=get_record(Lot, lot_id).pk)
        finished = list(lots.filter(ended_at__gte=start, ended_at__lt=end, posted_at__lt=cutoff).order_by("code"))
        positive = [lot for lot in finished if lot.compost_g > 0]
        amount_by_lot = {lot.pk: quantity_chain(lot, cutoff) for lot in finished}
        traceable = set()
        verified = set()
        final_pass_count, final_count, current_final = 0, 0, 0
        for lot in positive:
            allocations = list(lot.allocations.filter(posted_at__lt=cutoff).select_related("material__parent"))
            if allocations and all(a.material.parent_id and a.material.parent.source_code for a in allocations) and all(
                getattr(lot, name + "_g") is not None for name in OUTPUTS
            ):
                traceable.add(lot.pk)
            effective = final_state(candidate(lot, cutoff), cutoff, historical=True)
            current_final += effective in ("PASS", "FAIL")
            last = lot.assessments.filter(decided_at__lt=cutoff, state__in=("PASS", "FAIL")).order_by("-decision_ord").first()
            if last:
                final_count += 1
                final_pass_count += last.state == "PASS"
            gate = release_gate(lot, cutoff, cutoff)
            if (lot.pk in traceable and not gate["safety"] and gate["capacity_g"] == lot.compost_g
                    and all(v == lot.compost_g for v in amount_by_lot[lot.pk])):
                verified.add(lot.pk)

        dispatch_base, dispatched = 0, 0
        released_lots = lots_with_release(lots, cutoff)
        for lot in released_lots:
            first = decisions(lot).filter(decision="APPROVE", posted_at__lt=cutoff).order_by("lot_ord").first()
            if first and start <= first.posted_at < end:
                dispatch_base += first.released_snapshot_g
                dispatched += sum(lot.shipments.filter(posted_at__lt=cutoff).values_list("amount_g", flat=True))

        receipts = Receipt.objects.filter(shipment__lot__in=lots, received_at__gte=start, received_at__lt=end, posted_at__lt=cutoff)
        received = sum(current_amount(row, cutoff) for row in receipts)
        used = sum(effective_used(row, cutoff) for row in receipts)
        pairs = [lot for lot in finished if lot.residue_g is not None and lot.additive_g is not None]
        residue = sum(lot.residue_g for lot in pairs)
        process_input = sum(lot.additive_g + sum(lot.allocations.filter(posted_at__lt=cutoff).values_list("amount_g", flat=True)) for lot in pairs)

        costs = list(CohortCost.objects.filter(lot__in=finished, posted_at__lt=cutoff))
        cost_used = sum(row[2] for row in amount_by_lot.values())
        categories = {"RECEIPT", "PROCESS", "QUALITY", "DISTRIBUTION"}
        by_lot = {lot.pk: {c.category for c in costs if c.lot_id == lot.pk and c.coverage_valid} for lot in finished}
        cost_total = sum(c.amount_idr for c in costs) if costs and all(by_lot[lot.pk] == categories for lot in finished) and all(
            c.coverage_valid for c in costs
        ) else None

        values = [
            (len(traceable), len(positive)), (len(verified), len(positive)), (current_final, len(positive)),
            (final_pass_count, final_count), (dispatched, dispatch_base), (used, received), (residue, process_input),
            (cost_total, cost_used),
        ]
        metrics = []
        for (key, title, basis, formula), (n, d) in zip(KPI, values):
            mass = key in ("E", "F", "G")
            if key == "H":
                value = ("Data belum tersedia" if not costs else "Data biaya belum lengkap") if n is None else (
                    f"{n / (Decimal(d) / 1000):.2f}" if d else "N/A"
                )
                coverage = f"{sum(vals == categories for vals in by_lot.values())}/{len(finished)} lot dengan kategori biaya lengkap"
            else:
                value = percent(n, d)
                coverage = f"{len(pairs)}/{len(finished)} lot dengan massa berpasangan" if key == "G" else "Kohor sesuai basis"
            metrics.append({"key": key, "title": title, "basis": basis, "formula": formula, "value": value,
                            "numerator": kg(n) if mass else n, "denominator": kg(d) if mass or key == "H" else d,
                            "basis_unit": "kg" if mass else "Rp / kg" if key == "H" else "lot",
                            "unit": "Rp/kg" if key == "H" else "%", "coverage": coverage})

        materials = Material.objects.filter(posted_at__lt=cutoff, weighed_at__gte=start, weighed_at__lt=end)
        mass_in = {}
        for kind in ("EXTERNAL", "INTERNAL"):
            mass_in[kind] = sum(row.gross_g - row.tare_g for row in materials.filter(record_kind=kind))
        finished_ids = {lot.pk for lot in finished}
        working = lots.filter(started_at__gte=start, started_at__lt=end, start_posted_at__lt=cutoff)
        recap = []
        for lot in sorted({x.pk: x for x in [*finished, *working]}.values(), key=lambda x: x.code):
            if lot.pk not in finished_ids and lot.posted_at and lot.posted_at < cutoff:
                continue
            complete = lot.pk in finished_ids
            status = "FINISHED" if complete else open_lot_state(lot, cutoff)
            sent, arrived, applied = quantity_chain(lot, cutoff)
            gate = release_gate(lot, cutoff, cutoff)
            recap.append({"id": lot.pk, "code": lot.code, "finished_at": lot.ended_at if complete else None,
                          "attention": lot_attention(lot, status, cutoff),
                          "status": status, "compost_g": lot.compost_g if complete else None,
                          "quality": QUALITY_LABEL if gate["quality"] == "PASS" else gate["quality"],
                          "release": gate["decision"].decision if gate["decision"] else None, "safety": gate["safety"],
                          "released_g": gate["capacity_g"], "dispatched_g": sent, "received_g": arrived, "used_g": applied})
        return {
            "period": {"from": start, "to": end, "cutoff": cutoff, "partial": start <= cutoff < end,
                       "lot": lot_id, "calculated_at": now},
            "cards": {"external_g": mass_in["EXTERNAL"], "internal_g": mass_in["INTERNAL"],
                      "compost_g": sum(x.compost_g for x in finished), "released_g": dispatch_base,
                      "dispatched_g": dispatched, "received_g": received, "used_g": used, "residue_g": residue},
            "kpis": metrics, "recap": recap,
        }


def lot_attention(lot, status, cutoff):
    marks = []
    if status == "RECONCILIATION_PENDING":
        marks.append("MASS")
    # Draf is provisional. Its presence, not its current contents, is contemporaneous.
    assessments = lot.assessments.filter(created_at__lt=cutoff)
    if assessments.filter(submitted_at__isnull=True).exists() or assessments.filter(submitted_at__gte=cutoff).exists():
        marks.append("QUALITY_DRAFT")
    if lot.release_requests.filter(posted_at__lt=cutoff).exclude(outcome__posted_at__lt=cutoff).exists():
        marks.append("RELEASE")
    outstanding = False
    pending_use = False
    for shipment in lot.shipments.filter(posted_at__lt=cutoff):
        receipts = list(receipt_rows(shipment, cutoff))
        closed = hasattr(shipment, "closure") and shipment.closure.posted_at < cutoff
        if not closed and sum(current_amount(row, cutoff) for row in receipts) < shipment.amount_g:
            outstanding = True
        for receipt in receipts:
            if receipt.claims.filter(submitted_at__lt=cutoff).exclude(outcome__posted_at__lt=cutoff).exists():
                pending_use = True
    if outstanding:
        marks.append("RECEIPT")
    if pending_use:
        marks.append("USE")
    return marks


def open_lot_state(lot, cutoff):
    change = Audit.objects.filter(
        action="lot.close", result="SUCCESS", target_ref=str(lot.pk), occurred_at__lt=cutoff,
    ).order_by("-occurred_at", "-pk").first()
    if change and change.change_summary.get("status") == "RECONCILIATION_PENDING":
        return "RECONCILIATION_PENDING"
    return "RUNNING"


def lots_with_release(lots, cutoff):
    return lots.filter(release_requests__outcome__decision="APPROVE",
                       release_requests__outcome__posted_at__lt=cutoff).distinct()


def timeline(lot, role, cutoff=None):
    with transaction.atomic():
        advisory(REPORT_FENCE)
        now = db_now()
        t = cutoff or now
        require(t <= now, "Cutoff tidak boleh berada di masa depan.")
        lot = Lot.objects.get(pk=lot.pk)
        details = role in ("TER", "OLH", "MUT", "LEP")
        distribution = role in ("DIS", "LEP", "VER")
        events = []

        def add(when, label, role_code, mass=None, *, stage, event_at=None, code=None, ordinal=0):
            if when and when < t:
                events.append({"posted_at": when, "event_at": event_at or when, "label": label,
                               "role": role_code, "stage": stage, "mass_g": mass, "code": code, "ordinal": ordinal})

        for row in lot.allocations.select_related("material").all():
            add(row.material.posted_at, "Material terposting", "TER", stage="material", event_at=row.material.weighed_at,
                code=row.material.code if details else None)
            add(row.posted_at, "Alokasi", "OLH", row.amount_g, stage="material", code=row.material.code if details else None)
        add(lot.start_posted_at, "Proses dimulai", "OLH", stage="process", event_at=lot.started_at)
        add(lot.posted_at, "Lot selesai", "OLH", lot.compost_g, stage="process", event_at=lot.ended_at)
        if details:
            work = Audit.objects.filter(action__in=("lot.outputs", "lot.close"), target_ref=str(lot.pk),
                                        result="SUCCESS", occurred_at__lt=t)
            for row in work:
                if row.action == "lot.outputs":
                    add(row.occurred_at, "Hasil kerja dicatat", "OLH", stage="process")
                elif row.change_summary.get("status") == "RECONCILIATION_PENDING":
                    add(row.occurred_at, "Rekonsiliasi tertunda", "OLH", row.change_summary.get("gap_g"), stage="process")
        for row in lot.assessments.all():
            add(row.submitted_at, "Asesmen diajukan", "MUT", stage="quality", ordinal=row.submit_ord or 0)
            add(row.decided_at, QUALITY_LABEL if row.state == "PASS" else "Tidak sesuai profil demo", "MUT",
                stage="quality", ordinal=row.decision_ord or 0)
        for row in lot.release_requests.all():
            add(row.posted_at, "Pelepasan diajukan", "OLH", stage="release", ordinal=row.lot_ord)
        for row in decisions(lot):
            add(row.posted_at, "Pelepasan disetujui" if row.decision == "APPROVE" else "Pelepasan ditolak",
                "LEP", row.released_snapshot_g, stage="release", ordinal=row.lot_ord)
        for row in lot.controls.select_related("actor").all():
            add(row.posted_at, {"HOLD": "Tahan mutu", "LIFT_HOLD": "Tahan diangkat", "RECALL": "Potensi recall",
                                "REOPEN": "Pengajuan dibuka ulang"}[row.kind], row.actor.role, stage="safety", ordinal=row.lot_ord)
        for shipment in lot.shipments.filter(posted_at__lt=t):
            add(shipment.posted_at, "Pengiriman", "DIS", shipment.amount_g, stage="distribution", code=shipment.code if distribution else None)
            if hasattr(shipment, "closure"):
                closure = shipment.closure
                add(closure.posted_at, "Selisih ditutup", "LEP", closure.amount_g, stage="distribution")
            for receipt in receipt_rows(shipment, t):
                add(receipt.posted_at, "Penerimaan", "DIS", receipt.amount_original_g, stage="distribution", event_at=receipt.received_at)
                for claim in receipt.claims.all():
                    add(claim.submitted_at, "Pemakaian diajukan", "VER", claim.proposed_g, stage="utilization", event_at=claim.applied_at,
                        code=claim.code if distribution else None)
                    if hasattr(claim, "outcome"):
                        row = claim.outcome
                        add(row.posted_at, "Pemakaian diverifikasi" if row.decision == "VERIFY" else "Klaim ditolak",
                            "VER", claim.proposed_g if row.decision == "VERIFY" else None, stage="utilization")
                for correction in Correction.objects.filter(receipt=receipt) | Correction.objects.filter(usage_decision__claim__receipt=receipt):
                    add(correction.created_at, "Koreksi diajukan", correction.proposer.role, correction.revised_g,
                        stage="correction", code=correction.proposal_reason if distribution else None)
                    add(correction.decided_at, "Koreksi " + ("disetujui" if correction.state == "APPROVED" else "ditolak"),
                        "LEP", correction.revised_g, stage="correction", code=correction.decision_reason if distribution else None)
        return sorted(events, key=lambda x: (x["posted_at"], x["ordinal"], x["label"], x["code"] or ""))
