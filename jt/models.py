from uuid import uuid4

from django.contrib.auth.models import AbstractBaseUser, BaseUserManager
from django.core.validators import MinValueValidator
from django.db import models
from django.db.models import F, Q
from django.utils import timezone

ROLES = ("ADM", "TER", "OLH", "MUT", "LEP", "DIS", "VER")
EVIDENCE_KINDS = ("NERACA", "MUTU", "KIRIM", "TERIMA", "APLIKASI", "SELISIH", "KONTROL", "KOREKSI")
QUALITY_LABEL = "SESUAI PROFIL DEMO — BUKAN SERTIFIKASI MUTU"
P = models.PROTECT


def choice(*values):
    return [(value, value) for value in values]


def constraint(name, condition):
    return models.CheckConstraint(name=name, condition=condition)


class AccountManager(BaseUserManager):
    def create_user(self, alias, password=None, **fields):
        user = self.model(alias=alias.strip().upper(), **fields)
        user.set_password(password)
        user.save(using=self._db)
        return user


class Account(AbstractBaseUser):
    id = models.UUIDField(primary_key=True, default=uuid4, editable=False)
    alias = models.CharField(max_length=64, unique=True)
    role = models.CharField(max_length=3, choices=choice(*ROLES))
    is_active = models.BooleanField(default=True)
    auth_epoch = models.PositiveBigIntegerField(default=1)
    created_at = models.DateTimeField(default=timezone.now)
    USERNAME_FIELD = "alias"
    objects = AccountManager()

    class Meta:
        constraints = [constraint("account_fixed_role", Q(role__in=ROLES))]


class SignInBucket(models.Model):
    key = models.CharField(max_length=64, primary_key=True)
    window_at = models.DateTimeField()
    attempts = models.PositiveIntegerField(default=0)


class Record(models.Model):
    id = models.UUIDField(primary_key=True, default=uuid4, editable=False)

    class Meta:
        abstract = True


class Work(Record):
    actor = models.ForeignKey(Account, on_delete=P, related_name="+")
    created_at = models.DateTimeField(default=timezone.now)
    version = models.PositiveBigIntegerField(default=1)

    class Meta:
        abstract = True


class Event(Record):
    actor = models.ForeignKey(Account, on_delete=P, related_name="+")
    posted_at = models.DateTimeField(default=timezone.now, db_index=True)

    class Meta:
        abstract = True


class Evidence(Record):
    activity_code = models.CharField(max_length=64, unique=True)
    kind = models.CharField(max_length=16, choices=choice(*EVIDENCE_KINDS))
    sha256 = models.CharField(max_length=64, unique=True)
    object_key = models.CharField(max_length=160, unique=True)
    label_demo = models.CharField(max_length=160)
    media_type = models.CharField(max_length=64, default="text/plain")
    size_bytes = models.PositiveBigIntegerField()
    scope_kind = models.CharField(max_length=16, blank=True)
    scope_ref = models.CharField(max_length=64, blank=True)
    check_status = models.CharField(max_length=12, default="CLEAN")
    created_at = models.DateTimeField(default=timezone.now)
    revoked_at = models.DateTimeField(null=True)

    class Meta:
        constraints = [
            constraint("evidence_kind", Q(kind__in=EVIDENCE_KINDS)),
            constraint("evidence_state", Q(check_status__in=("CLEAN", "BLOCKED"))),
            constraint("evidence_scope_pair", Q(scope_kind="", scope_ref="") | (~Q(scope_kind="") & ~Q(scope_ref=""))),
            constraint("evidence_revoke_time", Q(revoked_at=None) | Q(revoked_at__gte=F("created_at"))),
            constraint("evidence_nonempty", Q(size_bytes__gt=0)),
        ]


