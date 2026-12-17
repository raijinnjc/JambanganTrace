"""Role-scoped spatial projection. Area aliases are not geographic coordinates."""
from django.db import transaction

from .downstream import current_amount, receipt_rows
from .models import Correction
from .transactions import REPORT_FENCE, advisory, db_now
from .values import require


@transaction.atomic
def projection(lot, role, cutoff=None):
    advisory(REPORT_FENCE)
    now = db_now()
    limit = cutoff or now
    require(limit <= now, "Batas waktu data tidak boleh berada di masa depan.")
    nodes, links = [], []

    def add(identity, kind, label, code, grams, location, status, description, date=None, unverified=False, site=None):
        key = f"{kind}-{identity}"
        nodes.append(dict(id=key, kind=kind, label=label, code=code, grams=grams,
                          location=location, site=site, status=status, description=description, date=date,
                          unverified=unverified))
        return key

    def connect(source, target, label, unverified=False):
        links.append(dict(id=f"{source}/{target}", **{"from": source, "to": target},
                          label=label, unverified=unverified,
                          description="Hubungan catatan sintetis tanpa rute atau jarak perjalanan."))

    if not lot.start_posted_at or lot.start_posted_at >= limit:
        return dict(lot=lot.code, cutoff=limit, nodes=nodes, links=links)
    completed = lot.posted_at and lot.posted_at < limit
    plant = add(lot.pk, "process", "Fasilitas pengolahan demo", lot.code,
                lot.compost_g if completed else None, "Fasilitas sintetis",
                "Pengolahan selesai" if completed else "Pengolahan tercatat",
                "Fasilitas fiktif dalam skenario demonstrasi.", lot.started_at, site="PLANT")
    if role in ("TER", "OLH", "MUT", "LEP"):
        allocations = lot.allocations.filter(posted_at__lt=limit).select_related("material__parent")
        for row in allocations:
            material = row.material
            parent = material.parent
            origin = parent.source_code if parent and parent.posted_at and parent.posted_at < limit else None
            source = add(row.pk, "source", f"Asal bahan {material.code}", material.code, row.amount_g,
                         origin, "Asal tercatat" if origin else "Lokasi belum diketahui",
                         f"Kode asal sintetis {origin}." if origin
                         else "Lokasi asal belum diketahui untuk bagian bahan ini.", row.posted_at, not origin, site=origin)
            connect(source, plant, f"Bahan {material.code} dipakai pada {lot.code}", not origin)
    if role in ("DIS", "LEP", "VER"):
        cancelled = set(Correction.objects.filter(
            usage_decision__claim__receipt__shipment__lot=lot, state="APPROVED", decided_at__lt=limit,
        ).values_list("usage_decision_id", flat=True))
        for shipment in lot.shipments.filter(posted_at__lt=limit).select_related("recipient"):
            area = shipment.destination_code or None
            sent = add(shipment.pk, "shipment", shipment.recipient.synthetic_name, shipment.code,
                       shipment.amount_g, area, "Dikirim", "Tujuan yang dicatat untuk pengiriman sintetis.",
                       shipment.posted_at, not area, site=area)
            connect(plant, sent, f"Pengiriman {shipment.code}")
            for index, receipt in enumerate(receipt_rows(shipment, limit).order_by("posted_at", "pk"), 1):
                received = add(receipt.pk, "receipt", f"Penerimaan {shipment.code} / {index}",
                               f"Terima {index}", current_amount(receipt, limit), None,
                               "Diterima", "Lokasi penerimaan ditampilkan pada tujuan pengiriman sintetis yang terkait.",
                               receipt.received_at, site=area)
                connect(sent, received, f"Catatan penerimaan {shipment.code}")
                for claim in receipt.claims.filter(submitted_at__lt=limit).select_related("outcome"):
                    decision = getattr(claim, "outcome", None)
                    state = "Menunggu verifikasi"
                    if decision and decision.posted_at < limit:
                        state = ("Verifikasi dibatalkan" if decision.pk in cancelled else
                                 "Terverifikasi" if decision.decision == "VERIFY" else "Klaim ditolak")
                    used = add(claim.pk, "use", f"Pemanfaatan {claim.code}", claim.code, claim.proposed_g,
                               claim.area_code or None, state, "Berat klaim pemanfaatan pada lokasi sintetis.",
                               claim.applied_at, state != "Terverifikasi", site=claim.area_code)
                    connect(received, used, f"Hubungan pemanfaatan {claim.code}", state != "Terverifikasi")
    return dict(lot=lot.code, cutoff=limit, nodes=nodes, links=links)
