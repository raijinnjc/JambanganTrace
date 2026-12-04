from datetime import datetime, timedelta
from hashlib import sha256
from pathlib import Path
from uuid import NAMESPACE_URL, uuid5
from zoneinfo import ZoneInfo

from django.conf import settings
from django.db import transaction
from django.utils import timezone

from .models import (
    Account, Allocation, Assessment, Audit, Correction, EVIDENCE_KINDS, Evidence, Lot, Material, QualityProfile,
    Receipt, Recipient, ReleaseDecision, ReleaseRequest, Shipment, UsageClaim, UsageDecision,
)
from .transactions import REPORT_FENCE, advisory


def tagged(label):
    return uuid5(NAMESPACE_URL, "https://synthetic.invalid/jambangan-trace/" + label)


def load_synthetic(*, context, password, variant=None):
    """Seed an empty, dedicated environment. Never updates an existing transaction."""
    if context not in ("history", "live") or (variant and (context != "history" or variant not in ("receipt", "usage"))):
        raise ValueError("Konteks fixture tidak sah.")
    root = Path(settings.EVIDENCE_ROOT)
    root.mkdir(parents=True, exist_ok=True, mode=0o700)
    with transaction.atomic():
        advisory(REPORT_FENCE)
        if Account.objects.exists() or Evidence.objects.exists() or Material.objects.exists():
            raise ValueError("Basis data sudah berisi data. Fixture tidak menimpa rekaman.")
        jan = datetime(2026, 1, 1, tzinfo=ZoneInfo("Asia/Jakarta"))
        now = timezone.now().replace(microsecond=0)
        origin = jan if context == "history" else now - timedelta(days=15)

        def at(day, hour=8, minute=0):
            return origin + timedelta(days=day - 1, hours=hour, minutes=minute)

        def create(model, name, **values):
            return model.objects.create(id=tagged(context + "/" + model._meta.model_name + "/" + name), **values)

        accounts = {}
        for alias in ("ADM", "TER", "OLH", "MUT", "LEP", "DIS", "VER A", "VER B"):
            user = Account(id=tagged(context + "/account/" + alias), alias=alias, role=alias.split()[0], created_at=at(1))
            user.set_password(password[alias] if isinstance(password, dict) else password)
            user.save(force_insert=True)
            accounts[alias] = user

        def item(kind, code):
            activity = f"{kind}-{code}"
            key = activity.lower() + ".txt"
            details = {
                "NERACA": "Lampiran latihan pengukuran massa proses. Nilai dan metode dicatat oleh OLH di lot terkait.",
                "MUTU": "Lembar hasil latihan untuk parameter DEMO-A dan DEMO-B. Putusan dan angka tercatat pada asesmen.",
                "KIRIM": "Tiket latihan keberangkatan dengan kuantitas dan penerima yang dirujuk kiriman.",
                "TERIMA": "Tanda terima latihan. Rujukan penerimaan menentukan massa dan waktu efektif.",
                "APLIKASI": "Catatan latihan aplikasi kompos. Lokasi, kuantitas dan penelaahan tercatat pada klaim terkait.",
                "SELISIH": "Berita acara latihan atas sisa kirim yang ditutup. Alasan tercatat dalam putusan.",
                "KONTROL": "Catatan latihan pemeriksaan keselamatan. Baca jenis kontrol dan dasar pada riwayat lot.",
                "KOREKSI": "Lampiran latihan pemeriksaan rekaman. Nilai asli dan putusan koreksi tetap dipertahankan.",
            }
            blob = (f"JAMBANGAN TRACE\nDEMO · DATA SINTETIS\nJenis: {kind}\nAktivitas: {activity}\n"
                    f"{details[kind]}\nDokumen latihan buatan. Bukan bukti operasional atau sertifikasi mutu.\n").encode()
            return create(Evidence, activity, activity_code=activity, kind=kind, sha256=sha256(blob).hexdigest(),
                          object_key=key, label_demo=f"DEMO · {activity}", size_bytes=len(blob), created_at=at(1)), blob

        catalog = {}
        payloads = {}
        for kind in EVIDENCE_KINDS:
            for i in range(1, 19):
                code = f"{kind}-{i:02}"
                row, blob = item(kind, f"{i:02}")
                catalog[code] = row
                payloads[row.object_key] = blob

        profile = create(QualityProfile, "DEMO-P1", version_code="DEMO-P1 versi 1", validity_seconds=30 * 86400,
                         numeric_label="Indeks A", numeric_unit="tanpa satuan", numeric_method="DEMO-A",
                         numeric_min=2, numeric_max=4, category_label="Indikator B", category_method="DEMO-B",
                         category_allowed=["Biru", "Merah"], category_pass="Biru")
        recipients = [
            create(Recipient, str(i), code=f"PENERIMA-{i}", synthetic_name=f"Kebun Demo {area}",
                   category="Komunitas sintetis", area_code=f"DEMO-{i}")
            for i, area in enumerate(("Utara", "Selatan", "Timur"), 1)
        ]

        def material(code, net, parent=None, *, internal=False, gross=None, source=""):
            gross = gross or net
            return create(Material, code, code=code, parent=parent, actor=accounts["TER"],
                          source_code=source, record_kind="INTERNAL" if internal else "EXTERNAL",
                          material_class="SORTED_FOOD" if internal else "MIXED", path="COMPOST",
                          origin_unknown_reason="Induk belum diketahui pada fixture." if internal and not parent else "",
                          state="POSTED", inspection="NO_VISIBLE", weighed_at=at(2), created_at=at(2), posted_at=at(2, 9),
                          gross_g=gross * 1000, tare_g=(gross - net) * 1000, assessed_g=net * 1000,
                          accepted_g=net * 1000, rejected_g=0)

        parents = [material(f"M-{i:03}", net, source=f"SUM-{i}") for i, net in enumerate((280, 50, 60, 25), 1)]
        f1 = material("F-001", 100, parents[0], internal=True, gross=110)
        f2 = material("F-002", 60, internal=True)
        f3 = material("F-003", 40, parents[1], internal=True)
        f4 = material("F-004", 60, parents[2], internal=True)
        f5 = material("F-005", 100, internal=True)
        f6 = material("F-006", 20, parents[3], internal=True)

        def lot(code, material_rows, comp, resid, loss, *, ordinal=0, pending=False, num=1):
            row = create(Lot, code, code=code, actor=accounts["OLH"], method="Kompos konvensional",
                         status="RECONCILIATION_PENDING" if pending else "FINISHED",
                         created_at=at(3), started_at=at(3), start_posted_at=at(3),
                         ended_at=None if pending else at(5), posted_at=None if pending else at(5, 9),
                         compost_g=comp * 1000, residue_g=resid * 1000, additive_g=0, other_output_g=0,
                         measured_loss_g=loss * 1000, measured_loss_detail="Pengukuran sintetis." if loss else "",
                         loss_evidence=catalog[f"NERACA-{num:02}"] if loss else None,
                         balance_reason="Selisih +25 kg pada fixture" if pending else "", lot_ordinal_counter=ordinal)
            for item in material_rows:
                create(Allocation, f"{code}/{item.code}", actor=accounts["OLH"], lot=row, material=item,
                       amount_g=item.accepted_g, posted_at=at(3))
            return row

        def assessment(lot_row, mock_value, *, num, day, outcome):
            return create(Assessment, lot_row.code, lot=lot_row, actor=accounts["MUT"], reviewer=accounts["MUT"],
                          profile=profile, version_no=1, state=outcome, evidence=catalog[f"MUTU-{num:02}"],
                          lab_code="LAB-DEMO", numeric_value=mock_value, category_value="Biru",
                          numeric_method="DEMO-A", numeric_unit="tanpa satuan", category_method="DEMO-B",
                          created_at=at(day), sampled_at=at(day), tested_at=at(day, 9),
                          submitted_at=at(day, 10), decided_at=at(day, 11), submit_ord=1, decision_ord=2,
                          decision_reason="Putusan terhadap profil demo.")

        def release(lot_row, assessment_row, outcome, day):
            request = create(ReleaseRequest, lot_row.code, lot=lot_row, actor=accounts["OLH"], reason="Ajukan fixture.",
                             posted_at=at(day, 12), lot_ord=3, state="CLOSED", version=2)
            return create(ReleaseDecision, lot_row.code, request=request,
                          assessment=assessment_row if outcome == "APPROVE" else None, actor=accounts["LEP"],
                          decision=outcome, released_snapshot_g=lot_row.compost_g if outcome == "APPROVE" else None,
                          posted_at=at(day, 13), lot_ord=4, reason="Putusan sintetis.")

        l01 = lot("L01", [f1, f2], 80, 20, 60, ordinal=4)
        a01 = assessment(l01, 3, num=1, day=6, outcome="PASS")
        r01 = release(l01, a01, "APPROVE", 6)
        if context == "history":
            l02 = lot("L02", [f3], 20, 5, 15, num=2)
            create(Assessment, "L02", lot=l02, actor=accounts["MUT"], profile=profile, version_no=1, created_at=at(7))
            l03 = lot("L03", [f4], 30, 10, 20, ordinal=4, num=3)
            a03 = assessment(l03, 5, num=2, day=8, outcome="FAIL")
            release(l03, a03, "REJECT", 8)
            l04 = lot("L04", [f5], 55, 20, 0, pending=True)
            create(Audit, "L04/gap", actor=accounts["OLH"], action="lot.close", target_type="lot",
                   target_ref=str(l04.pk), result="SUCCESS", occurred_at=at(5, 9),
                   change_summary={"status": "RECONCILIATION_PENDING", "gap_g": 25000})
            l05 = lot("L05", [f6], 10, 2, 8, ordinal=4, num=4)
            a05 = assessment(l05, 3, num=3, day=9, outcome="PASS")
            r05 = release(l05, a05, "APPROVE", 9)

            def ship(code, lrow, decision, pos, amount):
                return create(Shipment, code, code=code, actor=accounts["DIS"], lot=lrow, recipient=recipients[pos - 1],
                              release_decision=decision, evidence=catalog[f"KIRIM-{pos:02}"], amount_g=amount * 1000,
                              destination_code=f"DEMO-{pos}", posted_at=at(10, 8, pos))

            k01, k02, k03 = ship("K01", l01, r01, 1, 60), ship("K02", l01, r01, 2, 10), ship("K03", l05, r05, 3, 10)

            def receive(shipment, pos, amount):
                return create(Receipt, f"T{pos:02}", shipment=shipment, actor=accounts["DIS"], evidence=catalog[f"TERIMA-{pos:02}"],
                              amount_original_g=amount * 1000, received_at=at(10 + pos), posted_at=at(10 + pos, 9))

            t01, t02, t03, t04 = receive(k01, 1, 40), receive(k01, 2, 20), receive(k02, 3, 6), receive(k03, 4, 10)

            def apply(receipt, pos, amount, *, verified):
                code = f"P{pos:02}"
                claim = create(UsageClaim, code, code=code, actor=accounts["VER A"], receipt=receipt,
                               evidence=catalog[f"APLIKASI-{pos:02}"] if verified else None,
                               state="SUBMITTED" if verified else "DRAFT", applied_at=at(15), proposed_g=amount * 1000,
                               created_at=at(15), submitted_at=at(16) if verified else None,
                               area_code="PETAK-DEMO", use_note="Aplikasi tanah fiktif.")
                if verified:
                    return create(UsageDecision, code, actor=accounts["VER B"], claim=claim,
                                  posted_at=at(17), decision="VERIFY")
                return None

            apply(t01, 1, 35, verified=True)
            use02 = apply(t02, 2, 15, verified=True)
            apply(t03, 3, 6, verified=False)
            apply(t04, 4, 10, verified=True)
            if variant:
                targets = {"receipt": dict(kind="REPLACE_RECEIPT", receipt=t01, original_g=40000, revised_g=38000),
                           "usage": dict(kind="CANCEL_USAGE", usage_decision=use02)}
                create(Correction, variant, **targets[variant], state="APPROVED",
                       proposer=accounts["DIS" if variant == "receipt" else "VER A"], decider=accounts["LEP"],
                       evidence=catalog["KOREKSI-01"], target_version=1,
                       created_at=at(33), decided_at=at(33, 12), proposal_reason="Koreksi sintetis D11.",
                       decision_reason="Bukti sintetis ditinjau.")
        for name, blob in payloads.items():
            target = root / name
            if target.exists():
                if target.is_symlink() or target.read_bytes() != blob:
                    raise ValueError("Katalog bukti tidak cocok dengan fixture.")
                continue
            with target.open("xb") as handle:
                handle.write(blob)
            target.chmod(0o400)
    return len(payloads)
