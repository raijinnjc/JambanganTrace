import hashlib
import json
from datetime import timezone as utc_timezone
from uuid import uuid4

from django.core.serializers.json import DjangoJSONEncoder
from django.db import IntegrityError, connection, transaction

from .models import Audit, Evidence
from .values import Problem, grams, identifier, kg, require, timestamp

REPORT_FENCE = 157309140099
VERSION_MESSAGE = "Rekaman telah berubah. Muat ulang sebelum melanjutkan."
BALANCE_MESSAGE = "Saldo berubah. Muat ulang dan periksa jumlah."


def db_now():
    with connection.cursor() as cursor:
        cursor.execute("SELECT clock_timestamp()")
        return cursor.fetchone()[0]


def advisory(key, *, shared=False):
    with connection.cursor() as cursor:
        sql = "SELECT pg_advisory_xact_lock_shared(%s)" if shared else "SELECT pg_advisory_xact_lock(%s)"
        cursor.execute(sql, [key])


def _canonical(value, field=""):
    if isinstance(value, dict):
        return {key: _canonical(v, key) for key, v in value.items()}
    if isinstance(value, list):
        values = [_canonical(item) for item in value]
        return sorted(values, key=lambda item: item["material_id"]) if field == "allocations" and all(
            isinstance(item, dict) and "material_id" in item for item in values
        ) else values
    if value in ("", None):
        return value
    if field.endswith("_kg"):
        return kg(grams(value, field))
    if field.endswith("_at"):
        return timestamp(value, field).astimezone(utc_timezone.utc).isoformat()
    return value


def commit(actor, action, target, data, key, operation, *, expected_role, created=False):
    require(actor.role in expected_role, "Aksi ini memerlukan peran yang berwenang.", status=403, code="FORBIDDEN")
    key = identifier(key, "Idempotency-Key")
    digest = hashlib.sha256(json.dumps(_canonical(data), sort_keys=True, separators=(",", ":")).encode()).hexdigest()
    digest = hashlib.sha256(f"{target or ''}:{digest}".encode()).hexdigest()
    hashed = hashlib.sha256(f"{actor.pk}:{action}:{key}".encode()).digest()
    lock_key = int.from_bytes(hashed[:8], "big", signed=True)
    try:
        with transaction.atomic():
            advisory(lock_key)
            prior = Audit.objects.filter(actor=actor, action=action, idempotency_key=key, result="SUCCESS").first()
            if prior:
                require(prior.request_digest == digest, "Kunci transaksi sudah dipakai untuk muatan berbeda.",
                        status=409, code="IDEMPOTENCY_CONFLICT")
                return prior.response_snapshot, prior.response_status, True
            advisory(REPORT_FENCE, shared=True)
            result = operation()
            safe = json.loads(json.dumps(result, cls=DjangoJSONEncoder))
            status = 201 if created else 200
            failed_conflict = bool(safe.get("decision_conflict"))
            if failed_conflict:
                status = 409
            Audit.objects.create(
                actor=actor, action=action, target_type=action.split(".")[0],
                target_ref=str(safe.get("id", target or "")), result="SUCCESS",
                occurred_at=db_now(), idempotency_key=key, request_digest=digest,
                response_status=status, response_snapshot=safe, change_summary=safe,
            )
            return safe, status, False
    except IntegrityError as exc:
        if getattr(exc.__cause__, "sqlstate", None) in ("23505", "23514", "23503"):
            raise Problem("Transaksi bertentangan dengan rekaman atau bukti yang ada.", status=409,
                          code="RECORD_CONFLICT") from exc
        raise


def get_record(model, value, *, lock=False):
    key = identifier(value)
    rows = model.objects.select_for_update() if lock else model.objects
    record = rows.filter(pk=key).first()
    require(record is not None, "Rekaman tidak tersedia.", status=404, code="NOT_FOUND")
    return record


def check_version(record, data, field="expected_version"):
    expected = data.get(field)
    require(type(expected) is int and expected > 0, "Versi rekaman wajib diisi.", field=field)
    require(expected == record.version, VERSION_MESSAGE, status=409, code="VERSION_CHANGED")


def owner(record, actor):
    require(record.actor_id == actor.pk, "Draf ini dikelola oleh pembuatnya.", status=403, code="FORBIDDEN")


def save_version(record, **values):
    for field, value in values.items():
        setattr(record, field, value)
    record.version += 1
    record.save(update_fields=[*values, "version"])


def ordinal(lot):
    lot.lot_ordinal_counter += 1
    lot.save(update_fields=["lot_ordinal_counter"])
    return lot.lot_ordinal_counter


def ref(prefix):
    return f"{prefix}-{uuid4().hex[:15].upper()}"


def evidence_active(item, now, *, snapshot=False):
    return item.check_status == "CLEAN" and (
        item.revoked_at is None or (item.revoked_at >= now if snapshot else item.revoked_at > now)
    )


def evidence(value, kind, now, scope_kind="", scope_ref=""):
    item = get_record(Evidence, value)
    require(item.kind == kind and evidence_active(item, now) and (
        not item.scope_kind or (item.scope_kind == scope_kind and item.scope_ref == str(scope_ref))
    ), "Bukti tidak sesuai jenis atau belum dapat digunakan.", code="EVIDENCE_INVALID", field="evidence_id")
    return item


def state(condition, message):
    require(condition, message, status=409, code="STATE_CONFLICT")
