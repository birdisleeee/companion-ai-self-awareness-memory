"""Synthetic adapter tests: real Node stores, no model or message transport."""
import contextvars
import importlib.util
import json
import queue
from pathlib import Path
import subprocess
import sys
import tempfile
import threading
import time
import types
import unittest

ROOT = Path(__file__).resolve().parents[2]
SPEC = importlib.util.spec_from_file_location("synthetic_companion_plugin", ROOT / "integrations/hermes/__init__.py", submodule_search_locations=[str(ROOT / "integrations/hermes")])
PLUGIN = importlib.util.module_from_spec(SPEC)
sys.modules[SPEC.name] = PLUGIN
SPEC.loader.exec_module(PLUGIN)
from synthetic_companion_plugin.journal import Journal, source_id
from synthetic_companion_plugin.runtime import Runtime, Bridge

AT = "2031-02-03T12:00:00.000Z"


def spawn(target, *, name):
    context = contextvars.copy_context()
    return threading.Thread(target=lambda: context.run(target), name=name, daemon=True)


class SyntheticLlm:
    def __init__(self):
        self.calls = []

    def complete_structured(self, **kwargs):
        self.calls.append(kwargs)
        payload = json.loads(kwargs["input"][0]["text"])
        data = payload["data"]
        task = kwargs["purpose"].split(".")[-1]
        if task == "extract":
            result = [{"category": "knowledge", "text": e["text"], "sourceRefs": [e["id"]], "epistemicStatus": "reported" if e["role"] == "user" else "subjective"} for e in data["events"]]
        elif task == "archive":
            result = [{"id": "synthetic-" + e["id"], "category": "knowledge" if e["role"] == "user" else "experience",
                       "text": e["text"] if e["role"] == "user" else "## 发生了什么\n合成标签讨论。\n\n## 我的感受\n" + e["text"] + "\n\n## 我需要记住的\n合成测试保留讨论。",
                       "sourceRefs": [e["id"]], "epistemicStatus": "reported" if e["role"] == "user" else "subjective",
                       **({"profile_review": True} if e["role"] == "assistant" else {}),
                       "candidateIds": [c["id"] for c in data["candidates"] if e["id"] in c["sourceRefs"]]} for e in data["events"]]
        elif task == "integrate":
            result = {"links": []}
        else:
            result = {"claims": [{"id": "synthetic-lesson", "kind": "lesson", "nature": "inference", "text": "Synthetic source-backed tentative lesson.",
                                  "memoryIds": [m["id"] for m in data["memories"]],
                                  "sourceRefs": sorted({ref for m in data["memories"] for ref in m["sourceRefs"]})}]}
        return types.SimpleNamespace(parsed={"result": result}, text=json.dumps({"result": result}))


class SyntheticContext:
    def __init__(self, **settings):
        self.settings = {"auto_maintenance": False, **settings}
        self.llm = SyntheticLlm()

    def get_config(self, key, default=None):
        return self.settings.get(key, default)


