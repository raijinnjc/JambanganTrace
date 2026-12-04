from django.db import migrations

FORWARD = """
CREATE FUNCTION jt_protect_history() RETURNS trigger LANGUAGE plpgsql AS $$
BEGIN
    IF TG_OP = 'DELETE' THEN
        RAISE EXCEPTION 'Rekaman historis tidak dapat dihapus.' USING ERRCODE = '23514';
    END IF;
    IF TG_ARGV[0] = 'ALWAYS' THEN
        RAISE EXCEPTION 'Rekaman historis tidak dapat diubah.' USING ERRCODE = '23514';
    ELSIF TG_ARGV[0] = 'VERSION' AND (to_jsonb(OLD) - 'version') <> (to_jsonb(NEW) - 'version') THEN
        RAISE EXCEPTION 'Hanya metadata versi boleh berubah.' USING ERRCODE = '23514';
    ELSIF TG_ARGV[0] = 'LOT' AND (to_jsonb(OLD)->>'status') = 'FINISHED'
        AND (to_jsonb(OLD) - 'version' - 'lot_ordinal_counter') <> (to_jsonb(NEW) - 'version' - 'lot_ordinal_counter') THEN
        RAISE EXCEPTION 'Hasil lot selesai tidak dapat diubah.' USING ERRCODE = '23514';
    ELSIF TG_ARGV[0] = 'MATERIAL' AND (to_jsonb(OLD)->>'state') = 'POSTED' THEN
        RAISE EXCEPTION 'Material terposting tidak dapat diubah.' USING ERRCODE = '23514';
    ELSIF TG_ARGV[0] = 'ASSESSMENT' AND (to_jsonb(OLD)->>'state') IN ('PASS','FAIL') THEN
        RAISE EXCEPTION 'Asesmen final tidak dapat diubah.' USING ERRCODE = '23514';
    ELSIF TG_ARGV[0] = 'CLAIM' AND (to_jsonb(OLD)->>'state') = 'SUBMITTED'
        AND (to_jsonb(OLD) - 'version') <> (to_jsonb(NEW) - 'version') THEN
        RAISE EXCEPTION 'Klaim terajukan tidak dapat ditulis ulang.' USING ERRCODE = '23514';
    ELSIF TG_ARGV[0] = 'RELEASE_REQUEST' AND (
        (to_jsonb(OLD)->>'state') <> 'OPEN' OR (to_jsonb(NEW)->>'state') <> 'CLOSED' OR
        (to_jsonb(OLD) - 'version' - 'state') <> (to_jsonb(NEW) - 'version' - 'state')
    ) THEN
        RAISE EXCEPTION 'Permohonan hanya dapat ditutup sekali.' USING ERRCODE = '23514';
    ELSIF TG_ARGV[0] = 'CORRECTION' AND (
        (to_jsonb(OLD)->>'state') <> 'PENDING' OR
        (to_jsonb(OLD) - 'version' - 'state' - 'decider_id' - 'decision_reason' - 'decided_at')
          <> (to_jsonb(NEW) - 'version' - 'state' - 'decider_id' - 'decision_reason' - 'decided_at')
    ) THEN
        RAISE EXCEPTION 'Rekaman koreksi tidak dapat ditulis ulang.' USING ERRCODE = '23514';
    ELSIF TG_ARGV[0] = 'EVIDENCE' AND ((to_jsonb(OLD)->>'revoked_at') IS NOT NULL OR
        (to_jsonb(OLD) - 'revoked_at') <> (to_jsonb(NEW) - 'revoked_at')) THEN
        RAISE EXCEPTION 'Isi dan riwayat bukti tidak dapat diubah.' USING ERRCODE = '23514';
    ELSIF TG_ARGV[0] = 'ACCOUNT' AND ((to_jsonb(OLD)->>'alias') <> (to_jsonb(NEW)->>'alias') OR (to_jsonb(OLD)->>'role') <> (to_jsonb(NEW)->>'role')) THEN
        RAISE EXCEPTION 'Identitas dan peran akun bersifat tetap.' USING ERRCODE = '23514';
    END IF;
    RETURN NEW;
END;
$$;
"""

TABLES = {
    "audit": "ALWAYS", "allocation": "ALWAYS", "qualityprofile": "ALWAYS",
    "releasedecision": "ALWAYS", "safetycontrol": "ALWAYS", "usagedecision": "ALWAYS",
    "discrepancyclosure": "ALWAYS", "recipient": "ALWAYS", "cohortcost": "ALWAYS",
    "shipment": "VERSION", "receipt": "VERSION", "lot": "LOT", "material": "MATERIAL",
    "assessment": "ASSESSMENT", "usageclaim": "CLAIM", "correction": "CORRECTION",
    "evidence": "EVIDENCE", "account": "ACCOUNT", "releaserequest": "RELEASE_REQUEST",
}

FORWARD += "\n".join(
    f"CREATE TRIGGER protect_history BEFORE UPDATE OR DELETE ON jt_{table} "
    f"FOR EACH ROW EXECUTE FUNCTION jt_protect_history('{policy}');"
    for table, policy in TABLES.items()
)
REVERSE = "\n".join(f"DROP TRIGGER protect_history ON jt_{table};" for table in TABLES) + "\nDROP FUNCTION jt_protect_history();"

class Migration(migrations.Migration):
    dependencies = [("jt", "0001_initial")]
    operations = [migrations.RunSQL(FORWARD, REVERSE)]
