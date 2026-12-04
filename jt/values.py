import re
from datetime import datetime
from decimal import Decimal
from uuid import UUID

MAX_GRAMS = 2**63 - 1


class Problem(Exception):
    def __init__(self, message, *, code="INVALID_INPUT", status=422, fields=None):
        super().__init__(message)
        self.code = code
        self.status = status
        self.fields = fields or {}


def require(condition, message, *, code="INVALID_INPUT", status=422, field=None):
    if not condition:
        raise Problem(message, code=code, status=status, fields={field: message} if field else None)


def grams(value, field="amount_kg", positive=False):
    if isinstance(value, bool) or not re.fullmatch(r"[0-9]{1,16}(?:\.[0-9]{1,3})?", str(value)):
        raise Problem("Masukkan massa kg dengan maksimal tiga desimal.", fields={field: "Massa tidak valid."})
    amount = int(Decimal(str(value)) * 1000)
    require((1 if positive else 0) <= amount <= MAX_GRAMS, "Massa di luar batas.", field=field)
    return amount


def kg(value):
    if value is None:
        return None
    return format(Decimal(value) / 1000, "f")


def identifier(value, field="id"):
    try:
        return UUID(str(value))
    except (TypeError, ValueError):
        raise Problem("Pengenal rekaman tidak valid.", fields={field: "Pengenal tidak valid."}) from None


def timestamp(value, field):
    try:
        instant = datetime.fromisoformat(str(value))
        if instant.utcoffset() is not None:
            return instant
    except (TypeError, ValueError, OverflowError):
        pass
    raise Problem("Waktu harus menyertakan zona waktu.", fields={field: "Tanggal atau offset tidak valid."})


def text(data, field, length=240, *, required=True):
    value = data.get(field, "")
    require(isinstance(value, str), "Isian harus berupa teks.", field=field)
    value = value.strip()
    require((value or not required) and len(value) <= length, "Lengkapi isian sesuai batas karakter.", field=field)
    return value


def select(data, field, options):
    value = text(data, field)
    require(value in options, "Pilihan tidak valid.", field=field)
    return value


def percent(numerator, denominator):
    if not denominator:
        return "N/A"
    return f"{Decimal(numerator) * 100 / Decimal(denominator):.2f}%"