class PluginTests(unittest.TestCase):
    def setUp(self):
        self.temporary = tempfile.TemporaryDirectory(prefix="synthetic-hermes-plugin-")
        self.home = Path(self.temporary.name)
        self.runtimes = []

    def tearDown(self):
        for runtime in self.runtimes:
            runtime.close()
        self.temporary.cleanup()

    def runtime(self, home=None, ctx=None):
        item = Runtime(home or self.home, ctx or SyntheticContext(), spawn)
        self.runtimes.append(item)
        return item

    def record_pair(self, runtime, suffix="one", marker="synthetic-alpha"):
        runtime.journal.start("synthetic-session", "synthetic-turn-" + suffix, "合成演示：标本盒标签是蓝色。 " + marker, AT)
        runtime.journal.finish("synthetic-session", "synthetic-turn-" + suffix, "合成演示：我想记下这次标签讨论。 " + marker, AT)
        runtime.flush()

    def test_journal_replay_and_real_repeated_text_have_distinct_identities(self):
        journal = Journal(self.home)
        journal.start("synthetic-session", "synthetic-turn", "Synthetic identical text", AT)
        journal.start("synthetic-session", "synthetic-turn", "Synthetic identical text", AT)
        self.assertEqual(journal.pending_count(), 1)
        journal.start("synthetic-session", "synthetic-turn-next", "Synthetic identical text", AT)
        self.assertEqual(Journal(self.home).pending_count(), 2)
        with self.assertRaisesRegex(ValueError, "CONFLICT"):
            journal.start("synthetic-session", "synthetic-turn", "Synthetic different text", AT)

    def test_unknown_completion_does_not_create_a_new_source_or_actor(self):
        journal = Journal(self.home)
        self.assertFalse(journal.finish("synthetic-unseen", "synthetic-turn", "Synthetic output", AT))
        self.assertFalse(journal.start("synthetic-session", "synthetic-turn", [{"type": "image"}], AT))
        self.assertEqual(journal.pending_count(), 0)
        with self.assertRaisesRegex(ValueError, "HOST_TURN_ID_REQUIRED"):
            journal.start("synthetic-session", "", "Synthetic text", AT)

    def test_source_budget_rolls_back_without_a_partial_turn(self):
        journal = Journal(self.home)
        with self.assertRaisesRegex(ValueError, "BUDGET"):
            journal.start("synthetic-session", "synthetic-turn", "a" * 40001, AT)
        self.assertFalse(journal.finish("synthetic-session", "synthetic-turn", "Synthetic output", AT))

    def test_first_connect_and_restart_reuse_empty_identity(self):
        first = self.runtime()
        identity = first.status()["core"]["agentId"]
        first.close()
        again = self.runtime()
        self.assertEqual(again.status()["core"]["agentId"], identity)
        self.assertEqual(again.status()["core"]["selfProfile"], "empty")

    def test_host_runner_drives_all_four_stages_and_private_sources_load_back(self):
        ctx = SyntheticContext()
        item = self.runtime(ctx=ctx)
        (self.home / "SOUL.md").write_text("Synthetic existing-host identity rule.", encoding="utf-8")
        self.record_pair(item)
        result = item.maintain(at=AT)
        self.assertEqual(result["selfProfile"]["status"], "complete")
        self.assertEqual([call["purpose"] for call in ctx.llm.calls], ["companion-memory." + task for task in ["extract", "archive", "integrate", "self_profile"]])
        self.assertTrue(all("MIND" in call["system_prompt"] for call in ctx.llm.calls))
        self.assertTrue(all("synthetic-alpha" not in call["system_prompt"] for call in ctx.llm.calls))
        self.assertTrue(all("Synthetic existing-host identity rule" in call["system_prompt"] for call in ctx.llm.calls))
        recall = item.recall("标本盒")
        self.assertIn("synthetic-alpha", recall)
        self.assertIn("Synthetic source-backed tentative lesson", recall)
        source = item._bridge().call("source", {"id": source_id("synthetic-session", "synthetic-turn-one", "user")})
        self.assertIn("蓝色", source["text"])
        item.close()
        restarted = self.runtime(ctx=SyntheticContext())
        self.assertIn("synthetic-alpha", restarted.recall("标本盒"))
        self.assertEqual(restarted.status()["core"]["selfProfile"], "current")

    def test_direct_profile_and_recent_moments_survive_session_change_without_synthesis(self):
        class Author(SyntheticLlm):
            def complete_structured(self, **kwargs):
                answer = super().complete_structured(**kwargs)
                if kwargs["purpose"].endswith(".archive"):
                    for row in answer.parsed["result"]:
                        if row.pop("profile_review", False):
                            row["profile_write"] = {"text": "Synthetic personal reflection. " * 40, "brief": "Synthetic full note available."}
                return answer
        ctx = SyntheticContext()
        ctx.llm = Author()
        item = self.runtime(ctx=ctx)
        self.record_pair(item)
        self.assertEqual(item.maintain(at=AT)["selfProfile"]["version"], 1)
        self.assertEqual(len(ctx.llm.calls), 3)
        item.close()
        again = self.runtime()
        data = json.loads(again.recall("synthetic unrelated query").split("\n", 1)[1].rsplit("\n", 1)[0])
        claim = data["selfProfile"]["claims"][0]
        self.assertTrue(claim["abridged"])
        self.assertEqual(claim["text"], "Synthetic full note available.")
        full = again._bridge().call("browse", {"collection": "profile", "id": claim["id"]})
        self.assertIn("Synthetic personal reflection", full["record"]["text"])
        moment = again._bridge().call("browse", {"collection": "moments", "id": data["recentMoments"][0]["id"]})
        self.assertEqual(moment["record"]["sourceRefs"], claim["sourceRefs"])

    def test_two_profile_homes_never_share_history_or_identity(self):
        a, b = self.runtime(self.home / "a"), self.runtime(self.home / "b")
        self.record_pair(a, marker="synthetic-private-alpha")
        self.record_pair(b, marker="synthetic-private-beta")
        a.maintain(at=AT)
        b.maintain(at=AT)
        self.assertNotEqual(a.status()["core"]["agentId"], b.status()["core"]["agentId"])
        self.assertNotIn("synthetic-private-beta", a.recall("标本盒"))
        self.assertNotIn("synthetic-private-alpha", b.recall("标本盒"))

    def test_own_diary_is_read_back_without_a_matching_query_or_profile_claim(self):
        class SelfLlm(SyntheticLlm):
            def complete_structured(self, **kwargs):
                answer = super().complete_structured(**kwargs)
                task = kwargs["purpose"].split(".")[-1]
                if task == "archive":
                    for item in answer.parsed["result"]:
                        item["category"] = "reflection"
                        item["selfKind"] = "stance"
                elif task == "self_profile":
                    answer.parsed["result"] = {"claims": []}
                return answer
        ctx = SyntheticContext()
        ctx.llm = SelfLlm()
        item = self.runtime(ctx=ctx)
        item._bridge().call("record_own", {"events": [{"id": "synthetic-own-diary", "sessionId": "synthetic-own-session", "at": AT,
            "kind": "diary", "reference": "synthetic-diary-file", "text": "Synthetic own diary: I chose to compare two paper samples; this is a tentative stance."}]})
        self.assertEqual(item.maintain(at=AT)["archive"]["status"], "complete")
        recall = item.recall("synthetic unmatched query")
        self.assertIn("Synthetic own diary", recall)
        data = json.loads(recall.split("\n", 1)[1].rsplit("\n", 1)[0])
        self.assertEqual(data["selfProfile"]["claims"], [])
        self.assertEqual(data["selfMemory"]["sources"][0]["origin"]["kind"], "diary")
        self.assertEqual(data["selfMemory"]["records"][0]["self"]["authorRef"], data["entityRef"])
        item.max_chars = 900
        bounded = item.recall("synthetic unmatched query")
        if bounded:
            bounded_data = json.loads(bounded.split("\n", 1)[1].rsplit("\n", 1)[0])
            self.assertEqual(bounded_data["selfMemory"]["coverage"], "budget_limited_records")
            self.assertEqual(bounded_data["selfMemory"]["records"], [])
            self.assertEqual(bounded_data["selfMemory"]["sources"], [])

    def test_delivery_ack_interruption_replays_original_source_without_duplication(self):
        item = self.runtime()
        item.journal.start("synthetic-session", "synthetic-turn", "Synthetic durable source", AT)
        acknowledge = item.journal.acknowledge
        item.journal.acknowledge = lambda ids: (_ for _ in ()).throw(RuntimeError("Synthetic ack interruption"))
        with self.assertRaisesRegex(RuntimeError, "ack interruption"):
            item.flush()
        item.journal.acknowledge = acknowledge
        self.assertEqual(item.journal.pending_count(), 1)
        item.flush()
        events = item._bridge().call("context")["memoryData"]["recentEvents"]
        self.assertEqual(len(events), 1)
        self.assertEqual(item.journal.pending_count(), 0)

    def test_pause_persists_while_recording_and_queries_stay_available(self):
        item = self.runtime()
        self.record_pair(item)
        item.journal.set_setting("paused", True)
        self.assertEqual(item.maintain(at=AT), {"status": "paused"})
        item.close()
        restarted = self.runtime()
        self.assertTrue(restarted.status()["paused"])
        restarted.journal.set_setting("paused", False)
        self.assertEqual(restarted.maintain(at=AT)["selfProfile"]["status"], "complete")

    def test_worker_preserves_context_and_unload_stops_future_work(self):
        identity = contextvars.ContextVar("synthetic-owner")
        identity.set("synthetic-profile")
        item = self.runtime(ctx=SyntheticContext(auto_maintenance=True))
        item.interval = 0.02
        received = []
        item.maintain = lambda **kwargs: received.append(identity.get())
        item.start_background()
        limit = time.monotonic() + 2
        while not received and time.monotonic() < limit:
            time.sleep(0.01)
        item.close()
        count = len(received)
        time.sleep(0.05)
        self.assertEqual(received, ["synthetic-profile"] * count)
        self.assertGreater(count, 0)
        self.assertEqual(len(received), count)

    def test_source_revocation_excludes_previous_profile_from_recall(self):
        item = self.runtime()
        self.record_pair(item)
        item.maintain(at=AT)
        item._bridge().call("revoke", {"id": source_id("synthetic-session", "synthetic-turn-one", "user"), "at": AT})
        data = item._bridge().call("context")["memoryData"]
        self.assertEqual(data["selfProfile"]["claims"], [])

    def test_source_overlap_and_invalid_config_fail_before_starting_bridge(self):
        with self.assertRaisesRegex(ValueError, "OVERLAPS"):
            Runtime(ROOT, SyntheticContext(), spawn)
        with self.assertRaisesRegex(ValueError, "CONFIGURATION"):
            self.runtime(ctx=SyntheticContext(maintenance_interval_seconds=0))
        item = self.runtime()
        item.status()
        mind = next((item.directory / "data/agents").glob("*/profiles/mind.md"))
        mind.write_text("Synthetic oversized guide. " * 200, encoding="utf-8")
        with self.assertRaisesRegex(RuntimeError, "GUIDE_BUDGET"):
            item.rules()
        self.assertEqual(item.status()["guideStatus"], "budget_exceeded")

    def test_built_plugin_contains_core_and_starts_without_its_parent_repository(self):
        output = self.home / "built"
        subprocess.run(["node", str(ROOT / "tools/build-hermes-plugin.mjs"), "--output", str(output)], check=True, capture_output=True)
        self.assertTrue((output / "core/memory-component.mjs").is_file())
        self.assertEqual((output / "core/memory-component.mjs").read_bytes(), (ROOT / "memory-component.mjs").read_bytes())
        self.assertFalse((output / "core/engine/proactive-engine.mjs").exists())
        code = """import importlib.util,json,sys
from pathlib import Path
p=Path(sys.argv[1]);s=importlib.util.spec_from_file_location('packaged',p/'__init__.py',submodule_search_locations=[str(p)])
m=importlib.util.module_from_spec(s);sys.modules[s.name]=m;s.loader.exec_module(m)
from packaged.runtime import Runtime
class C:
 def get_config(self,k,d=None): return False if k=='auto_maintenance' else d
r=Runtime(sys.argv[2],C(),None)
try: print(json.dumps({'storage':r.status()['core']['storage'],'rules':bool(r.rules())}))
finally:r.close()
"""
        child = subprocess.run([sys.executable, "-B", "-c", code, str(output), str(self.home / "packaged-profile")], check=True, capture_output=True, text=True)
        self.assertEqual(json.loads(child.stdout), {"storage": "initialized", "rules": True})

    def task_request(self):
        return {"task": "extract", "instructions": {"MIND": "Synthetic stable rule"}, "background": {},
                "data": {"batchId": "synthetic-frozen-batch", "pageIndex": 0, "at": AT,
                         "events": [{"id": "synthetic-source", "text": "Synthetic source", "role": "user"}]}}

    def test_frozen_host_answer_is_reused_and_changed_input_cannot_reuse_identity(self):
        ctx = SyntheticContext()
        item = self.runtime(ctx=ctx)
        request = self.task_request()
        answer = item._task(request)
        request["data"]["at"] = "2031-02-04T12:00:00.000Z"
        self.assertEqual(item._task(request), answer)
        self.assertEqual(len(ctx.llm.calls), 1)
        request["data"]["events"][0]["text"] = "Synthetic changed evidence"
        with self.assertRaisesRegex(ValueError, "INPUT_CHANGED"):
            item._task(request)
        self.assertEqual(len(ctx.llm.calls), 1)

    def test_unknown_host_work_blocks_automatic_rejudgment_until_confirmed_not_completed(self):
        ctx = SyntheticContext()
        calls = []
        def fail(**kwargs):
            calls.append(1)
            raise RuntimeError("Synthetic unknown provider outcome")
        ctx.llm.complete_structured = fail
        item = self.runtime(ctx=ctx)
        request = self.task_request()
        with self.assertRaises(RuntimeError):
            item._task(request)
        with self.assertRaisesRegex(RuntimeError, "OUTCOME_UNKNOWN"):
            item._task(request)
        self.assertEqual(item.maintain(at=AT)["status"], "outcome_unknown")
        self.assertEqual(len(calls), 1)
        work = item.journal.unresolved_tasks()[0]
        item.journal.resolve_task(work["id"], "not_completed", "Synthetic provider confirms canceled")
        ctx.llm = SyntheticLlm()
        self.assertTrue(item._task(request))
        self.assertEqual(len(ctx.llm.calls), 1)

    def test_operator_receipt_recovers_unknown_profile_without_another_model_judgment(self):
        ctx = SyntheticContext()
        normal = ctx.llm.complete_structured
        failed = []
        def judge(**kwargs):
            if kwargs["purpose"] == "companion-memory.self_profile":
                failed.append(1)
                raise RuntimeError("Synthetic provider reply lost")
            return normal(**kwargs)
        ctx.llm.complete_structured = judge
        item = self.runtime(ctx=ctx)
        self.record_pair(item)
        self.assertEqual(item.maintain(at=AT)["selfProfile"]["status"], "outcome_unknown")
        status = item.status()
        state = json.loads(next((item.directory / "data/agents").glob("*/memory/memory-state.json")).read_text(encoding="utf-8"))
        data = state["selfProfile"]["job"]["input"]
        output = {"claims": [{"id": "synthetic-reconciled", "kind": "lesson", "nature": "inference", "text": "Synthetic existing provider answer recovered.",
                              "memoryIds": [m["id"] for m in data["memories"]], "sourceRefs": [e["id"] for e in data["events"]]}]}
        receipt = self.home / "synthetic-provider-receipt.json"
        receipt.write_text(json.dumps({"taskId": status["unresolvedTasks"][0]["id"], "jobId": status["core"]["profileJob"]["id"],
                                      "status": "completed", "receipt": "Synthetic provider lookup receipt", "output": output}), encoding="utf-8")
        child = subprocess.run([sys.executable, "-B", str(ROOT / "integrations/hermes/manage.py"), "--profile-home", str(self.home), "reconcile", "--receipt-file", str(receipt)], check=True, capture_output=True, text=True)
        self.assertEqual(json.loads(child.stdout)["status"], "complete")
        item.maintain(at=AT)
        self.assertEqual(len(ctx.llm.calls), 3)
        self.assertEqual(len(failed), 1)
        self.assertEqual(item.status()["unresolvedTasks"], [])

    def test_expired_queued_task_does_not_start_a_late_model_judgment(self):
        bridge = Bridge.__new__(Bridge)
        bridge.lock, bridge.closed, bridge.sequence = threading.Lock(), False, 0
        bridge.process = types.SimpleNamespace(poll=lambda: None)
        bridge.responses = queue.Queue()
        bridge.responses.put({"type": "task", "id": "synthetic-expired", "expiresAt": 1, "request": self.task_request()})
        bridge.responses.put({"type": "result", "id": "1", "result": {"status": "quiet"}})
        sent = []
        bridge._send = sent.append
        bridge.task = lambda request: self.fail("expired work must not call a model")
        self.assertEqual(bridge.call("status"), {"status": "quiet"})
        self.assertEqual(sent[-1]["error"], "HOST_TASK_EXPIRED")


if __name__ == "__main__":
    unittest.main()
