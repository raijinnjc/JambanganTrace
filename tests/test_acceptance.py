from concurrent.futures import ThreadPoolExecutor
from datetime import timedelta
from tempfile import TemporaryDirectory
from threading import Event
from time import monotonic, sleep
from uuid import uuid4

from django.db import close_old_connections, connection, connections, transaction
from django.test import Client, TransactionTestCase, override_settings
from django.utils import timezone

from jt.api import COMMANDS
from jt.downstream import current_amount, effective_used, reserved
from jt.fixtures import load_synthetic
from jt.models import (
    Account, Allocation, CohortCost, Correction, Evidence, Lot, Material,
    QualityProfile, Recipient, Shipment,
)
from jt.quality import candidate, final_state, release_gate, safety
from jt.reporting import report
from jt.transactions import REPORT_FENCE, advisory, commit, db_now
from jt.upstream import available
from jt.values import Problem

JAN = {"dari":"2026-01-01","sampai":"2026-02-01","cutoff":"2026-02-01T00:00:00+07:00"}
AFTER = {**JAN, "cutoff":"2026-02-03T00:00:00+07:00"}
TEST_PASSWORD = "test-only-generated-" + uuid4().hex


@override_settings(PASSWORD_HASHERS=["django.contrib.auth.hashers.MD5PasswordHasher"])
class AcceptanceTests(TransactionTestCase):
    def setUp(self):
        folder = TemporaryDirectory()
        self.addCleanup(folder.cleanup)
        from pathlib import Path
        override = override_settings(EVIDENCE_ROOT=Path(folder.name))
        override.enable()
        self.addCleanup(override.disable)
        load_synthetic(context="history", password=TEST_PASSWORD)
        self.actors = {row.alias:row for row in Account.objects.all()}

    def cmd(self, alias, action, target=None, data=None, key=None):
        operation, roles, created = COMMANDS[action]
        actor = self.actors[alias]
        target = str(target) if target else None
        data = data or {}
        return commit(actor, action, target, data, key or uuid4(), lambda: operation(actor,target,data),
                      expected_role=roles, created=created)[0]

    def client_for(self, alias):
        client = Client(enforce_csrf_checks=True)
        csrf = client.get("/api/v1/auth/csrf").json()["data"]["csrf"]
        response = client.post("/api/v1/auth/login", {"alias":alias,"password":TEST_PASSWORD},
                               content_type="application/json", HTTP_X_CSRFTOKEN=csrf)
        self.assertEqual(response.status_code,200, response.content)
        return client

    def lot(self, code):
        return Lot.objects.get(code=code)

    def ev(self, code):
        return str(Evidence.objects.get(activity_code=code).pk)

    def up(self, row=None, *, kind="EXTERNAL", value="100", parent=None, origin=""):
        now = (timezone.now() - timedelta(minutes=5)).isoformat()
        data={"record_kind":kind,"material_class":"MIXED" if kind=="EXTERNAL" else "SORTED_FOOD","path":"COMPOST",
              "inspection":"NO_VISIBLE","source_code":"DEMO-SRC" if kind=="EXTERNAL" else "",
              "weighed_at":now,"gross_kg":value,"tare_kg":"0","assessed_kg":value,"accepted_kg":value,"rejected_kg":"0",
              "origin_unknown_reason":origin}
        if parent:
            data["parent_id"]=str(parent.pk)
        return data

    def post(self, data):
        saved=self.cmd("TER","material.new",data=data)
        self.cmd("TER","material.post",saved["id"],{"expected_version":1})
        return Material.objects.get(pk=saved["id"])

    def draft_lot(self):
        return Lot.objects.get(pk=self.cmd("OLH","lot.new",data={"method":"Kompos konvensional"})["id"])

    def start_data(self,lot,*data):
        return {"expected_version":lot.version,"method":"Kompos konvensional","started_at":(timezone.now()-timedelta(minutes=1)).isoformat(),
                "allocations":[{"material_id":str(m.pk),"amount_kg":v} for m,v in data]}

    def renew_quality(self, lot, code="MUTU-04", value="3"):
        draft=self.cmd("MUT","assessment.new",lot.pk,{"expected_version":lot.version,
                       "profile_id":str(QualityProfile.objects.get().pk)})
        current=max(lot.ended_at, db_now()-timedelta(seconds=2)).isoformat()
        return self.cmd("MUT","assessment.edit",draft["id"],{
            "expected_version":1,"sampled_at":current,"tested_at":current,"lab_code":"LAB-DEMO",
            "numeric_value":value,"category_value":"Biru","numeric_method":"DEMO-A","numeric_unit":"tanpa satuan",
            "category_method":"DEMO-B","evidence_id":self.ev(code)})

    def decide_quality(self, draft, decision):
        staged=self.cmd("MUT","assessment.submit",draft["id"],{"expected_version":draft["version"]})
        return self.cmd("MUT","assessment.decide",draft["id"],{"expected_version":staged["version"],"decision":decision,"reason":"Demo"})

    def release(self,lot,decision="APPROVE"):
        lot.refresh_from_db()
        req=self.cmd("OLH","release.request",lot.pk,{"expected_version":lot.version,"reason":"Bukti demo"})
        return self.cmd("LEP","release.decide",req["id"],{"expected_version":1,"decision":decision,"reason":"Demo"})

    def shipment(self,code="K02"):
        return Shipment.objects.get(code=code)

    def test_explore_and_spatial_disclosure(self):
        anonymous = Client()
        for route in ("/", "/explore/", "/explore/map/", "/explore/journey/"):
            self.assertEqual(anonymous.get(route).status_code, 200)
        path = f"/api/v1/lots/{self.lot('L01').pk}/spatial"
        self.assertEqual(anonymous.get(path).status_code, 401)
        admin = self.client_for("ADM").get(path, JAN).json()["data"]
        self.assertEqual([node["kind"] for node in admin["nodes"]], ["process"])
        process = self.client_for("OLH").get(path, JAN).json()["data"]
        source = [node for node in process["nodes"] if node["kind"] == "source"]
        self.assertEqual(sum(node["location"] is None for node in source), 1)
        self.assertNotIn("shipment", [node["kind"] for node in process["nodes"]])
        client = self.client_for("LEP")
        full = client.get(path, JAN).json()["data"]
        self.assertEqual(sum(node["grams"] for node in full["nodes"] if node["status"] == "Terverifikasi"), 50000)
        self.assertNotIn("evidence", str(full).lower())
        earlier = client.get(path, {**JAN, "cutoff":"2026-01-09T00:00:00+07:00"}).json()["data"]
        self.assertFalse(any(node["kind"] in ("shipment", "receipt", "use") for node in earlier["nodes"]))

    def test_AC01_authentication_csrf_logout_and_deactivation(self):
        browser=self.client_for("ADM")
        self.assertEqual(browser.get("/api/v1/auth/me").json()["data"]["alias"],"ADM")
        self.assertEqual(browser.post("/api/v1/auth/logout").status_code,403)
        csrf=browser.get("/api/v1/auth/csrf").json()["data"]["csrf"]
        self.assertEqual(browser.post("/api/v1/auth/logout",HTTP_X_CSRFTOKEN=csrf).status_code,204)
        self.assertEqual(browser.get("/api/v1/lots").status_code,401)
        browser=self.client_for("ADM")
        Account.objects.filter(alias="ADM").update(is_active=False)
        self.assertEqual(browser.get("/api/v1/auth/me").status_code,401)

    def test_workspace_routes_require_login_and_show_role_navigation(self):
        self.assertRedirects(Client().get("/material/"), "/masuk/")
        ter = self.client_for("TER")
        self.assertContains(ter.get("/material/"), 'href="/material/"')
        self.assertNotContains(ter.get("/lot/"), 'href="/distribusi/"')
        verifier = self.client_for("VER B")
        self.assertContains(verifier.get("/distribusi/"), "VER B")
        self.assertNotContains(verifier.get("/distribusi/"), 'href="/material/"')
        self.assertEqual(verifier.get("/api/v1/materials").status_code, 403)
        self.assertRedirects(verifier.get("/masuk/"), "/ringkasan/")

    def test_AC02_external_and_internal_are_separate(self):
        parent=self.post(self.up(value="180"))
        fraction=self.post({**self.up(kind="INTERNAL",value="100",parent=parent),"gross_kg":"110","tare_kg":"10"})
        self.assertEqual(fraction.gross_g-fraction.tare_g,100000)
        today=timezone.localdate()
        cards=report({"dari":today.isoformat(),"sampai":(today+timedelta(days=1)).isoformat()})["cards"]
        self.assertEqual((cards["external_g"],cards["internal_g"]),(180000,100000))

    def test_AC03_invalid_weighing_and_unknown_parent(self):
        for fields in ({"gross_kg":"-1"},{"gross_kg":"2","tare_kg":"3"},
                       {"accepted_kg":"101"},{"origin_unknown_reason":"","record_kind":"INTERNAL","material_class":"SORTED_FOOD"}):
            with self.subTest(fields=fields),self.assertRaises(Problem):
                self.post({**self.up(),**fields})
        p=self.post(self.up(value="80"))
        with self.assertRaises(Problem):
            self.post(self.up(kind="INTERNAL",value="81",parent=p))
        self.assertIsNone(self.post(self.up(kind="INTERNAL",origin="Belum diketahui")).parent_id)

    def test_AC04_multi_allocation_and_locked_after_start(self):
        first=self.post(self.up(kind="INTERNAL",origin="Demo"))
        second=self.post(self.up(kind="INTERNAL",value="60",origin="Demo"))
        l=self.draft_lot()
        data=self.start_data(l,(first,"100"),(second,"60"))
        self.assertEqual(self.cmd("OLH","lot.start",l.pk,data)["input_g"],160000)
        self.assertEqual(available(first),0)
        with self.assertRaises(Problem):
            self.cmd("OLH","lot.start",l.pk,{**data,"expected_version":2})
        for fields in (self.up(),{**self.up(kind="INTERNAL",origin="Demo"),"path":"BSFL"}):
            m=self.post(fields)
            draft=self.draft_lot()
            with self.assertRaises(Problem):
                self.cmd("OLH","lot.start",draft.pk,self.start_data(draft,(m,"1")))

    def race(self, parent_lock, first, second):
        barrier, release = Event(), Event()
        worker_pid=[]
        def hold_and_commit():
            close_old_connections()
            try:
                with transaction.atomic():
                    advisory(REPORT_FENCE,shared=True)
                    parent_lock()
                    barrier.set()
                    if not release.wait(8):
                        raise TimeoutError("No overlapping transaction.")
                    return first()
            finally:
                connections["default"].close()

        def contender():
            close_old_connections()
            try:
                if not barrier.wait(8): raise TimeoutError("Holder missing.")
                with connection.cursor() as cur:
                    cur.execute("SELECT pg_backend_pid()")
                    worker_pid.append(cur.fetchone()[0])
                try:
                    return second()
                except Problem as exc:
                    return exc.code
            finally:
                connections["default"].close()

        with ThreadPoolExecutor(max_workers=2) as pool:
            a,b=pool.submit(hold_and_commit),pool.submit(contender)
            blocked=False
            until=monotonic()+6
            try:
                while monotonic()<until and not b.done():
                    if worker_pid:
                        with connection.cursor() as cur:
                            cur.execute("SELECT wait_event_type FROM pg_stat_activity WHERE pid=%s",[worker_pid[0]])
                            row=cur.fetchone()
                        if row and row[0]=="Lock":
                            blocked=True
                            break
                    sleep(.02)
            finally:
                release.set()
            self.assertTrue(blocked,"PostgreSQL did not report an overlapping lock wait.")
            return a.result(8),b.result(8)

    def test_AC05_concurrent_allocation(self):
        material=self.post(self.up(kind="INTERNAL",origin="Demo"))
        l1,l2=self.draft_lot(),self.draft_lot()
        first,second=self.start_data(l1,(material,"70")),self.start_data(l2,(material,"70"))
        result,error=self.race(lambda:Material.objects.select_for_update().get(pk=material.pk),
            lambda:self.cmd("OLH","lot.start",l1.pk,first),lambda:self.cmd("OLH","lot.start",l2.pk,second))
        self.assertEqual((result["input_g"],error,available(material)),(70000,"BALANCE_CHANGED",30000))
        self.assertFalse(Allocation.objects.filter(lot=l2).exists())

    def test_AC06_signed_balance_and_closed_immutability(self):
        pending=self.lot("L04")
        self.assertEqual(self.cmd("OLH","lot.close",pending.pk,{"expected_version":1,"ended_at":timezone.now().isoformat(),"reason":"Uji"})["gap_g"],25000)
        self.cmd("OLH","lot.outputs",pending.pk,{"expected_version":2,"compost_kg":"81","residue_kg":"20","additive_kg":"0",
          "other_output_kg":"0","measured_loss_kg":"0","reason":"Uji negatif","revision_evidence_id":self.ev("NERACA-05")})
        result=self.cmd("OLH","lot.close",pending.pk,{"expected_version":3,"ended_at":timezone.now().isoformat(),"reason":"Uji"})
        self.assertEqual((result["gap_g"],result["status"]),(-1000,"RECONCILIATION_PENDING"))
        with self.assertRaises(Problem):
            self.cmd("OLH","lot.outputs",self.lot("L01").pk,{"expected_version":1})

    def test_AC07_reconcile_to_zero_then_require_assessment(self):
        l=self.lot("L04")
        with self.assertRaises(Problem):
            self.release(l)
        self.cmd("OLH","lot.outputs",l.pk,{"expected_version":1,"compost_kg":"55","residue_kg":"20","additive_kg":"0",
          "other_output_kg":"0","measured_loss_kg":"25","measured_loss_detail":"Timbang demo","reason":"Revisi",
          "loss_evidence_id":self.ev("NERACA-05"),"revision_evidence_id":self.ev("NERACA-06")})
        self.assertEqual(self.cmd("OLH","lot.close",l.pk,{"expected_version":2,"ended_at":timezone.now().isoformat()})["status"],"FINISHED")
        with self.assertRaises(Problem):
            self.release(l)

    def test_AC08_profile_criteria_and_incomplete_evidence(self):
        l=self.lot("L01")
        draft=self.renew_quality(l,value="5")
        staged=self.cmd("MUT","assessment.submit",draft["id"],{"expected_version":draft["version"]})
        with self.assertRaises(Problem):
            self.cmd("MUT","assessment.decide",draft["id"],{"expected_version":staged["version"],"decision":"PASS","reason":"Demo"})
        self.cmd("MUT","assessment.decide",draft["id"],{"expected_version":staged["version"],"decision":"FAIL","reason":"Demo"})
        l02=self.lot("L02")
        with self.assertRaises(Problem):
            self.cmd("MUT","assessment.submit",l02.assessments.get().pk,{"expected_version":1})
        browser=self.client_for("MUT")
        positive=self.lot("L05").assessments.get()
        self.assertIn("BUKAN SERTIFIKASI MUTU",browser.get(f"/api/v1/assessments/{positive.pk}").json()["data"]["label_demo"])

    def test_AC09_release_requires_role_and_valid_quality(self):
        l=self.lot("L02")
        req=self.cmd("OLH","release.request",l.pk,{"expected_version":l.version,"reason":"Demo"})
        data={"expected_version":1,"decision":"APPROVE","reason":"Demo"}
        for alias,code in (("OLH","FORBIDDEN"),("LEP","RELEASE_BLOCKED")):
            with self.assertRaises(Problem) as cause:
                self.cmd(alias,"release.decide",req["id"],data)
            self.assertEqual(cause.exception.code,code)

    def test_AC10_renewal_does_not_duplicate_capacity(self):
        l=self.lot("L01")
        draft=self.renew_quality(l)
        self.assertEqual(candidate(l).version_no,1)
        result=self.decide_quality(draft,"PASS")
        self.assertEqual(result["state"],"PASS")
        self.assertEqual(release_gate(l,db_now())["eligible_g"],0)
        self.release(l)
        self.assertEqual(release_gate(l,db_now())["capacity_g"],80000)
        self.assertEqual(release_gate(l,db_now())["eligible_g"],10000)
        self.assertEqual(self.shipment("K01").release_decision.assessment.version_no,1)

    def test_AC11_expiry_keeps_old_shipment_usable(self):
        k=self.shipment()
        self.assertEqual(final_state(candidate(k.lot),db_now()),"EXPIRED")
        r=self.cmd("DIS","receipt.post",k.pk,{"expected_version":k.version,"received_at":timezone.now().isoformat(),
             "amount_kg":"1","evidence_id":self.ev("TERIMA-05")})
        self.assertEqual(r["received_g"],7000)

    def test_AC12_safety_is_not_cleared_by_reopen_and_recall_terminal(self):
        l=self.lot("L03")
        self.cmd("LEP","lot.control",l.pk,{"expected_version":1,"kind":"HOLD","reason":"Demo","evidence_id":self.ev("KONTROL-01")})
        self.cmd("LEP","lot.control",l.pk,{"expected_version":2,"kind":"REOPEN","reason":"Demo","evidence_id":self.ev("KONTROL-02")})
        self.assertEqual(safety(l),"HOLD")
        self.cmd("LEP","lot.control",l.pk,{"expected_version":3,"kind":"RECALL","reason":"Demo","evidence_id":self.ev("KONTROL-03")})
        with self.assertRaises(Problem):
            self.cmd("LEP","lot.control",l.pk,{"expected_version":4,"kind":"REOPEN","reason":"Demo","evidence_id":self.ev("KONTROL-04")})
        self.assertEqual(safety(l),"RECALL")

    def ship_payload(self,l,which="KIRIM-04"):
        return {"lot_id":str(l.pk),"expected_version":l.version,"recipient_id":str(Recipient.objects.first().pk),
                "amount_kg":"8","destination_code":"DEMO","evidence_id":self.ev(which)}

    def test_AC13_concurrent_shipments_and_idempotent_replay(self):
        l=self.lot("L01"); self.decide_quality(self.renew_quality(l),"PASS"); self.release(l); l.refresh_from_db()
        first,second=self.ship_payload(l),self.ship_payload(l,"KIRIM-05")
        key=uuid4()
        good,bad=self.race(lambda:Lot.objects.select_for_update().get(pk=l.pk),
            lambda:self.cmd("DIS","shipment.post",data=first,key=key),lambda:self.cmd("DIS","shipment.post",data=second))
        self.assertIn(bad,("VERSION_CHANGED","BALANCE_CHANGED"))
        self.assertEqual(good,self.cmd("DIS","shipment.post",data=first,key=key))
        self.assertEqual(release_gate(l,db_now())["stock_g"],2000)
        with self.assertRaises(Problem):
            self.cmd("DIS","shipment.post",data=second,key=key)

    def test_AC14_terminal_partial_receipt(self):
        k=self.shipment()
        with self.assertRaises(Problem):
            self.cmd("DIS","receipt.post",k.pk,{"expected_version":1,"amount_kg":"5","received_at":timezone.now().isoformat(),"evidence_id":self.ev("TERIMA-05")})
        close={"expected_version":1,"reason":"Demo","evidence_id":self.ev("SELISIH-01")}
        with self.assertRaises(Problem):self.cmd("DIS","shipment.close",k.pk,close)
        self.assertEqual(self.cmd("LEP","shipment.close",k.pk,close)["closed_g"],4000)
        with self.assertRaises(Problem):
            self.cmd("DIS","receipt.post",k.pk,{"expected_version":2})

    def new_claim(self, r, kg_value, evidence_code=None, alias="VER A"):
        data={"expected_version":r.version,"amount_kg":kg_value,"applied_at":timezone.now().isoformat(),
              "area_code":"PETAK-DEMO","use_note":"Demo"}
        if evidence_code:data["evidence_id"]=self.ev(evidence_code)
        return self.cmd(alias,"claim.new",r.pk,data)["id"]

    def test_AC15_independent_claim_review_and_duplicate_evidence(self):
        r=self.shipment().receipts.get()
        claim=self.new_claim(r,"5","APLIKASI-05")
        self.cmd("VER A","claim.submit",claim,{"expected_version":1,"expected_receipt_version":1})
        with self.assertRaises(Problem):self.cmd("VER A","claim.decide",claim,{"expected_version":2,"decision":"VERIFY"})
        self.assertEqual(self.cmd("VER B","claim.decide",claim,{"expected_version":2,"decision":"VERIFY"})["verified_g"],5000)
        duplicate=self.new_claim(self.shipment("K01").receipts.order_by("received_at").first(),"1","APLIKASI-05")
        with self.assertRaises(Problem):self.cmd("VER A","claim.submit",duplicate,{"expected_version":1,"expected_receipt_version":1})

    def test_AC16_concurrent_claim_reservation_and_rejection(self):
        r=self.shipment().receipts.get()
        self.assertEqual(reserved(r),0)
        a=self.new_claim(r,"4","APLIKASI-05");b=self.new_claim(r,"4","APLIKASI-06")
        data={"expected_version":1,"expected_receipt_version":1}
        _,error=self.race(lambda:Lot.objects.select_for_update().get(pk=r.shipment.lot_id),
            lambda:self.cmd("VER A","claim.submit",a,data),lambda:self.cmd("VER A","claim.submit",b,data))
        self.assertEqual(error,"BALANCE_CHANGED")
        self.assertEqual(reserved(r),4000)
        self.cmd("VER B","claim.decide",a,{"expected_version":2,"decision":"REJECT","reason":"Demo"})
        self.assertEqual((reserved(r),effective_used(r)),(0,0))

    def test_AC17_correction_retains_original_quantity(self):
        r=self.shipment("K01").receipts.order_by("received_at").first()
        for amount,decision in [("34","REJECT"),("38","APPROVE")]:
            c=self.cmd("DIS","correction.new",data={"kind":"REPLACE_RECEIPT","target_id":str(r.pk),"target_version":1,
                     "revised_kg":amount,"reason":"Demo","evidence_id":self.ev("KOREKSI-01")})
            args={"expected_version":1,"decision":"APPROVE","reason":"Demo"}
            if decision=="REJECT":
                with self.assertRaises(Problem):self.cmd("LEP","correction.decide",c["id"],args)
                args["decision"]="REJECT"
            self.cmd("LEP","correction.decide",c["id"],args)
        self.assertEqual((r.amount_original_g,current_amount(r),effective_used(r)),(40000,38000,35000))

    def test_AC18_receipt_correction_snapshot(self):
        r=self.shipment("K01").receipts.order_by("received_at").first()
        at=timezone.datetime.fromisoformat("2026-02-02T12:00:00+07:00")
        Correction.objects.create(kind="REPLACE_RECEIPT",receipt=r,original_g=40000,revised_g=38000,state="APPROVED",
             proposer=self.actors["DIS"],decider=self.actors["LEP"],evidence=Evidence.objects.get(activity_code="KOREKSI-01"),
             target_version=1,created_at=at,decided_at=at,proposal_reason="Demo")
        self.assertEqual(report(JAN)["kpis"][5]["value"],"78.95%")
        self.assertEqual(report(AFTER)["kpis"][5]["value"],"81.08%")

    def test_AC18_utilization_cancellation_snapshot(self):
        from jt.models import UsageDecision
        use=UsageDecision.objects.get(claim__code="P02")
        at=timezone.datetime.fromisoformat("2026-02-02T12:00:00+07:00")
        Correction.objects.create(kind="CANCEL_USAGE",usage_decision=use,state="APPROVED",
            proposer=self.actors["VER A"],decider=self.actors["LEP"],evidence=Evidence.objects.get(activity_code="KOREKSI-01"),
            target_version=1,created_at=at,decided_at=at,proposal_reason="Demo")
        self.assertEqual(report(JAN)["kpis"][5]["value"],"78.95%")
        self.assertEqual(report(AFTER)["kpis"][5]["value"],"59.21%")

    def test_AC19_timeline_visible_and_private_evidence_forbidden(self):
        browser=self.client_for("ADM")
        l=self.lot("L05")
        data=browser.get(f"/api/v1/lots/{l.pk}/timeline").json()["data"]
        self.assertIn("Pemakaian diverifikasi",[event["label"] for event in data])
        self.assertEqual({event["stage"] for event in data},
                         {"material", "process", "quality", "release", "distribution", "utilization"})
        a=l.assessments.get()
        forbid=f"/api/v1/evidence/{a.evidence_id}/download?context_type=ASSESSMENT&context_id={a.pk}"
        self.assertEqual(browser.get(forbid).status_code,403)

    def test_AC20_reporting_oracle(self):
        snapshot=report(JAN)
        self.assertEqual(list(snapshot["cards"].values()),[415000,380000,140000,90000,80000,76000,60000,37000])
        self.assertEqual([x["value"] for x in snapshot["kpis"]],
            ["75.00%","25.00%","75.00%","66.67%","88.89%","78.95%","13.21%","Data belum tersedia"])
        self.assertEqual(report({**JAN,"lot":str(self.lot("L05").pk)})["kpis"][1]["value"],"100.00%")

    def test_AC21_cost_missing_partial_and_zero(self):
        self.assertEqual(report(JAN)["kpis"][7]["value"],"Data belum tersedia")
        l=self.lot("L02")
        for i,kind in enumerate(("RECEIPT","PROCESS","QUALITY","DISTRIBUTION"),1):
            CohortCost.objects.create(lot=l,origin_ref=f"TEST-{i}",category=kind,amount_idr=0,coverage_valid=True,posted_at=l.posted_at)
        self.assertEqual(report(JAN)["kpis"][7]["value"],"Data biaya belum lengkap")
        self.assertEqual(report({**JAN,"lot":str(l.pk)})["kpis"][7]["value"],"N/A")

    def test_AC22_scoped_file_access_and_no_upload(self):
        b=self.client_for("MUT")
        a=self.lot("L01").assessments.get()
        url=f"/api/v1/evidence/{a.evidence_id}/download?context_type=ASSESSMENT&context_id={a.pk}"
        response=b.get(url)
        self.assertEqual(response.status_code,200)
        self.assertIn("DATA SINTETIS",b"".join(response.streaming_content).decode())
        self.assertEqual(b.get(url.replace(str(a.pk),str(self.lot("L05").assessments.get().pk))).status_code,404)
        self.assertEqual(b.post("/api/v1/evidence/upload").status_code,404)

    def test_AC23_seed_is_deterministic_and_refuses_existing_data(self):
        from jt.fixtures import tagged
        self.assertEqual(self.lot("L01").pk,tagged("history/lot/L01"))
        with self.assertRaises(ValueError):load_synthetic(context="history",password=TEST_PASSWORD)
        self.assertEqual(Lot.objects.count(),5)

    def test_AC24_pagination_stable_on_300_rows(self):
        Material.objects.bulk_create([Material(actor=self.actors["TER"],code=f"TEST-{i:03}") for i in range(300)])
        b=self.client_for("TER")
        one=b.get("/api/v1/materials?page=1").json()["data"]
        two=b.get("/api/v1/materials?page=2").json()["data"]
        self.assertEqual(len(one["items"]),25)
        self.assertEqual(one,b.get("/api/v1/materials?page=1").json()["data"])
        self.assertFalse({r["id"] for r in one["items"]}&{r["id"] for r in two["items"]})

    def test_OD01_revocation_changes_prospective_eligibility_and_KPI_C(self):
        l=self.lot("L01")
        item=l.assessments.get().evidence
        at=timezone.datetime.fromisoformat("2026-02-02T12:00:00+07:00")
        Evidence.objects.filter(pk=item.pk).update(revoked_at=at)
        self.assertEqual(report(JAN)["kpis"][2]["value"],"75.00%")
        self.assertEqual(report(AFTER)["kpis"][2]["value"],"50.00%")
        self.assertEqual(report(AFTER)["kpis"][3]["value"],"66.67%")
        self.assertEqual(report(AFTER)["kpis"][5]["value"],"78.95%")
        self.assertEqual(release_gate(l,at-timedelta(seconds=1))["eligible_g"],10000)
        self.assertEqual(release_gate(l,at)["eligible_g"],0)
        self.assertEqual(final_state(candidate(l),at),"REVOKED")
        self.assertEqual(safety(l),"")

    def test_OD03_session_idle_and_absolute_lifetime(self):
        for field,hours in (("jt_activity",.6),("jt_started",8.1)):
            browser=self.client_for("ADM")
            session=browser.session
            session[field]=(timezone.now()-timedelta(hours=hours)).timestamp()
            session.save()
            self.assertEqual(browser.get("/api/v1/auth/me").status_code,401)

    def test_full_chain_persists_across_database_reconnection(self):
        parent=self.post(self.up(value="120"))
        material=self.post(self.up(kind="INTERNAL",value="100",parent=parent))
        l=self.draft_lot()
        self.cmd("OLH","lot.start",l.pk,self.start_data(l,(material,"100")))
        self.cmd("OLH","lot.outputs",l.pk,{"expected_version":2,"compost_kg":"70","residue_kg":"10",
            "additive_kg":"0","other_output_kg":"0","measured_loss_kg":"20","measured_loss_detail":"Uji sintetis",
            "loss_evidence_id":self.ev("NERACA-06")})
        self.cmd("OLH","lot.close",l.pk,{"expected_version":3,"ended_at":timezone.now().isoformat()})
        l.refresh_from_db()
        self.decide_quality(self.renew_quality(l),"PASS")
        self.release(l)
        l.refresh_from_db()
        sent=self.cmd("DIS","shipment.post",data=self.ship_payload(l))
        received=self.cmd("DIS","receipt.post",sent["id"],{"expected_version":1,"amount_kg":"8",
            "received_at":timezone.now().isoformat(),"evidence_id":self.ev("TERIMA-05")})
        from jt.models import Receipt
        r=Receipt.objects.get(pk=received["id"])
        claim=self.new_claim(r,"7","APLIKASI-05")
        self.cmd("VER A","claim.submit",claim,{"expected_version":1,"expected_receipt_version":1})
        self.cmd("VER B","claim.decide",claim,{"expected_version":2,"decision":"VERIFY"})
        connection.close()
        self.assertEqual(effective_used(Receipt.objects.get(pk=received["id"])),7000)
        self.assertEqual(release_gate(self.lot(l.code),db_now())["stock_g"],62000)
        browser = self.client_for("VER B")
        trace = browser.get(f"/api/v1/lots/{l.pk}/timeline").json()["data"]
        self.assertEqual([x["stage"] for x in trace if x["label"] == "Pemakaian diverifikasi"], ["utilization"])
        day = timezone.localtime(l.started_at).date()
        summary = browser.get("/api/v1/dashboard", {
            "dari": day.isoformat(), "sampai": (day + timedelta(days=2)).isoformat(), "lot": str(l.pk),
        }).json()["data"]
        recap = summary["recap"]["items"][0]
        self.assertEqual((recap["dispatched_g"], recap["received_g"], recap["used_g"]), (8000, 8000, 7000))
