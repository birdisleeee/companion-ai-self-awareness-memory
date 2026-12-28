"""Trusted local operator interface. No model, secrets or message channel access."""
import argparse
import importlib.util
import json
from pathlib import Path
import sys


def main():
    parser = argparse.ArgumentParser(description=__doc__)
    parser.add_argument("--profile-home", required=True)
    parser.add_argument("action", choices=["status", "reconcile"])
    parser.add_argument("--receipt-file")
    args = parser.parse_args()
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
        else:
            if not args.receipt_file:
                parser.error("reconcile requires --receipt-file from a trusted provider lookup")
            receipt = Path(args.receipt_file)
            if receipt.stat().st_size > 1_000_000:
                parser.error("receipt exceeds the local input budget")
            result = runtime.reconcile(json.loads(receipt.read_text(encoding="utf-8")))
        print(json.dumps(result, ensure_ascii=False))
    except Exception:
        print(json.dumps({"error": "OPERATOR_ACTION_FAILED"}))
        return 1
    finally:
        runtime.close()
    return 0


if __name__ == "__main__":
    raise SystemExit(main())
