"""Isolated official-Hermes wiring acceptance; synthetic provider responses only."""
import argparse
import contextlib
import importlib.util
import io
import multiprocessing
import json
import os
import shutil
from pathlib import Path
import socket
import subprocess
import sys
import tempfile
import types
from unittest.mock import patch


def run(upstream, with_pm=False, bundle=None, *, temporary=None):
    root = Path(__file__).resolve().parents[1]
    upstream = Path(upstream).resolve()
    sha = subprocess.check_output(["git", "-C", str(upstream), "rev-parse", "HEAD"], text=True).strip()
    if not (upstream / "hermes_cli/plugins.py").is_file():
        raise ValueError("Official Hermes source checkout required")
    # The official package manager holds runtime leases until interpreter exit.
    # Keep ownership of the sandbox in the parent so Windows can remove it safely.
    if with_pm and temporary is None:
        with tempfile.TemporaryDirectory(prefix="synthetic-hermes-pm-") as sandbox:
            proc = multiprocessing.get_context("spawn").Process(target=_pm_worker, args=(sandbox, upstream, bundle))
            proc.start()
            proc.join()
            if proc.exitcode:
                raise RuntimeError("Isolated Hermes installation test failed")
            return json.loads((Path(sandbox) / "result.json").read_text(encoding="utf-8"))
    with (contextlib.nullcontext(temporary) if temporary else tempfile.TemporaryDirectory(prefix="synthetic-hermes-host-")) as sandbox:
        base = Path(sandbox)
        home = base / "profile"
        home.mkdir()
        # No real user home, credentials or private host config reaches this process.
        keep = {k: v for k, v in os.environ.items() if k.upper() in {"PATH", "SYSTEMROOT", "WINDIR", "TEMP", "TMP", "LANG"}}
        os.environ.clear()
        os.environ.update(keep)
        os.environ.update(HERMES_HOME=str(home), HERMES_RUNTIME_DIR=str(base / "runtime"),
                          HERMES_BUNDLED_PLUGINS=str(base / "empty-bundled"),
                          HOME=str(base / "user"), USERPROFILE=str(base / "user"), PYTHONDONTWRITEBYTECODE="1")
        sys.dont_write_bytecode = True
        sys.path.insert(0, str(upstream))
        output = home / "plugins/companion-memory"
        if bundle:
            shutil.copytree(Path(bundle).resolve(), output)
        else:
            subprocess.run(["node", str(root / "tools/build-hermes-plugin.mjs"), "--output", str(output)], check=True, capture_output=True)
        (home / "config.yaml").write_text("""plugins:
  enabled: []
  isolation: in_process
  entries:
    companion-memory:
      settings:
        timezone: Asia/Shanghai
        auto_maintenance: false
memory:
  provider: ''
""".replace("enabled: []", "enabled: []" if with_pm else "enabled: [companion-memory]"), encoding="utf-8")
        if with_pm:
            # Only explicit installation tests let the official PM provision dependencies.
            os.environ.update(HERMES_INSTALL_ROOT=str(upstream), LOCALAPPDATA=str(base / "local"),
                              APPDATA=str(base / "app"), UV_CACHE_DIR=str(base / "uv"))
            from hermes_cli.plugins_cmd import cmd_enable
            with contextlib.redirect_stdout(io.StringIO()):
                cmd_enable("companion-memory")
            from hermes_cli.config import load_config
            assert "companion-memory" in load_config()["plugins"]["enabled"]
        def no_network(*args, **kwargs):
            raise AssertionError("NETWORK_FORBIDDEN_IN_ACCEPTANCE")
        with patch.object(socket.socket, "connect", no_network), patch.object(socket.socket, "connect_ex", no_network):
            import hermes_cli.plugins as plugins
            import psutil
            from agent.plugin_llm import PluginLlm
            from agent.turn_context import _collect_pre_llm_call_context, build_api_messages
            from agent.turn_finalizer import _apply_output_hooks
            from hermes_cli.plugins_dispatch import format_system_prompt_sections

            fixture_spec = importlib.util.spec_from_file_location("synthetic_host_fixtures", root / "integrations/hermes/test_plugin.py")
            fixtures = importlib.util.module_from_spec(fixture_spec)
            fixture_spec.loader.exec_module(fixtures)
            synthetic = fixtures.SyntheticLlm()
            def transport(**kwargs):
                assert kwargs["messages"][0]["role"] == "system"
                assert "MIND" in kwargs["messages"][0]["content"]
                assert "synthetic-private-host" not in kwargs["messages"][0]["content"]
                text = kwargs["messages"][-1]["content"]
                if isinstance(text, list):
                    text = text[-1]["text"]
                payload = json.loads(text)
                data = payload["data"]
                task = "self_profile" if "previousProfile" in data else "integrate" if "newMemoryIds" in data else "archive" if "candidates" in data else "extract"
                answer = synthetic.complete_structured(input=[{"type": "text", "text": text}], purpose="companion-memory." + task)
                if task == "archive":
                    for item in answer.parsed["result"]:
                        if item["epistemicStatus"] == "subjective":
                            item["category"] = "reflection"
                            item["selfKind"] = "stance"
                    answer.text = json.dumps(answer.parsed, ensure_ascii=False)
                response = types.SimpleNamespace(choices=[types.SimpleNamespace(message=types.SimpleNamespace(content=answer.text))], usage=None)
                return "synthetic-host", "synthetic-model", response

            def llm(context):
                return PluginLlm(plugin_id=context.plugin_id, sync_caller=transport)

            manager = plugins.get_plugin_manager()
            with patch.object(plugins.PluginContext, "llm", property(llm)):
                try:
                    manager.discover_and_load()
                    loaded = manager._plugins.get("companion-memory")
                    assert loaded and loaded.enabled and not loaded.error, str(loaded.error if loaded else "not_discovered")
                    assert set(loaded.tools_registered) == {"companion_memory_search", "companion_memory_source", "companion_memory_browse"}
                    sections = manager.render_system_prompt_sections({"session_id": "synthetic-session", "platform": "cli"})
                    system = format_system_prompt_sections(sections)
                    assert "MIND" in system
                    command = manager._plugin_commands["companion-memory"]["handler"]
                    report = json.loads(command("doctor"))
                    assert report["registered"]["command"] and len(report["registered"]["tools"]) == 3, report
                    assert len(report["registered"]["hooks"]) == 2 and report["health"] == "ok", report
                    assert not json.loads(command("capture-off"))["captureEnabled"]
                    assert json.loads(command("capture-on"))["captureEnabled"]
                    for turn, text, code in [("", "Synthetic missing turn", "HOST_TURN_ID_REQUIRED"),
                                             ("synthetic-long", "x" * 40001, "HOST_SOURCE_BUDGET_EXCEEDED")]:
                        manager.invoke_hook("pre_llm_call", session_id="synthetic-session", turn_id=turn, user_message=text, platform="cli")
                        diagnostic = json.loads(command("doctor"))
                        assert diagnostic["progress"]["sources"] == 0
                        assert diagnostic["issues"][0]["reason"] == code, diagnostic
                    user = "合成验收：标本盒标签是蓝色。 synthetic-private-host"
                    assistant = "合成验收：我想留下这次标签讨论。 synthetic-private-host"
                    agent = types.SimpleNamespace(session_id="synthetic-session", model="synthetic-model", platform="cli",
                        _persist_disabled=False, _parent_session_id="", _user_id="", _current_turn_timestamp="2031-02-03T12:00:00.000Z",
                        ephemeral_system_prompt="", _copy_reasoning_content_for_api=lambda *args: None,
                        _should_sanitize_tool_calls=lambda: False, api_mode="chat_completions", provider="synthetic-host", base_url="")
                    messages = [{"role": "user", "content": user}]
                    first = _collect_pre_llm_call_context(agent, effective_task_id="synthetic-task", turn_id="synthetic-turn", original_user_message=user, messages=messages, conversation_history=[])
                    with patch("agent.turn_finalizer.build_review_signals", return_value={}):
                        _apply_output_hooks(agent, assistant, __import__("logging").getLogger("synthetic-acceptance"), platform="cli",
                            effective_task_id="synthetic-task", turn_id="synthetic-turn", original_user_message=user,
                            messages=messages + [{"role": "assistant", "content": assistant}])
                    result = json.loads(command("maintain"))
                    assert result["selfProfile"]["status"] == "complete", result
                    assert len(synthetic.calls) == 4
                    assert json.loads(command("doctor"))["sourceHistory"]["incoming"]["recoveredAt"]
                    manager.invoke_hook("pre_llm_call", session_id="synthetic-session", turn_id="synthetic-turn",
                                        user_message="Synthetic conflicting content", platform="cli")
                    assert json.loads(command("doctor"))["issues"][0]["reason"] == "HOST_SOURCE_ID_CONFLICT"
                    # Replay a host callback under the exact same identity: no new source.
                    manager.invoke_hook("pre_llm_call", session_id="synthetic-session", turn_id="synthetic-turn", user_message=user, platform="cli")
                    assert json.loads(command("doctor"))["health"] == "ok"
                    second_user = "合成验收：回忆一下标本盒。"
                    context = _collect_pre_llm_call_context(agent, effective_task_id="synthetic-task-next", turn_id="synthetic-turn-next",
                        original_user_message=second_user, messages=[{"role": "user", "content": second_user}], conversation_history=[])
                    assert "synthetic-private-host" in context and "Synthetic source-backed tentative lesson" in context
                    assert '"selfMemory"' in context and '"authorRef"' in context
                    clean = [{"role": "user", "content": second_user}]
                    wire, effective_system = build_api_messages(agent, clean, current_turn_user_idx=0, ext_prefetch_cache="",
                        plugin_user_context=context, active_system_prompt=system,
                        **({"moa_config": None} if "moa_config" in __import__("inspect").signature(build_api_messages).parameters else {}))
                    assert "synthetic-private-host" in json.dumps(wire, ensure_ascii=False)
                    assert "synthetic-private-host" not in effective_system
                    assert clean == [{"role": "user", "content": second_user}]
                    state = json.loads(next((home / "companion-memory/data/agents").glob("*/memory/memory-state.json")).read_text(encoding="utf-8"))
                    assert len(state["events"]) == 3
                    assert state["events"][0]["text"] == user
                    assert all("companion_memory_data" not in event["text"] for event in state["events"])
                    # Same installed plugin in a second native manager/profile cannot inherit A's self or sources.
                    other_home = base / "other-profile"
                    shutil.copytree(output, other_home / "plugins/companion-memory")
                    (other_home / "config.yaml").write_text((home / "config.yaml").read_text(encoding="utf-8"), encoding="utf-8")
                    other = plugins.PluginManager(scope_key=other_home, owner_home=other_home)
                    try:
                        other.discover_and_load()
                        other.invoke_hook("pre_llm_call", session_id="synthetic-other-session", turn_id="synthetic-other-turn", user_message="synthetic-other-profile-marker", platform="cli")
                        other.invoke_hook("post_llm_call", session_id="synthetic-other-session", turn_id="synthetic-other-turn", assistant_response="synthetic-other-profile-response", platform="cli")
                        other_state = json.loads(next((other_home / "companion-memory/data/agents").glob("*/memory/memory-state.json")).read_text(encoding="utf-8"))
                        assert len(other_state["events"]) == 2
                        assert all("synthetic-private-host" not in event["text"] for event in other_state["events"])
                        assert other_state["scope"] != state["scope"]
                        assert "synthetic-other-profile-marker" not in context
                    finally:
                        other.unload()
                    # A child/cron task does not create another subject or ingest its source.
                    manager.invoke_hook("pre_llm_call", session_id="synthetic-cron", turn_id="synthetic-cron-turn", user_message="Synthetic internal work", platform="cron")
                    assert json.loads(command("status"))["pendingSources"] == 0
                    identity = json.loads(command("status"))["core"]["agentId"]
                    bridges = [child for child in psutil.Process().children(recursive=True) if child.name().lower() in {"node", "node.exe"}]
                    assert bridges
                    manager.unload("companion-memory")
                    assert all(not child.is_running() for child in bridges)
                    assert not manager.iter_hook_callbacks("pre_llm_call")
                    assert (home / "companion-memory/host-journal.sqlite3").is_file()
                    # Actual fresh Python + Node processes recover the installed bundle's state.
                    child = subprocess.run([sys.executable, "-B", str(output / "manage.py"), "--profile-home", str(home), "status"],
                                           capture_output=True, text=True, encoding="utf-8", check=True)
                    assert json.loads(child.stdout)["core"]["agentId"] == identity
                    from hermes_cli.plugins_cmd_remove import cmd_remove
                    with contextlib.redirect_stdout(io.StringIO()):
                        cmd_remove("companion-memory")
                    assert not output.exists()
                    assert (home / "companion-memory/host-journal.sqlite3").is_file()
                    return {"upstreamCommit": sha, "python": sys.version.split()[0], "syntheticHostCalls": len(synthetic.calls),
                        "directoryInstall": True, "officialEnable": with_pm, "packageManagerAdmission": "passed" if with_pm else "not_run", "officialDiscoveryAndLoader": True, "officialPluginLlmFacade": True,
                        "officialPreAndPostTurnPath": True, "actualApiMessageAssembly": True, "authoredSelfMemoryInActualRequest": True, "historyUnchanged": True,
                        "realProcessRestart": True, "nativeTwoProfileIsolation": True, "unloadStoppedBridgeProcesses": True,
                        "officialUninstallPreservedData": True, "realModelCalls": 0, "externalMessages": 0, "pmDownloadsAllowed": with_pm}
                finally:
                    manager.unload()


def _pm_worker(sandbox, upstream, bundle):
    result = run(upstream, True, bundle, temporary=sandbox)
    (Path(sandbox) / "result.json").write_text(json.dumps(result), encoding="utf-8")


if __name__ == "__main__":
    parser = argparse.ArgumentParser(description=__doc__)
    parser.add_argument("--upstream", required=True)
    parser.add_argument("--with-pm", action="store_true", help="Use a disposable checkout. Official dependency provisioning can download files.")
    parser.add_argument("--bundle", help="Test a trusted, unpacked release directory instead of building from source.")
    args = parser.parse_args()
    print(json.dumps(run(args.upstream, args.with_pm, args.bundle), ensure_ascii=False, indent=2))