class Material(Work):
    code = models.CharField(max_length=48, unique=True)
    parent = models.ForeignKey("self", on_delete=P, null=True, related_name="fractions")
    record_kind = models.CharField(max_length=16, blank=True)
    material_class = models.CharField(max_length=24, blank=True)
    path = models.CharField(max_length=16, blank=True)
    state = models.CharField(max_length=12, default="DRAFT")
    source_code = models.CharField(max_length=64, blank=True)
    origin_unknown_reason = models.TextField(blank=True)
    hold_reason = models.TextField(blank=True)
    inspection_note = models.TextField(blank=True)
    inspection = models.CharField(max_length=20, blank=True)
    weighed_at = models.DateTimeField(null=True)
    gross_g = models.PositiveBigIntegerField(null=True)
    tare_g = models.PositiveBigIntegerField(null=True)
    assessed_g = models.PositiveBigIntegerField(null=True)
    accepted_g = models.PositiveBigIntegerField(null=True)
    rejected_g = models.PositiveBigIntegerField(null=True)
    posted_at = models.DateTimeField(null=True, db_index=True)

    class Meta:
        indexes = [models.Index(fields=["record_kind", "weighed_at", "posted_at"], name="material_cohort_idx")]
        constraints = [
            constraint("material_state", Q(state__in=("DRAFT", "POSTED"))),
            constraint("material_posted_net", Q(state="DRAFT") | (
                Q(posted_at__isnull=False, weighed_at__isnull=False, gross_g__isnull=False,
                  tare_g__isnull=False, assessed_g__isnull=False, accepted_g__isnull=False,
                  rejected_g__isnull=False, gross_g__gt=F("tare_g"))
                & Q(assessed_g__lte=F("gross_g") - F("tare_g"))
                & Q(accepted_g__lte=F("assessed_g") - F("rejected_g"))
            )),
        ]


class Lot(Work):
    code = models.CharField(max_length=48, unique=True)
    status = models.CharField(max_length=28, default="DRAFT")
    method = models.CharField(max_length=120, blank=True)
    lot_ordinal_counter = models.PositiveBigIntegerField(default=0)
    started_at = models.DateTimeField(null=True)
    start_posted_at = models.DateTimeField(null=True)
    ended_at = models.DateTimeField(null=True)
    posted_at = models.DateTimeField(null=True)
    compost_g = models.PositiveBigIntegerField(null=True)
    residue_g = models.PositiveBigIntegerField(null=True)
    additive_g = models.PositiveBigIntegerField(null=True)
    other_output_g = models.PositiveBigIntegerField(null=True)
    measured_loss_g = models.PositiveBigIntegerField(null=True)
    balance_reason = models.TextField(blank=True)
    unmeasured_loss_note = models.TextField(blank=True)
    additive_detail = models.TextField(blank=True)
    other_output_detail = models.TextField(blank=True)
    measured_loss_detail = models.TextField(blank=True)
    loss_evidence = models.ForeignKey(Evidence, on_delete=P, null=True, related_name="+")
    revision_evidence = models.ForeignKey(Evidence, on_delete=P, null=True, related_name="+")

    class Meta:
        indexes = [models.Index(fields=["status", "ended_at"], name="lot_finished_idx")]
        constraints = [
            constraint("lot_state", Q(status__in=("DRAFT", "RUNNING", "RECONCILIATION_PENDING", "FINISHED", "CANCELLED"))),
            constraint("lot_finished_shape", ~Q(status="FINISHED") | Q(
                started_at__isnull=False, ended_at__isnull=False, posted_at__isnull=False,
                compost_g__isnull=False, residue_g__isnull=False, additive_g__isnull=False,
                other_output_g__isnull=False, measured_loss_g__isnull=False, ended_at__gte=F("started_at"),
            )),
        ]


class Allocation(Event):
    lot = models.ForeignKey(Lot, on_delete=P, related_name="allocations")
    material = models.ForeignKey(Material, on_delete=P, related_name="allocations")
    amount_g = models.PositiveBigIntegerField()

    class Meta:
        constraints = [
            models.UniqueConstraint(fields=["lot", "material"], name="one_material_row_per_lot"),
            constraint("allocation_positive", Q(amount_g__gt=0)),
        ]


