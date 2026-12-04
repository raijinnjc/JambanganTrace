from django.db.models import Sum

from .models import Allocation, Lot, Material
from .transactions import (
    BALANCE_MESSAGE, check_version, db_now, evidence, get_record, owner, ref, save_version, state,
)
from .values import grams, identifier, require, select, text, timestamp

AMOUNTS = ("gross", "tare", "assessed", "accepted", "rejected")
OUTPUTS = ("compost", "residue", "additive", "other_output", "measured_loss")


def sum_field(rows, name):
    return rows.aggregate(total=Sum(name))["total"] or 0


def available(material):
    if material.state != "POSTED" or material.record_kind != "INTERNAL" or (
        material.material_class, material.path
    ) != ("SORTED_FOOD", "COMPOST"):
        return 0
    return material.accepted_g - sum_field(material.allocations.all(), "amount_g")


def material_values(data):
    values = {}
    choices = {
        "record_kind": ("EXTERNAL", "INTERNAL"),
        "material_class": ("MIXED", "SEGREGATED", "OTHER_ORGANIC", "SORTED_FOOD"),
        "path": ("COMPOST", "BSFL", "OTHER"),
        "inspection": ("INDICATION", "NO_VISIBLE", "NOT_ASSESSED"),
    }
    for name, options in choices.items():
        if name in data:
            values[name] = select(data, name, options)
    for name in ("source_code", "origin_unknown_reason", "hold_reason", "inspection_note"):
        if name in data:
            values[name] = text(data, name, 64 if name == "source_code" else 1000, required=False)
    for name in AMOUNTS:
        key = f"{name}_kg"
        if key in data:
            values[f"{name}_g"] = grams(data[key], key) if data[key] not in ("", None) else None
    if "parent_id" in data:
        values["parent_id"] = get_record(Material, data["parent_id"]).pk if data["parent_id"] else None
    if "weighed_at" in data:
        values["weighed_at"] = timestamp(data["weighed_at"], "weighed_at") if data["weighed_at"] else None
    return values


def new_material(actor, _target, data):
    material = Material.objects.create(actor=actor, code=ref("M"), **material_values(data))
    return {"id": material.pk, "code": material.code, "version": 1, "state": material.state}


def edit_material(actor, target, data):
    material = get_record(Material, target, lock=True)
    owner(material, actor)
    check_version(material, data)
    state(material.state == "DRAFT", "Material terposting tidak dapat diubah.")
    save_version(material, **material_values(data))
    return {"id": material.pk, "version": material.version, "state": material.state}


def post_material(actor, target, data):
    identity = get_record(Material, target)
    keys = [identity.pk]
    if identity.parent_id:
        keys.append(identity.parent_id)
    locked = {r.pk: r for r in Material.objects.filter(pk__in=keys).order_by("pk").select_for_update()}
    material = locked[identity.pk]
    owner(material, actor)
    check_version(material, data)
    state(material.state == "DRAFT", "Material sudah terposting.")
    state(material.parent_id == identity.parent_id, "Induk berubah. Muat ulang draf.")
    now = db_now()
    require(material.record_kind in ("EXTERNAL", "INTERNAL") and material.path and material.inspection,
            "Lengkapi jenis, jalur dan inspeksi material.")
    classes = ("MIXED", "SEGREGATED", "OTHER_ORGANIC") if material.record_kind == "EXTERNAL" else ("SORTED_FOOD", "OTHER_ORGANIC")
    require(material.material_class in classes, "Kelas tidak sesuai jenis material.", field="material_class")
    require(material.weighed_at is not None and material.weighed_at <= now, "Waktu timbang tidak sah.", field="weighed_at")
    require(all(getattr(material, f"{key}_g") is not None for key in AMOUNTS), "Isi hasil timbang dan keputusan massa.")
    net = material.gross_g - material.tare_g
    require(net > 0, "Bruto harus lebih besar dari tara.", field="tare_kg")
    assessed, accepted, rejected = material.assessed_g, material.accepted_g, material.rejected_g
    require(accepted + rejected <= assessed <= net, "Massa keputusan melampaui massa dinilai atau neto.", field="accepted_kg")
    held = net - accepted - rejected
    require(not held or material.hold_reason, "Isi alasan massa tertahan.", field="hold_reason")
    if material.inspection == "NOT_ASSESSED":
        require(assessed == accepted == rejected == 0 and material.hold_reason, "Inspeksi belum dinilai memerlukan massa nol dan alasan.")
    if material.record_kind == "EXTERNAL":
        require(not material.parent_id, "Material eksternal tidak memiliki induk.", field="parent_id")
    elif material.parent_id:
        parent = locked.get(material.parent_id)
        require(parent.pk != material.pk and parent.state == "POSTED" and parent.record_kind == "EXTERNAL"
                and parent.weighed_at <= material.weighed_at, "Induk eksternal tidak memenuhi syarat.", field="parent_id")
        total = sum(row.gross_g - row.tare_g for row in parent.fractions.filter(state="POSTED"))
        require(total + net <= parent.accepted_g, BALANCE_MESSAGE, status=409, code="BALANCE_CHANGED")
    else:
        require(material.origin_unknown_reason, "Jelaskan mengapa asal belum diketahui.", field="origin_unknown_reason")
    save_version(material, posted_at=now, state="POSTED")
    return {"id": material.pk, "version": material.version, "state": material.state,
            "net_g": net, "held_g": held, "available_g": available(material)}


