"""Trusted local operator interface. No model, secrets or message channel access."""
import argparse
import importlib.util
import hashlib
import subprocess
import shutil
import json
from pathlib import Path
import sys


def verify_files(directory):
    manifest = directory / "bundle-manifest.json"
    if not manifest.is_file():
        return "source" if (directory / "../../memory-service.mjs").is_file() else "missing"
    try:
        entries = json.loads(manifest.read_text(encoding="utf-8"))["files"]
        paths = set()
        for item in entries:
            path = directory / item["path"]
            if (not path.resolve().is_relative_to(directory) or path.is_symlink()
                    or hashlib.sha256(path.read_bytes()).hexdigest() != item["sha256"]):
                return "invalid"
            paths.add(item["path"])
        return "verified" if {"manage.py", "__init__.py", "plugin.yaml", "core/memory-service.mjs"} <= paths else "invalid"
    except (OSError, ValueError, KeyError, TypeError):
        return "invalid"


def preflight():
    """Inspect the running Python environment. No plugin activation or model call."""
    missing = []
    files = verify_files(Path(__file__).resolve().parent)
    if files not in {"verified", "source"}:
        missing.append("bundle_files")
    node = None
    try:
        node = subprocess.check_output([shutil.which("node") or "node", "--version"], stderr=subprocess.DEVNULL,
                                       text=True, timeout=5).strip()
        if int(node.lstrip("v").split(".")[0]) < 20:
            missing.append("Node>=20")
    except (OSError, ValueError, subprocess.SubprocessError):
        missing.append("Node>=20")
    try:
        from hermes_cli.plugins import PluginContext
        for name in ("register_hook", "register_tool", "register_command", "register_system_prompt_section",
                     "on_unload", "get_config"):
            if not callable(getattr(PluginContext, name, None)):
                missing.append("PluginContext." + name)
        if not hasattr(PluginContext, "llm"):
            missing.append("PluginContext.llm")
    except Exception:
        missing.append("hermes_cli.plugins.PluginContext")
    try:
        from agent.plugin_llm import PluginLlm
        if not callable(getattr(PluginLlm, "complete_structured", None)):
            missing.append("PluginLlm.complete_structured")
    except Exception:
        missing.append("agent.plugin_llm")
    try:
        from agent.memory_provider import spawn_context_thread
    except Exception:
        missing.append("agent.memory_provider.spawn_context_thread")
    print(json.dumps({"compatible": not missing, "python": sys.version.split()[0], "node": node, "files": files,
                      "missing": missing, "nextAction": (
                          "Check ZIP checksum, Node and the Python environment used by Hermes. See README for tested Git revisions."
                          if missing else "Enable, reload and inspect /companion-memory doctor in a new session.")}))
    return int(bool(missing))


def main():
    parser = argparse.ArgumentParser(description=__doc__)
    parser.add_argument("--profile-home")
    parser.add_argument("action", choices=["preflight", "status", "doctor", "reconcile", "retry-invalid", "revoke"])
    parser.add_argument("--ticket")
    parser.add_argument("--source-id")
    parser.add_argument("--confirm", action="store_true")
    parser.add_argument("--receipt-file")
    args = parser.parse_args()
    if args.action == "preflight":
        return preflight()
    if not args.profile_home:
        parser.error("--profile-home is required for this action")
    if args.action in ("retry-invalid", "revoke") and not args.confirm:
        parser.error("This operation requires --confirm")
    if args.action == "retry-invalid" and not args.ticket:
        parser.error("retry-invalid needs the current --ticket from doctor")
    if args.action == "revoke" and not args.source_id:
        parser.error("revoke needs --source-id")
    home = Path(args.profile_home).absolute()
    if not (home / "companion-memory/host-journal.sqlite3").is_file():
        parser.error("This profile has not initialized companion-memory")
    directory = Path(__file__).resolve().parent
    spec = importlib.util.spec_from_file_location("companion_memory_operator", directory / "__init__.py", submodule_search_locations=[str(directory)])
    module = importlib.util.module_from_spec(spec)
    sys.modules[spec.name] = module
    spec.loader.exec_module(module)
    from companion_memory_operator.runtime import Runtime
    class Context:
        def get_config(self, key, default=None):
            return False if key == "auto_maintenance" else default
    runtime = Runtime(home, Context(), None)
    try:
        if args.action == "status":
            result = runtime.status()
        elif args.action == "doctor":
            result = runtime.doctor()
        elif args.action == "retry-invalid":
            result = runtime.retry_invalid(args.ticket)
        elif args.action == "revoke":
            result = runtime.revoke(args.source_id)
        else:
            if not args.receipt_file:
                parser.error("reconcile requires --receipt-file from a trusted provider lookup")
            receipt = Path(args.receipt_file)
            if receipt.stat().st_size > 1_000_000:
                parser.error("receipt exceeds the local input budget")
            result = runtime.reconcile(json.loads(receipt.read_text(encoding="utf-8")))
        print(json.dumps(result, ensure_ascii=False))
    except Exception as error:
        code = str(error) if str(error) in {"REPAIR_TICKET_UNAVAILABLE", "SOURCE_NOT_FOUND", "SOURCE_ID_REQUIRED"} else "OPERATOR_ACTION_FAILED"
        print(json.dumps({"error": code, "nextAction": "Check doctor and the profile, ticket, source or receipt. No automatic retry."}))
        return 1
    finally:
        runtime.close()
    return 0


if __name__ == "__main__":
    raise SystemExit(main())
