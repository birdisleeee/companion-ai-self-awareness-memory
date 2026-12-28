// A bounded scheduling kernel for an existing host. Call runDue from the host's
// timer; importing this file starts no timer, process, network client or service.
import fs from 'node:fs';
import { withFileLock } from './file-lock.mjs';
import path from 'node:path';
import crypto from 'node:crypto';

export const DEFAULT_SCHEDULE_POLICY = Object.freeze({
  timezone: 'UTC',
  jobTimeoutMs: 180000,
  leaseMs: 240000,
  maxReceipts: 512,
  lanes: Object.freeze({
    extract: Object.freeze({ enabled: true, intervalMs: 15 * 60000 }),
    archive: Object.freeze({ enabled: true, localTime: '02:00' }),
    reflect: Object.freeze({ enabled: true, intervalMs: 60 * 60000 }),
    proactive: Object.freeze({ enabled: true, intervalMs: 15 * 60000 })
  })
});

export const DEFAULT_MEMORY_SCHEDULE_POLICY = Object.freeze({
  timezone: 'UTC', jobTimeoutMs: 180000, leaseMs: 240000, maxReceipts: 512,
  lanes: Object.freeze({
    extract: Object.freeze({ enabled: true, intervalMs: 15 * 60000 }),
    archive: Object.freeze({ enabled: true, localTime: '02:00' }),
    integrate: Object.freeze({ enabled: true, intervalMs: 60 * 60000 })
  })
});
const METHODS = Object.freeze({ extract: 'extractOnce', archive: 'archiveOnce', integrate: 'integrateOnce', reflect: 'reflect', proactive: 'proactiveTick' });
const LANES = Object.keys(METHODS);
const clone = value => structuredClone(value);
const check = (value, code) => { if (!value) throw new Error(code); };
function time(value) {
  check(typeof value === 'string' && Number.isFinite(Date.parse(value)), 'INVALID_TIME');
  return Date.parse(value);
}
const iso = value => new Date(time(value)).toISOString();
function clockFor(at) {
  if (typeof at === 'function') return () => iso(at());
  const start = time(at ?? new Date().toISOString()), monotonicStart = performance.now();
  return () => new Date(start + performance.now() - monotonicStart).toISOString();
}
function policyFor(overrides = {}, defaults = DEFAULT_SCHEDULE_POLICY) {
  const p = { ...defaults, ...overrides, lanes: {} }, lanes = Object.keys(defaults.lanes);
  check(Object.keys(overrides.lanes ?? {}).every(lane => lanes.includes(lane)), 'UNKNOWN_SCHEDULE_LANE');
  for (const lane of lanes) p.lanes[lane] = { ...defaults.lanes[lane], ...overrides.lanes?.[lane] };
  check(Number.isSafeInteger(p.jobTimeoutMs) && p.jobTimeoutMs > 0 && Number.isSafeInteger(p.leaseMs) && p.leaseMs > p.jobTimeoutMs, 'INVALID_SCHEDULE_BUDGET');
  check(Number.isSafeInteger(p.maxReceipts) && p.maxReceipts > 0, 'INVALID_RECEIPT_LIMIT');
  try { new Intl.DateTimeFormat('en', { timeZone: p.timezone }).format(); } catch { throw new Error('INVALID_TIMEZONE'); }
  for (const lane of lanes) {
    const job = p.lanes[lane];
    check(typeof job.enabled === 'boolean', 'INVALID_SCHEDULE_POLICY');
    if (lane === 'archive') check(typeof job.localTime === 'string' && /^(?:[01]\d|2[0-3]):[0-5]\d$/.test(job.localTime), 'INVALID_DAILY_TIME');
    else check(Number.isSafeInteger(job.intervalMs) && job.intervalMs > 0, 'INVALID_INTERVAL');
  }
  return p;
}
export function localTime(at, timezone) {
  const parts = Object.fromEntries(new Intl.DateTimeFormat('en-CA', {
    timeZone: timezone, year: 'numeric', month: '2-digit', day: '2-digit',
    hour: '2-digit', minute: '2-digit', hourCycle: 'h23'
  }).formatToParts(new Date(time(at))).map(part => [part.type, part.value]));
  return { day: `${parts.year}-${parts.month}-${parts.day}`, minute: Number(parts.hour) * 60 + Number(parts.minute) };
}
function dueSlot(lane, at, p) {
  const job = p.lanes[lane];
  if (lane !== 'archive') {
    const ordinal = Math.floor(time(at) / job.intervalMs), scheduleKey = `${lane}:every:${job.intervalMs}`;
    return { slotId: `${scheduleKey}:${ordinal}`, scheduleKey, ordinal };
  }
  const local = localTime(at, p.timezone), [hour, minute] = job.localTime.split(':').map(Number);
  if (local.minute < hour * 60 + minute) return null;
  const scheduleKey = `${lane}:daily:${p.timezone}:${job.localTime}`;
  // A civil date is the identity, so an autumn repeated hour cannot duplicate it.
  // If a spring transition skips the configured minute, the first later local
  // minute runs that date's slot. Missed prior dates are never replayed in bulk.
  return { slotId: `${scheduleKey}:${local.day}`, scheduleKey, ordinal: Date.parse(`${local.day}T00:00:00Z`) / 86400000 };
}
function emptyState() { return { schemaVersion: 1, revision: 0, watermarks: {}, attempts: [] }; }
function validState(state) {
  check(state?.schemaVersion === 1 && Number.isSafeInteger(state.revision) && state.revision >= 0 && Array.isArray(state.attempts), 'INVALID_SCHEDULE_STORE');
  check(state.watermarks && typeof state.watermarks === 'object' && !Array.isArray(state.watermarks) &&
    Object.values(state.watermarks).every(Number.isSafeInteger), 'INVALID_SCHEDULE_WATERMARK');
  const slots = new Set();
  for (const row of state.attempts) {
    check(LANES.includes(row.lane) && typeof row.slotId === 'string' && !slots.has(row.slotId) && typeof row.attemptId === 'string', 'INVALID_SCHEDULE_RECEIPT');
    check(['reserved', 'succeeded', 'failed', 'timed_out', 'abandoned'].includes(row.status), 'INVALID_SCHEDULE_STATUS');
    check(typeof row.scheduleKey === 'string' && Number.isSafeInteger(row.ordinal), 'INVALID_SCHEDULE_SLOT');
    time(row.reservedAt); time(row.leaseUntil);
    if (row.status !== 'reserved') time(row.completedAt);
    slots.add(row.slotId);
  }
  return state;
}
function atomicWrite(filename, state) {
  const temp = `${filename}.${crypto.randomUUID()}.tmp`;
  let fd;
  try {
    fd = fs.openSync(temp, 'wx', 0o600); fs.writeFileSync(fd, `${JSON.stringify(state, null, 2)}\n`);
    fs.fsyncSync(fd); fs.closeSync(fd); fd = undefined; fs.renameSync(temp, filename);
  } finally {
    if (fd !== undefined) fs.closeSync(fd);
    if (fs.existsSync(temp)) fs.unlinkSync(temp);
  }
}

