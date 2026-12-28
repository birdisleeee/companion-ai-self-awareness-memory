"""Durable host-hook receipts and ingestion outbox; never a second memory engine."""
from __future__ import annotations

import hashlib
import json
import os
from pathlib import Path
import sqlite3
import uuid
from datetime import datetime, timezone
from contextlib import contextmanager


def now():
    return datetime.now(timezone.utc).isoformat(timespec="milliseconds").replace("+00:00", "Z")


def source_id(session_id, turn_id, role):
    raw = json.dumps([session_id, turn_id, role], ensure_ascii=False).encode("utf-8")
    return "hermes-" + hashlib.sha256(raw).hexdigest()[:40]


def private_directory(path):
    path = Path(path).absolute()
    for candidate in [path, *path.parents]:
        if candidate.is_symlink() or (hasattr(candidate, "is_junction") and candidate.is_junction()):
            raise ValueError("PRIVATE_PATH_ALIAS_FORBIDDEN")
    path.mkdir(mode=0o700, parents=True, exist_ok=True)
    os.chmod(path, 0o700)
    return path


class Journal:
    def __init__(self, directory):
        self.directory = private_directory(directory)
        self.filename = self.directory / "host-journal.sqlite3"
        if self.filename.exists() and (self.filename.is_symlink() or self.filename.stat().st_nlink != 1):
            raise ValueError("PRIVATE_JOURNAL_REQUIRED")
        with self.db() as db:
            db.executescript("""
              CREATE TABLE IF NOT EXISTS settings (key TEXT PRIMARY KEY, value TEXT NOT NULL);
              CREATE TABLE IF NOT EXISTS turns (
                session_id TEXT NOT NULL, turn_id TEXT NOT NULL,
                PRIMARY KEY(session_id, turn_id));
              CREATE TABLE IF NOT EXISTS events (
                seq INTEGER PRIMARY KEY AUTOINCREMENT, id TEXT UNIQUE NOT NULL,
                session_id TEXT NOT NULL, role TEXT NOT NULL, at TEXT NOT NULL,
                text TEXT NOT NULL, delivered INTEGER NOT NULL DEFAULT 0);
              CREATE TABLE IF NOT EXISTS tasks (
                id TEXT PRIMARY KEY, task TEXT NOT NULL, job_ref TEXT NOT NULL,
                fingerprint TEXT NOT NULL, state TEXT NOT NULL, token TEXT NOT NULL,
                output TEXT, updated_at TEXT NOT NULL);
              CREATE TABLE IF NOT EXISTS task_receipts (
                seq INTEGER PRIMARY KEY AUTOINCREMENT, task_id TEXT NOT NULL,
                status TEXT NOT NULL, receipt TEXT NOT NULL, at TEXT NOT NULL);
            """)
            db.execute("INSERT OR IGNORE INTO settings VALUES ('profile_id', ?)", (uuid.uuid4().hex,))
        os.chmod(self.filename, 0o600)

    @contextmanager
    def db(self):
        connection = sqlite3.connect(self.filename, timeout=5)
        try:
            with connection:
                yield connection
        finally:
            connection.close()

    def setting(self, key, default=None):
        with self.db() as db:
            row = db.execute("SELECT value FROM settings WHERE key=?", (key,)).fetchone()
        return json.loads(row[0]) if row and key != "profile_id" else row[0] if row else default

    def set_setting(self, key, value):
        with self.db() as db:
            db.execute("INSERT OR REPLACE INTO settings VALUES (?,?)", (key, json.dumps(value)))

    def hook_result(self, stage, reason=None):
        """Only the latest failure and recovery time for each hook. No user data or exception text."""
        with self.db() as db:
            db.execute("BEGIN IMMEDIATE")
            key = "hook_" + stage
            row = db.execute("SELECT value FROM settings WHERE key=?", (key,)).fetchone()
            last = json.loads(row[0]) if row else None
            if reason:
                last = {"reason": reason, "failedAt": now(), "recoveredAt": None}
            elif last and not last["recoveredAt"]:
                last["recoveredAt"] = now()
            else:
                return
            db.execute("INSERT OR REPLACE INTO settings VALUES (?,?)", (key, json.dumps(last)))

    def set_capture(self, enabled):
        if type(enabled) is not bool:
            raise ValueError("CAPTURE_BOOLEAN_REQUIRED")
        self.set_setting("capture", enabled)

    @staticmethod
    def capture_enabled(db):
        db.execute("BEGIN IMMEDIATE")
        row = db.execute("SELECT value FROM settings WHERE key='capture'").fetchone()
        return row is None or json.loads(row[0]) is True

    def has_answer(self, issue):
        ref = issue["id"]
        if issue["task"] != "self_profile":
            ref += ":" + ("whole" if issue["page"] is None else str(issue["page"]))
            if issue["previousTicket"]:
                ref += ":" + issue["previousTicket"]
        with self.db() as db:
            return bool(db.execute("SELECT 1 FROM tasks WHERE task=? AND job_ref=? AND state='answered'", (issue["task"], ref)).fetchone())

    def _event(self, db, session_id, turn_id, role, text, at):
        if not isinstance(text, str) or not text.strip():
            return
        if len(text) > 40000:
            raise ValueError("HOST_SOURCE_BUDGET_EXCEEDED")
        sid = "session-" + hashlib.sha256(session_id.encode()).hexdigest()[:40]
        identity = source_id(session_id, turn_id, role)
        existing = db.execute("SELECT text FROM events WHERE id=?", (identity,)).fetchone()
        if existing and existing[0] != text:
            raise ValueError("HOST_SOURCE_ID_CONFLICT")
        db.execute("INSERT OR IGNORE INTO events(id,session_id,role,at,text) VALUES (?,?,?,?,?)",
                   (identity, sid, role, at, text))

    def start(self, session_id, turn_id, text, at=None):
        if not isinstance(session_id, str) or not session_id or not isinstance(turn_id, str) or not turn_id:
            raise ValueError("HOST_TURN_ID_REQUIRED")
        if not isinstance(text, str) or not text.strip():
            return False  # image-only input is not invented as a text source
        with self.db() as db:
            if not self.capture_enabled(db):
                return False
            db.execute("INSERT OR IGNORE INTO turns VALUES (?,?)", (session_id, turn_id))
            self._event(db, session_id, turn_id, "user", text, at or now())
        return True

    def finish(self, session_id, turn_id, text, at=None):
        with self.db() as db:
            if not self.capture_enabled(db):
                return False
            if not db.execute("SELECT 1 FROM turns WHERE session_id=? AND turn_id=?", (session_id, turn_id)).fetchone():
                return False
            self._event(db, session_id, turn_id, "assistant", text, at or now())
        return True

    def pending(self):
        with self.db() as db:
            rows = db.execute("SELECT id,session_id,role,at,text FROM events WHERE delivered=0 ORDER BY seq LIMIT 100").fetchall()
        return [dict(zip(("id", "sessionId", "role", "at", "text"), row)) for row in rows]

    def acknowledge(self, ids):
        with self.db() as db:
            db.executemany("UPDATE events SET delivered=1 WHERE id=?", [(identity,) for identity in ids])

    def pending_count(self):
        with self.db() as db:
            return db.execute("SELECT count(*) FROM events WHERE delivered=0").fetchone()[0]

    def reserve_task(self, request):
        data = request["data"]
        reference = data.get("jobId") or (data["batchId"] + ":" + str(data.get("pageIndex", "whole")))
        if data.get("repair"):
            reference += ":" + data["repair"]["ticket"]
        identity = source_id(request["task"], reference, "judgment")
        # Retry wall-clock time is not a new source snapshot or a new judgment.
        payload = {**request, "data": {key: value for key, value in data.items() if key != "at"}}
        fingerprint = hashlib.sha256(json.dumps(payload, ensure_ascii=False, sort_keys=True).encode()).hexdigest()
        with self.db() as db:
            db.execute("BEGIN IMMEDIATE")
            row = db.execute("SELECT fingerprint,state,token,output FROM tasks WHERE id=?", (identity,)).fetchone()
            if row:
                if row[0] != fingerprint:
                    raise ValueError("HOST_TASK_INPUT_CHANGED")
                if row[1] != "abandoned":
                    return {"id": identity, "state": row[1], "token": row[2], "output": json.loads(row[3]) if row[3] else None}
            if db.execute("SELECT 1 FROM tasks WHERE state IN ('unknown','inflight') LIMIT 1").fetchone():
                raise RuntimeError("HOST_TASK_OUTCOME_UNKNOWN")
            token = uuid.uuid4().hex
            db.execute("INSERT OR REPLACE INTO tasks VALUES (?,?,?,?,?,?,?,?)",
                       (identity, request["task"], reference, fingerprint, "inflight", token, None, now()))
            return {"id": identity, "state": "reserved", "token": token}

    def save_task(self, work, output):
        encoded = json.dumps(output, ensure_ascii=False, allow_nan=False)
        if len(encoded) > 2_000_000:
            raise ValueError("HOST_TASK_OUTPUT_BUDGET")
        with self.db() as db:
            changed = db.execute("UPDATE tasks SET state='answered',output=?,updated_at=? WHERE id=? AND token=? AND state='inflight'",
                                 (encoded, now(), work["id"], work["token"])).rowcount
            if changed != 1:
                raise ValueError("STALE_HOST_TASK_ATTEMPT")

    def fail_task(self, work):
        with self.db() as db:
            db.execute("UPDATE tasks SET state='unknown',updated_at=? WHERE id=? AND token=? AND state='inflight'", (now(), work["id"], work["token"]))

    def unresolved_tasks(self):
        with self.db() as db:
            return [{"id": row[0], "task": row[1], "jobRef": row[2], "state": row[3]} for row in db.execute(
                "SELECT id,task,job_ref,state FROM tasks WHERE state IN ('inflight','unknown') ORDER BY updated_at")]

    def saved_profile(self, job_id):
        with self.db() as db:
            row = db.execute("SELECT state,output FROM tasks WHERE task='self_profile' AND job_ref=? AND state IN ('answered','abandoned')", (job_id,)).fetchone()
        if not row:
            return None
        if row[0] == "abandoned":
            return {"status": "not_completed"}
        return {"status": "completed", "output": json.loads(row[1])}

    def resolve_task(self, identity, status, receipt, output=None):
        if status not in {"completed", "not_completed"} or not isinstance(receipt, str) or not receipt.strip() or len(receipt) > 1000:
            raise ValueError("INVALID_HOST_TASK_RECEIPT")
        encoded = json.dumps(output, ensure_ascii=False, allow_nan=False)
        if len(encoded) > 2_000_000:
            raise ValueError("HOST_TASK_OUTPUT_BUDGET")
        with self.db() as db:
            db.execute("BEGIN IMMEDIATE")
            changed = db.execute("UPDATE tasks SET state=?,output=?,updated_at=? WHERE id=? AND state IN ('inflight','unknown')",
                ("answered" if status == "completed" else "abandoned", encoded if status == "completed" else None, now(), identity)).rowcount
            if changed != 1:
                raise ValueError("HOST_TASK_NOT_UNRESOLVED")
            db.execute("INSERT INTO task_receipts(task_id,status,receipt,at) VALUES (?,?,?,?)", (identity, status, receipt, now()))
