import os
from getpass import getpass

from django.core.management.base import BaseCommand, CommandError
from django.db import connection

from jt.fixtures import load_synthetic


class Command(BaseCommand):
    help = "Isi basis data sintetis khusus yang kosong."

    def add_arguments(self, parser):
        parser.add_argument("context", choices=["history", "live"])
        parser.add_argument("--variant", choices=["receipt", "usage"])

    def handle(self, *args, **options):
        context, variant = options["context"], options["variant"]
        allowed = "jambangan_" + context + (f"_{variant}" if variant else "")
        if connection.settings_dict["NAME"] != allowed:
            raise CommandError(f"Fixture ini hanya boleh dipakai pada basis data kosong {allowed}.")
        passwords = {}
        for alias in ("ADM", "TER", "OLH", "MUT", "LEP", "DIS", "VER A", "VER B"):
            key = "JT_PASSWORD_" + alias.replace(" ", "_")
            password = os.getenv(key) or getpass(f"Kata sandi privat untuk {alias}: ")
            if len(password) < 16 or password in passwords.values():
                raise CommandError("Gunakan kata sandi unik dan sekurang-kurangnya 16 karakter per akun.")
            passwords[alias] = password
        try:
            count = load_synthetic(context=context, password=passwords, variant=variant)
        except ValueError as exc:
            raise CommandError(str(exc)) from exc
        self.stdout.write(f"Fixture {context} dimuat dengan {count} bukti sintetis.")