export class FileScheduleStore {
  constructor(directory) { this.directory = directory; }
  filename() { return path.join(this.directory, 'scheduler-state.json'); }
  locked(fn) {
    fs.mkdirSync(this.directory, { recursive: true, mode: 0o700 });
    return withFileLock(path.join(this.directory, '.scheduler.lock'), fn);
  }
  read() { return validState(JSON.parse(fs.readFileSync(this.filename(), 'utf8'))); }
  write(state) { atomicWrite(this.filename(), validState(state)); }
  initialize() {
    return this.locked(() => {
      check(!fs.existsSync(this.filename()), 'STORE_EXISTS');
      const state = emptyState(); this.write(state); return clone(state);
    });
  }
  load() { return this.locked(() => clone(this.read())); }
  commit(expectedRevision, next) {
    return this.locked(() => {
      const state = this.read();
      check(state.revision === expectedRevision && next.revision === expectedRevision + 1, 'STORE_CONFLICT');
      this.write(next); return clone(next);
    });
  }
  // Synchronous read/change/write under one short file lock. No host code or await
  // is allowed here. It is the transactional equivalent of revision CAS.
  transaction(change) {
    return this.locked(() => {
      const state = this.read(), next = clone(state);
      const outcome = change(next);
      if (outcome.changed) { next.revision = state.revision + 1; this.write(next); }
      return clone(outcome.result);
    });
  }
}