def new_lot(actor, _target, data):
    lot = Lot.objects.create(actor=actor, code=ref("L"), method=text(data, "method", 120, required=False))
    return {"id": lot.pk, "code": lot.code, "version": 1, "status": lot.status}


def operator_lot(actor, target, data, allowed):
    lot = get_record(Lot, target, lock=True)
    owner(lot, actor)
    check_version(lot, data)
    state(lot.status in allowed, "Fase lot tidak mengizinkan tindakan ini.")
    return lot


def edit_lot(actor, target, data):
    lot = operator_lot(actor, target, data, ("DRAFT",))
    save_version(lot, method=text(data, "method", 120))
    return {"id": lot.pk, "version": lot.version, "status": lot.status}


def cancel_lot(actor, target, data):
    lot = operator_lot(actor, target, data, ("DRAFT",))
    reason = text(data, "reason")
    save_version(lot, status="CANCELLED")
    return {"id": lot.pk, "version": lot.version, "status": lot.status, "reason": reason}


def start_lot(actor, target, data):
    lot = operator_lot(actor, target, data, ("DRAFT",))
    inputs = data.get("allocations")
    require(isinstance(inputs, list) and inputs and all(isinstance(row, dict) for row in inputs),
            "Pilih sedikitnya satu fraksi.", field="allocations")
    quantities = {}
    total = 0
    for row in inputs:
        mid = identifier(row.get("material_id"), "material_id")
        require(mid not in quantities, "Satu fraksi hanya satu baris per lot.", field="allocations")
        quantities[mid] = grams(row.get("amount_kg"), positive=True)
        total += quantities[mid]
    require(total <= 2**63 - 1, "Total alokasi melampaui batas.")
    rows = list(Material.objects.select_for_update().filter(pk__in=quantities).order_by("pk"))
    require(len(rows) == len(quantities), "Fraksi tidak tersedia.", status=404, code="NOT_FOUND")
    started = timestamp(data.get("started_at"), "started_at")
    now = db_now()
    require(started <= now, "Waktu mulai berada di masa depan.", field="started_at")
    for row in rows:
        require(row.state == "POSTED" and row.record_kind == "INTERNAL" and row.material_class == "SORTED_FOOD"
                and row.path == "COMPOST", "Hanya fraksi sortir jalur kompos konvensional yang layak.", field="allocations")
        require(started >= row.weighed_at, "Mulai proses mendahului timbang.", field="started_at")
        require(quantities[row.pk] <= available(row), BALANCE_MESSAGE, status=409, code="BALANCE_CHANGED")
    Allocation.objects.bulk_create([
        Allocation(actor=actor, lot=lot, material=row, amount_g=quantities[row.pk], posted_at=now) for row in rows
    ])
    save_version(lot, method=text(data, "method", 120), started_at=started, start_posted_at=now, status="RUNNING")
    return {"id": lot.pk, "version": lot.version, "status": lot.status, "input_g": total}


def balance(lot):
    input_g = sum_field(lot.allocations.all(), "amount_g") + (lot.additive_g or 0)
    if any(getattr(lot, f"{key}_g") is None for key in OUTPUTS):
        return input_g, None
    return input_g, input_g - lot.compost_g - lot.residue_g - lot.other_output_g - lot.measured_loss_g


def outputs(actor, target, data):
    lot = operator_lot(actor, target, data, ("RUNNING", "RECONCILIATION_PENDING"))
    now = db_now()
    values = {f"{key}_g": grams(data.get(f"{key}_kg"), f"{key}_kg") for key in OUTPUTS}
    values["unmeasured_loss_note"] = text(data, "unmeasured_loss_note", required=False)
    values["balance_reason"] = text(data, "reason", required=lot.status == "RECONCILIATION_PENDING")
    for key in ("additive", "other_output", "measured_loss"):
        values[f"{key}_detail"] = text(data, f"{key}_detail", required=values[f"{key}_g"] > 0)
    values["loss_evidence"] = evidence(data.get("loss_evidence_id"), "NERACA", now, "LOT", lot.pk) if values["measured_loss_g"] else None
    if lot.status == "RECONCILIATION_PENDING":
        values["revision_evidence"] = evidence(data.get("revision_evidence_id"), "NERACA", now, "LOT", lot.pk)
    before = {key: getattr(lot, key) for key in values if key.endswith("_g")}
    save_version(lot, **values)
    total, gap = balance(lot)
    require(total <= 2**63 - 1, "Input terukur melebihi batas.")
    return {"id": lot.pk, "version": lot.version, "input_g": total, "gap_g": gap, "before": before,
            "after": {key: getattr(lot, key) for key in before}}


def close_lot(actor, target, data):
    lot = operator_lot(actor, target, data, ("RUNNING", "RECONCILIATION_PENDING"))
    total, gap = balance(lot)
    require(gap is not None, "Lengkapi catatan hasil proses.")
    now = db_now()
    end = timestamp(data.get("ended_at"), "ended_at")
    require(lot.started_at <= end <= now, "Waktu akhir proses tidak sah.", field="ended_at")
    if gap:
        save_version(lot, status="RECONCILIATION_PENDING", balance_reason=text(data, "reason"))
    else:
        save_version(lot, status="FINISHED", ended_at=end, posted_at=now)
    return {"id": lot.pk, "version": lot.version, "status": lot.status, "input_g": total, "gap_g": gap}