class QualityProfile(Record):
    version_code = models.CharField(max_length=32, unique=True)
    validity_seconds = models.PositiveIntegerField()
    numeric_label = models.CharField(max_length=80)
    numeric_unit = models.CharField(max_length=20)
    numeric_method = models.CharField(max_length=32)
    numeric_min = models.DecimalField(max_digits=18, decimal_places=6)
    numeric_max = models.DecimalField(max_digits=18, decimal_places=6)
    category_label = models.CharField(max_length=80)
    category_method = models.CharField(max_length=32)
    category_allowed = models.JSONField()
    category_pass = models.CharField(max_length=32)

    class Meta:
        constraints = [constraint("profile_bounds", Q(validity_seconds__gt=0, numeric_min__lte=F("numeric_max")))]


class Assessment(Work):
    lot = models.ForeignKey(Lot, on_delete=P, related_name="assessments")
    profile = models.ForeignKey(QualityProfile, on_delete=P)
    reviewer = models.ForeignKey(Account, on_delete=P, null=True, related_name="+")
    evidence = models.ForeignKey(Evidence, on_delete=P, null=True)
    version_no = models.PositiveIntegerField()
    state = models.CharField(max_length=16, default="DRAFT")
    lab_code = models.CharField(max_length=48, blank=True)
    numeric_value = models.DecimalField(max_digits=18, decimal_places=6, null=True)
    category_value = models.CharField(max_length=32, blank=True)
    numeric_method = models.CharField(max_length=32, blank=True)
    numeric_unit = models.CharField(max_length=20, blank=True)
    category_method = models.CharField(max_length=32, blank=True)
    sampled_at = models.DateTimeField(null=True)
    tested_at = models.DateTimeField(null=True)
    submitted_at = models.DateTimeField(null=True)
    decided_at = models.DateTimeField(null=True)
    submit_ord = models.PositiveBigIntegerField(null=True)
    decision_ord = models.PositiveBigIntegerField(null=True)
    decision_reason = models.TextField(blank=True)

    class Meta:
        indexes = [models.Index(fields=["lot", "submit_ord"], name="assessment_submit_idx")]
        constraints = [
            models.UniqueConstraint(fields=["lot", "version_no"], name="assessment_lot_revision"),
            models.UniqueConstraint(fields=["lot"], condition=Q(state__in=("DRAFT", "IN_REVIEW")), name="one_working_assessment"),
            constraint("assessment_states", Q(state__in=("DRAFT", "IN_REVIEW", "PASS", "FAIL"))),
            constraint("assessment_final_shape", ~Q(state__in=("PASS", "FAIL")) | Q(
                reviewer__isnull=False, decided_at__isnull=False, evidence__isnull=False,
                submitted_at__isnull=False, decision_ord__isnull=False,
            )),
        ]


class ReleaseRequest(Event):
    lot = models.ForeignKey(Lot, on_delete=P, related_name="release_requests")
    reason = models.TextField()
    lot_ord = models.PositiveBigIntegerField()
    state = models.CharField(max_length=12, default="OPEN")
    version = models.PositiveBigIntegerField(default=1)

    class Meta:
        constraints = [
            models.UniqueConstraint(fields=["lot"], condition=Q(state="OPEN"), name="one_open_release"),
            constraint("release_request_state", Q(state__in=("OPEN", "CLOSED"))),
        ]


class ReleaseDecision(Event):
    request = models.OneToOneField(ReleaseRequest, on_delete=P, related_name="outcome")
    assessment = models.ForeignKey(Assessment, on_delete=P, null=True)
    decision = models.CharField(max_length=12)
    released_snapshot_g = models.PositiveBigIntegerField(null=True)
    reason = models.TextField()
    lot_ord = models.PositiveBigIntegerField()

    class Meta:
        constraints = [constraint("release_decision_shape", Q(decision="REJECT", released_snapshot_g=None, assessment=None) | Q(
            decision="APPROVE", released_snapshot_g__isnull=False, released_snapshot_g__gt=0, assessment__isnull=False,
        ))]