function reserve(store, lane, slot, at, policy) {
  return store.transaction(state => {
    let changed = false;
    for (const row of state.attempts) {
      if (row.lane === lane && row.status === 'reserved' && time(row.leaseUntil) <= time(at)) {
        Object.assign(row, { status: 'abandoned', completedAt: at, outcomeCode: 'LEASE_EXPIRED' }); changed = true;
      }
    }
    const existing = state.attempts.find(row => row.slotId === slot.slotId);
    if (existing) return { changed, result: { lane, slotId: slot.slotId, status: existing.status === 'reserved' ? 'busy' : 'quiet', reason: 'slot_already_attempted' } };
    if (state.attempts.some(row => row.lane === lane && ['reserved', 'timed_out'].includes(row.status) && time(row.leaseUntil) > time(at))) {
      return { changed, result: { lane, slotId: slot.slotId, status: 'busy', reason: 'lane_leased' } };
    }
    const watermark = state.watermarks[slot.scheduleKey];
    if (watermark !== undefined && watermark >= slot.ordinal) {
      return { changed, result: { lane, slotId: slot.slotId, status: 'quiet', reason: watermark === slot.ordinal ? 'slot_already_attempted' : 'past_slot' } };
    }
    const row = { lane, ...slot, attemptId: crypto.randomUUID(), status: 'reserved', reservedAt: at,
      leaseUntil: new Date(time(at) + policy.leaseMs).toISOString() };
    state.attempts.push(row);
    state.watermarks[slot.scheduleKey] = slot.ordinal;
    trimReceipts(state, at, policy);
    return { changed: true, result: clone(row) };
  });
}
function outcomeCode(result) {
  // Store receipts and coarse machine codes, never generated text, memories or
  // arbitrary exception messages that may contain private source material.
  const code = value => typeof value === 'string' && /^[a-zA-Z0-9_-]{1,80}$/.test(value);
  if (typeof result?.committed === 'boolean') return result.committed ? 'COMMITTED' : code(result.reason) ? result.reason : 'NOT_COMMITTED';
  return code(result?.status) ? result.status : 'COMPLETED';
}
function trimReceipts(state, at, policy) {
  // Active leases survive compaction. Watermarks retain at-most-once slot history
  // even after old terminal receipts leave the bounded diagnostic ring.
  const active = row => row.status === 'reserved' || (row.status === 'timed_out' && time(row.leaseUntil) > time(at));
  const terminal = state.attempts.filter(row => !active(row));
  const keep = new Set(terminal.slice(-policy.maxReceipts).map(row => row.attemptId));
  state.attempts = state.attempts.filter(row => active(row) || keep.has(row.attemptId));
}
async function invoke(runtime, lane, row, at, policy) {
  const controller = new AbortController();
  let timer;
  try {
    const result = await Promise.race([
      Promise.resolve().then(() => runtime[METHODS[lane]](at, { signal: controller.signal, slotId: row.slotId })),
      new Promise((_, reject) => { timer = setTimeout(() => { controller.abort(); reject(Object.assign(new Error('JOB_TIMEOUT'), { code: 'JOB_TIMEOUT' })); }, policy.jobTimeoutMs); })
    ]);
    const stopped = runtime.stopOnFailure && !['complete', 'idle', 'quiet', 'ready'].includes(result?.status);
    return { status: stopped || result?.status === 'failed' ? 'failed' : 'succeeded', outcomeCode: outcomeCode(result) };
  } catch (error) {
    return { status: error?.code === 'JOB_TIMEOUT' ? 'timed_out' : 'failed', outcomeCode: error?.code === 'JOB_TIMEOUT' ? 'JOB_TIMEOUT' : 'JOB_FAILED' };
  } finally { clearTimeout(timer); }
}

