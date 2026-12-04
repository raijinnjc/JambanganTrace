from django.core.management.base import BaseCommand, CommandError
from django.db import connection, transaction

from jt.models import Audit, Evidence
from jt.transactions import REPORT_FENCE, advisory, db_now


class Command(BaseCommand):
    help = "Cabut bukti sintetis tanpa mengubah putusan lama."

    def add_arguments(self, parser):
        parser.add_argument("activity_code")

    def handle(self, *args, **options):
        if connection.settings_dict["NAME"] != "jambangan_live":
            raise CommandError("Pencabutan operator hanya tersedia pada latihan live.")
        with transaction.atomic():
            advisory(REPORT_FENCE)
            item = Evidence.objects.select_for_update().filter(activity_code=options["activity_code"]).first()
            if item is None or item.revoked_at is not None:
                raise CommandError("Bukti tidak tersedia atau sudah dicabut.")
            item.revoked_at = db_now()
            item.save(update_fields=["revoked_at"])
            Audit.objects.create(action="evidence.revoke", target_type="evidence", target_ref=str(item.pk),
                                 result="SUCCESS", occurred_at=item.revoked_at, reason="OPERATOR_DEMO")
        self.stdout.write("Bukti dicabut untuk penggunaan baru.")