class SafetyControl(Event):
    lot = models.ForeignKey(Lot, on_delete=P, related_name="controls")
    evidence = models.ForeignKey(Evidence, on_delete=P)
    triggered_assessment = models.OneToOneField(Assessment, on_delete=P, null=True)
    kind = models.CharField(max_length=16)
    reason = models.TextField()
    lot_ord = models.PositiveBigIntegerField()

    class Meta:
        indexes = [models.Index(fields=["lot", "lot_ord"], name="control_lot_order_idx")]
        constraints = [constraint("safety_kind", Q(kind__in=("HOLD", "LIFT_HOLD", "RECALL", "REOPEN")))]


class Recipient(Record):
    code = models.CharField(max_length=48, unique=True)
    synthetic_name = models.CharField(max_length=120)
    category = models.CharField(max_length=32)
    area_code = models.CharField(max_length=32)


class Shipment(Event):
    code = models.CharField(max_length=48, unique=True)
    lot = models.ForeignKey(Lot, on_delete=P, related_name="shipments")
    recipient = models.ForeignKey(Recipient, on_delete=P)
    release_decision = models.ForeignKey(ReleaseDecision, on_delete=P)
    evidence = models.OneToOneField(Evidence, on_delete=P)
    amount_g = models.PositiveBigIntegerField()
    destination_code = models.CharField(max_length=64)
    version = models.PositiveBigIntegerField(default=1)

    class Meta:
        indexes = [models.Index(fields=["lot", "posted_at"], name="shipment_lot_time_idx")]
        constraints = [constraint("shipment_positive", Q(amount_g__gt=0))]


class Receipt(Event):
    shipment = models.ForeignKey(Shipment, on_delete=P, related_name="receipts")
    evidence = models.OneToOneField(Evidence, on_delete=P)
    amount_original_g = models.PositiveBigIntegerField()
    received_at = models.DateTimeField()
    version = models.PositiveBigIntegerField(default=1)

    class Meta:
        indexes = [models.Index(fields=["shipment", "received_at"], name="receipt_shipment_time_idx")]
        constraints = [constraint("receipt_positive_time", Q(amount_original_g__gt=0, received_at__lte=F("posted_at")))]


class DiscrepancyClosure(Event):
    shipment = models.OneToOneField(Shipment, on_delete=P, related_name="closure")
    evidence = models.ForeignKey(Evidence, on_delete=P)
    amount_g = models.PositiveBigIntegerField()
    reason = models.TextField()

    class Meta:
        constraints = [constraint("closure_positive", Q(amount_g__gt=0))]


class UsageClaim(Work):
    code = models.CharField(max_length=48, unique=True)
    receipt = models.ForeignKey(Receipt, on_delete=P, related_name="claims")
    evidence = models.ForeignKey(Evidence, on_delete=P, null=True, related_name="usage_claims")
    applied_at = models.DateTimeField(null=True)
    proposed_g = models.PositiveBigIntegerField(null=True)
    use_note = models.TextField(blank=True)
    area_code = models.CharField(max_length=32, blank=True)
    submitted_at = models.DateTimeField(null=True)
    state = models.CharField(max_length=16, default="DRAFT")

    class Meta:
        indexes = [models.Index(fields=["receipt", "applied_at"], name="usage_receipt_time_idx")]
        constraints = [models.UniqueConstraint(fields=["evidence"], condition=Q(state="SUBMITTED"), name="one_submitted_claim_per_evidence"), constraint("claim_submit_shape", Q(state="DRAFT", submitted_at=None) | Q(
            state="SUBMITTED", evidence__isnull=False, applied_at__isnull=False, submitted_at__isnull=False,
            proposed_g__isnull=False, proposed_g__gt=0, applied_at__lte=F("submitted_at"),
        ))]