export class CompanionScheduler {
  constructor(store, runtime, policy = {}, defaults = DEFAULT_SCHEDULE_POLICY) { this.store = store; this.runtime = runtime; this.policy = policyFor(policy, defaults); }
  async runLane(lane, slot, clock) {
    let row;
    try { row = reserve(this.store, lane, slot, clock(), this.policy); } catch (error) {
      if (['STORE_LOCKED', 'STORE_CONFLICT'].includes(error.message)) return { lane, slotId: slot.slotId, status: 'busy', reason: 'concurrent_tick' };
      throw error;
    }
    if (row.status !== 'reserved') return row;
    const outcome = await invoke(this.runtime, lane, row, row.reservedAt, this.policy);
    // Persist completion independently in each lane. Brief filesystem contention
    // gets a bounded retry; host work itself is never repeated by this retry.
    for (let attempt = 0; attempt < 20; attempt++) {
      try {
        return this.store.transaction(state => {
          const current = state.attempts.find(item => item.attemptId === row.attemptId);
          if (!current || current.status !== 'reserved') return { changed: false, result: { lane, slotId: row.slotId, status: 'quiet', reason: 'lease_no_longer_owned' } };
          Object.assign(current, outcome, { completedAt: clock() });
          trimReceipts(state, current.completedAt, this.policy);
          return { changed: true, result: { lane, slotId: row.slotId, ...outcome } };
        });
      } catch (error) {
        if (!['STORE_LOCKED', 'STORE_CONFLICT'].includes(error.message)) throw error;
        if (attempt < 19) await new Promise(resolve => setTimeout(resolve, 5));
      }
    }
    // The durable reservation still prevents same-slot repetition. A later tick
    // will abandon it after its lease; it cannot safely reconstruct a lost result.
    return { lane, slotId: row.slotId, status: 'busy', reason: 'receipt_write_pending' };
  }
  async runDue(at) {
    const clock = clockFor(at), instant = clock();
    const results = [];
    // These are independent schedule slots, but their data has dependencies.
    // Finish source writes before taking a reflection snapshot, then decide on
    // contact from the resulting MIND. Parallel lanes otherwise invalidate their
    // own snapshots and consume cognitive budgets for avoidable CAS failures.
    let dependencyBusy = false;
    for (const lane of Object.keys(this.policy.lanes)) {
      if (!this.policy.lanes[lane].enabled) { results.push({ lane, status: 'quiet', reason: 'disabled' }); continue; }
      if (typeof this.runtime?.[METHODS[lane]] !== 'function') { results.push({ lane, status: 'unconfigured', reason: 'host_method_required' }); continue; }
      const slot = dueSlot(lane, instant, this.policy);
      if (!slot) { results.push({ lane, status: 'quiet', reason: 'not_due' }); continue; }
      // Another runner can own an upstream lane. Do not start downstream work
      // while that runner is still changing its input; no downstream slot or
      // model budget is reserved by this deferral.
      if (dependencyBusy) { results.push({ lane, slotId: slot.slotId, status: 'busy', reason: 'dependency_in_progress' }); continue; }
      const result = await this.runLane(lane, slot, clock);
      results.push(result);
      if (result.status === 'busy' || (this.runtime.stopOnFailure && ['failed','timed_out'].includes(result.status))) dependencyBusy = true;
      // A completed failure has its own receipt and does not prevent subsequent
      // lanes from using the last valid state. Each invocation is still bounded.
    }
    return { at: instant, results };
  }
}

/** Core scheduling has three memory lanes; it has no wake or reflection lane. */
export class MemoryScheduler extends CompanionScheduler {
  constructor(store, runtime, policy = {}) { super(store, runtime, policy, DEFAULT_MEMORY_SCHEDULE_POLICY); }
}

// A dead process's valid lock can be recovered. A live or malformed lock is not
// stolen. Job reservations retain their own at-most-once slot semantics.
// Runtime callbacks must honor AbortSignal; promises cannot forcibly stop host code.