class UsageDecision(Event):
    claim = models.OneToOneField(UsageClaim, on_delete=P, related_name="outcome")
    decision = models.CharField(max_length=12)
    reason = models.TextField(blank=True)

    class Meta:
        constraints = [constraint("usage_decision_state", Q(decision__in=("VERIFY", "REJECT")))]


class Correction(Record):
    receipt = models.ForeignKey(Receipt, on_delete=P, null=True)
    usage_decision = models.ForeignKey(UsageDecision, on_delete=P, null=True)
    proposer = models.ForeignKey(Account, on_delete=P, related_name="+")
    decider = models.ForeignKey(Account, on_delete=P, null=True, related_name="+")
    evidence = models.ForeignKey(Evidence, on_delete=P)
    kind = models.CharField(max_length=24)
    target_version = models.PositiveBigIntegerField()
    original_g = models.PositiveBigIntegerField(null=True)
    revised_g = models.PositiveBigIntegerField(null=True)
    proposal_reason = models.TextField()
    created_at = models.DateTimeField(default=timezone.now)
    state = models.CharField(max_length=12, default="PENDING")
    decision_reason = models.TextField(blank=True)
    decided_at = models.DateTimeField(null=True, db_index=True)
    version = models.PositiveBigIntegerField(default=1)

    class Meta:
        constraints = [
            models.UniqueConstraint(fields=["receipt"], condition=Q(state="PENDING"), name="one_pending_receipt_correction"),
            models.UniqueConstraint(fields=["usage_decision"], condition=Q(state__in=("PENDING", "APPROVED")), name="one_live_usage_cancellation"),
            constraint("correction_state", Q(state__in=("PENDING", "APPROVED", "REJECTED"))),
            constraint("correction_target", Q(kind="REPLACE_RECEIPT", receipt__isnull=False, usage_decision=None,
                original_g__isnull=False, revised_g__isnull=False, revised_g__gt=0) |
                Q(kind="CANCEL_USAGE", receipt=None, usage_decision__isnull=False, original_g=None, revised_g=None)),
        ]


class Audit(Record):
    actor = models.ForeignKey(Account, on_delete=P, null=True)
    action = models.CharField(max_length=48)
    target_type = models.CharField(max_length=48, blank=True)
    target_ref = models.CharField(max_length=64, blank=True)
    result = models.CharField(max_length=16)
    occurred_at = models.DateTimeField(default=timezone.now, db_index=True)
    reason = models.CharField(max_length=240, blank=True)
    change_summary = models.JSONField(default=dict)
    correlation_id = models.UUIDField(default=uuid4)
    idempotency_key = models.UUIDField(null=True)
    request_digest = models.CharField(max_length=64, blank=True)
    response_status = models.PositiveSmallIntegerField(null=True)
    response_snapshot = models.JSONField(null=True)

    class Meta:
        indexes = [models.Index(fields=["target_type", "target_ref", "occurred_at"], name="audit_target_time_idx")]
        constraints = [models.UniqueConstraint(fields=["actor", "action", "idempotency_key"],
            condition=Q(result="SUCCESS", idempotency_key__isnull=False), name="one_success_per_actor_action_key")]


class CohortCost(Record):
    lot = models.ForeignKey(Lot, on_delete=P, related_name="costs")
    origin_ref = models.CharField(max_length=64)
    category = models.CharField(max_length=16)
    amount_idr = models.DecimalField(max_digits=20, decimal_places=2, validators=[MinValueValidator(0)])
    coverage_valid = models.BooleanField(default=False)
    posted_at = models.DateTimeField()

    class Meta:
        constraints = [
            models.UniqueConstraint(fields=["lot", "origin_ref"], name="one_cost_origin_per_lot"),
            constraint("cost_valid", Q(amount_idr__gte=0, category__in=("RECEIPT", "PROCESS", "QUALITY", "DISTRIBUTION"))),
        ]
