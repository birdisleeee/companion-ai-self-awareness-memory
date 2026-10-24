// Embed in an existing agent. The host supplies trusted context and transport callbacks.
// This module has no network client, provider dependency, recipient discovery or scheduler.
import fs from 'node:fs';
import path from 'node:path';
import crypto from 'node:crypto';

export const DEFAULT_PROACTIVE_POLICY = Object.freeze({
  enabled: true,
  timezone: 'UTC',
  contactWindow: Object.freeze({ start: '09:00', end: '21:00' }),
  quietPeriodMs: 30 * 60000,
  cooldownMs: 6 * 3600000,
  maxAttemptsPerDay: 2,
  reasonWindowMs: 86400000,
  outboxTtlMs: 30 * 60000,
  composeTimeoutMs: 30000,
  deliveryTimeoutMs: 30000,
  validationTimeoutMs: 10000,
  lookupTimeoutMs: 10000,
  lookupIntervalMs: 60000,
  reservationLeaseMs: 60000,
  sendingLeaseMs: 60000,
  maxMessageChars: 1600
});

const clone = value => structuredClone(value);
const hash = value => crypto.createHash('sha256').update(JSON.stringify(value)).digest('hex');
const check = (value, code) => { if (!value) throw new Error(code); };
const nonempty = (value, max = 200) => typeof value === 'string' && value.trim().length > 0 && value.length <= max;
const states = ['reserved', 'ready', 'sending', 'sent', 'unknown', 'expired'];
function timestamp(value) {
  check(typeof value === 'string' && Number.isFinite(Date.parse(value)), 'INVALID_TIME');
  return Date.parse(value);
}
const iso = value => new Date(timestamp(value)).toISOString();
function identity(target) {
  check(target && ['scopeId', 'channel', 'recipientId'].every(k => nonempty(target[k])), 'INVALID_TARGET');
  return Object.fromEntries(['scopeId', 'channel', 'recipientId'].map(k => [k, target[k]]));
}
const sameTarget = (a, b) => ['scopeId', 'channel', 'recipientId'].every(k => a[k] === b[k]);
const minutes = value => {
  check(typeof value === 'string' && /^(?:[01]\d|2[0-3]):[0-5]\d$/.test(value), 'INVALID_CONTACT_WINDOW');
  const [h, m] = value.split(':').map(Number);
  return h * 60 + m;
};
function policyFor(overrides) {
  const p = { ...DEFAULT_PROACTIVE_POLICY, ...overrides,
    contactWindow: { ...DEFAULT_PROACTIVE_POLICY.contactWindow, ...overrides?.contactWindow } };
  check(typeof p.enabled === 'boolean', 'INVALID_POLICY');
  for (const [key, value] of Object.entries(p)) {
    if (['enabled', 'timezone', 'contactWindow'].includes(key)) continue;
    check(Number.isSafeInteger(value) && value > 0, 'INVALID_POLICY');
  }
  minutes(p.contactWindow.start); minutes(p.contactWindow.end);
  check(p.reservationLeaseMs > p.composeTimeoutMs && p.sendingLeaseMs > p.deliveryTimeoutMs, 'INVALID_LEASE');
  try { new Intl.DateTimeFormat('en', { timeZone: p.timezone }).format(); } catch { throw new Error('INVALID_TIMEZONE'); }
  return p;
}
function localTime(at, timezone) {
  const values = Object.fromEntries(new Intl.DateTimeFormat('en-CA', {
    timeZone: timezone, year: 'numeric', month: '2-digit', day: '2-digit',
    hour: '2-digit', minute: '2-digit', hourCycle: 'h23'
  }).formatToParts(new Date(timestamp(at))).map(part => [part.type, part.value]));
  return { day: `${values.year}-${values.month}-${values.day}`, minute: Number(values.hour) * 60 + Number(values.minute) };
}
function inWindow(at, p) {
  const now = localTime(at, p.timezone).minute, start = minutes(p.contactWindow.start), end = minutes(p.contactWindow.end);
  return start === end || (start < end ? now >= start && now < end : now >= start || now < end);
}
function createState() { return { schemaVersion: 1, revision: 0, binding: null, outbox: [] }; }
function validateState(state) {
  check(state?.schemaVersion === 1 && Number.isSafeInteger(state.revision) && state.revision >= 0 && Array.isArray(state.outbox), 'INVALID_STORE');
  if (state.binding) identity(state.binding);
  const ids = new Set();
  for (const row of state.outbox) {
    check(state.binding && sameTarget(row, state.binding), 'INVALID_STORE_BINDING');
    check(nonempty(row.id) && row.id === row.idempotencyKey && !ids.has(row.id) && states.includes(row.status), 'INVALID_OUTBOX');
    check(nonempty(row.reasonId) && Array.isArray(row.sourceRefs), 'INVALID_OUTBOX');
    timestamp(row.createdAt); timestamp(row.expiresAt);
    if (['ready', 'sending', 'sent', 'unknown'].includes(row.status)) check(nonempty(row.text, 100000), 'INVALID_OUTBOX');
    if (row.status === 'sending') timestamp(row.sendingAt);
    if (row.status === 'sent') check(nonempty(row.deliveryId) && nonempty(row.sentAt), 'INVALID_RECEIPT');
    ids.add(row.id);
  }
  return state;
}
function atomicWrite(filename, content) {
  const temp = `${filename}.${crypto.randomUUID()}.tmp`;
  let fd;
  try {
    fd = fs.openSync(temp, 'wx', 0o600);
    fs.writeFileSync(fd, content); fs.fsyncSync(fd); fs.closeSync(fd); fd = undefined;
    fs.renameSync(temp, filename);
  } finally {
    if (fd !== undefined) fs.closeSync(fd);
    if (fs.existsSync(temp)) fs.unlinkSync(temp);
  }
}

// One canonical snapshot; compare-and-swap prevents two ticks reserving the same work.
// A process-crash lock is deliberately not stolen. Stop writers, inspect the snapshot,
// then remove the empty .proactive.lock file before recovery; never remove a live lock.
export class FileProactiveStore {
  constructor(directory) { this.directory = directory; }
  locked(fn) {
    fs.mkdirSync(this.directory, { recursive: true, mode: 0o700 });
    const lock = path.join(this.directory, '.proactive.lock');
    let fd;
    try { fd = fs.openSync(lock, 'wx', 0o600); } catch (error) {
      if (error.code === 'EEXIST') throw new Error('STORE_LOCKED');
      throw error;
    }
    try { return fn(); } finally { fs.closeSync(fd); fs.unlinkSync(lock); }
  }
  initialize() {
    return this.locked(() => {
      check(!fs.existsSync(this.filename()), 'STORE_EXISTS');
      const state = createState(); this.write(state); return clone(state);
    });
  }
  filename() { return path.join(this.directory, 'proactive-state.json'); }
  read() { return validateState(JSON.parse(fs.readFileSync(this.filename(), 'utf8'))); }
  write(state) { validateState(state); atomicWrite(this.filename(), `${JSON.stringify(state, null, 2)}\n`); }
  load() { return this.locked(() => clone(this.read())); }
  commit(expectedRevision, nextState) {
    return this.locked(() => {
      const current = this.read();
      check(current.revision === expectedRevision && nextState.revision === expectedRevision + 1, 'STORE_CONFLICT');
      if (current.binding) check(nextState.binding && sameTarget(current.binding, nextState.binding), 'STORE_BINDING_IMMUTABLE');
      this.write(nextState); return clone(nextState);
    });
  }
}

function abortIf(signal) { if (signal?.aborted) throw new Error('OPERATION_ABORTED'); }
async function bounded(callback, args, timeoutMs, code, signal) {
  abortIf(signal);
  const controller = new AbortController();
  let timer, onAbort;
  try {
    return await Promise.race([
      Promise.resolve().then(() => { abortIf(signal); return callback(clone(args), controller.signal); }),
      new Promise((_, reject) => { timer = setTimeout(() => {
        controller.abort(); reject(new Error(code));
      }, timeoutMs); }),
      new Promise((_, reject) => {
        onAbort = () => { controller.abort(); reject(new Error('OPERATION_ABORTED')); };
        signal?.addEventListener('abort', onAbort, { once: true });
      })
    ]);
  } finally { clearTimeout(timer); signal?.removeEventListener('abort', onAbort); }
}
function clockFor(at) {
  if (typeof at === 'function') return () => iso(at());
  const start = timestamp(at ?? new Date().toISOString()), monotonicStart = performance.now();
  return () => new Date(start + performance.now() - monotonicStart).toISOString();
}
function gate(state, context, at, p, { budget = true } = {}) {
  const now = timestamp(at);
  if (!context.userLastActivityAt) return 'activity_unknown';
  let activity;
  try { activity = timestamp(context.userLastActivityAt); } catch { return 'activity_unknown'; }
  if (activity > now) return 'activity_unknown';
  if (now - activity < p.quietPeriodMs) return 'user_active';
  if (!inWindow(at, p)) return 'outside_contact_window';
  const sent = state.outbox.filter(row => row.status === 'sent');
  if (sent.some(row => now - timestamp(row.sentAt) < p.cooldownMs)) return 'cooldown';
  if (budget) {
    const today = localTime(at, p.timezone).day;
    if (state.outbox.filter(row => localTime(row.createdAt, p.timezone).day === today).length >= p.maxAttemptsPerDay) return 'daily_budget';
  }
  return null;
}
function confirmedReceipt(result, row) {
  return result && result.status === 'sent' && nonempty(result.deliveryId) && result.idempotencyKey === row.idempotencyKey;
}
function currentReason(context, row, at) {
  return Array.isArray(context.reasons) && context.reasons.some(reason => {
    if (reason?.id !== row.reasonId || reason.meaningful !== true || reason.text !== row.reason ||
        !Array.isArray(reason.sourceRefs) || hash([...reason.sourceRefs].sort()) !== hash([...row.sourceRefs].sort())) return false;
    try {
      return (!reason.expiresAt || timestamp(reason.expiresAt) > timestamp(at)) &&
        (!reason.notBefore || timestamp(reason.notBefore) <= timestamp(at));
    } catch { return false; }
  });
}

export class ProactiveEngine {
  constructor(store, { compose, deliver, lookupDelivery, validateSources, target } = {}, policy = {}) {
    this.store = store;
    this.callbacks = { compose, deliver, lookupDelivery, validateSources };
    // Target is constructor configuration supplied by the host, never compose output.
    this.target = target ? identity(target) : null;
    this.policy = policyFor(policy);
  }
  update(state, mutate) {
    const next = clone(state); mutate(next); next.revision++;
    return this.store.commit(state.revision, next);
  }
  changeRow(state, id, fields) {
    return this.update(state, next => Object.assign(next.outbox.find(row => row.id === id), clone(fields)));
  }
  async tick(context, at, { signal } = {}) {
    abortIf(signal);
    const clock = clockFor(at), p = this.policy;
    if (!p.enabled) return { status: 'quiet', reason: 'disabled' };
    if (!this.target || typeof this.callbacks.deliver !== 'function' || typeof this.callbacks.compose !== 'function') {
      return { status: 'unconfigured', reason: 'host_callbacks_and_target_required' };
    }
    let requested;
    try { requested = identity(context); } catch { return { status: 'quiet', reason: 'target_mismatch' }; }
    if (!sameTarget(this.target, requested)) return { status: 'quiet', reason: 'target_mismatch' };
    try { return await this.run(clone(context), clock, signal); } catch (error) {
      if (['STORE_LOCKED', 'STORE_CONFLICT'].includes(error.message)) return { status: 'busy', reason: 'concurrent_tick' };
      throw error;
    }
  }
  async run(context, clock, signal) {
    abortIf(signal);
    const p = this.policy;
    let state = this.store.load(), at = clock();
    if (state.binding && !sameTarget(state.binding, this.target)) return { status: 'quiet', reason: 'store_scope_mismatch' };
    // Reserved/ready rows have no external side effect and can expire safely.
    const expired = state.outbox.filter(row =>
      (['reserved', 'ready'].includes(row.status) && timestamp(row.expiresAt) <= timestamp(at)) ||
      (row.status === 'reserved' && timestamp(at) - timestamp(row.createdAt) >= p.reservationLeaseMs));
    if (expired.length) state = this.update(state, next => {
      for (const row of next.outbox) if (expired.some(e => e.id === row.id)) Object.assign(row, { status: 'expired', resolution: 'ttl_or_reservation_lease', resolvedAt: at });
    });
    const active = state.outbox.find(row => ['reserved', 'ready', 'sending', 'unknown'].includes(row.status));
    if (active) {
      if (active.status === 'reserved') return { status: 'busy', reason: 'composition_in_progress', outboxId: active.id };
      if (active.status === 'sending') {
        if (timestamp(at) - timestamp(active.sendingAt) < p.sendingLeaseMs) return { status: 'busy', reason: 'delivery_in_progress', outboxId: active.id };
        state = this.changeRow(state, active.id, { status: 'unknown', uncertainty: 'delivery_lease_elapsed' });
      }
      const row = state.outbox.find(item => item.id === active.id);
      if (row.status === 'unknown') return this.reconcile(state, row, clock, signal);
      return this.send(state, row, context, clock, signal);
    }
    const blocked = gate(state, context, at, p);
    if (blocked) return { status: 'quiet', reason: blocked };
    const reasons = Array.isArray(context.reasons) ? context.reasons : [];
    let candidate, key;
    for (const reason of reasons) {
      if (reason?.meaningful !== true || !nonempty(reason.id) || !nonempty(reason.text, 4000) ||
          !Array.isArray(reason.sourceRefs) || reason.sourceRefs.length === 0 || !reason.sourceRefs.every(ref => nonempty(ref))) continue;
      let due = true;
      try {
        if (reason.notBefore && timestamp(reason.notBefore) > timestamp(at)) due = false;
        if (reason.expiresAt && timestamp(reason.expiresAt) <= timestamp(at)) due = false;
      } catch { due = false; }
      if (!due) continue;
      const idempotencyKey = hash({ target: this.target, reasonId: reason.id, window: Math.floor(timestamp(at) / p.reasonWindowMs) });
      // A successful contact consumes this reason. A genuinely new development
      // needs its own stable reason/version ID, rather than repeating every day.
      if (state.outbox.some(row => row.id === idempotencyKey || (row.reasonId === reason.id && row.status === 'sent'))) continue;
      candidate = reason; key = idempotencyKey; break;
    }
    if (!candidate) return { status: 'quiet', reason: 'no_meaningful_reason' };
    const expiry = Math.min(timestamp(at) + p.outboxTtlMs, candidate.expiresAt ? timestamp(candidate.expiresAt) : Infinity);
    const row = { ...clone(this.target), id: key, idempotencyKey: key, reasonId: candidate.id,
      sourceRefs: clone(candidate.sourceRefs), reason: candidate.text, status: 'reserved',
      createdAt: at, expiresAt: new Date(expiry).toISOString() };
    // Failed, declined and timed-out composition attempts consume the same daily budget.
    state = this.update(state, next => { next.binding ??= clone(this.target); next.outbox.push(row); });
    let draft;
    try {
      draft = await bounded(this.callbacks.compose, {
        at, reason: clone(candidate), mind: context.mind ?? null, memories: context.memories ?? [],
        maxMessageChars: p.maxMessageChars
      }, p.composeTimeoutMs, 'COMPOSE_TIMEOUT', signal);
      abortIf(signal);
      check(draft && typeof draft.send === 'boolean' && nonempty(draft.reason, 1000), 'INVALID_DRAFT');
      if (draft.send) check(nonempty(draft.text, p.maxMessageChars), 'INVALID_DRAFT');
    } catch {
      state = this.store.load();
      if (state.outbox.find(item => item.id === row.id)?.status === 'reserved') this.changeRow(state, row.id, { status: 'expired', resolution: 'composition_failed', resolvedAt: clock() });
      return { status: 'quiet', reason: signal?.aborted ? 'aborted' : 'composition_failed', outboxId: row.id };
    }
    state = this.store.load();
    const reserved = state.outbox.find(item => item.id === row.id);
    if (reserved?.status !== 'reserved') return { status: 'quiet', reason: 'reservation_expired', outboxId: row.id };
    at = clock();
    if (!draft.send || timestamp(at) >= timestamp(row.expiresAt)) {
      this.changeRow(state, row.id, { status: 'expired', resolution: draft.send ? 'ttl' : 'declined', compositionReason: draft.reason, resolvedAt: at });
      return { status: 'quiet', reason: draft.send ? 'expired' : 'declined', outboxId: row.id };
    }
    state = this.changeRow(state, row.id, { status: 'ready', text: draft.text, compositionReason: draft.reason, composedAt: at });
    return this.send(state, state.outbox.find(item => item.id === row.id), context, clock, signal);
  }
  async send(state, row, context, clock, signal) {
    abortIf(signal);
    const p = this.policy;
    let at = clock();
    if (timestamp(at) >= timestamp(row.expiresAt)) {
      this.changeRow(state, row.id, { status: 'expired', resolution: 'ttl', resolvedAt: at });
      return { status: 'quiet', reason: 'expired', outboxId: row.id };
    }
    if (!currentReason(context, row, at)) {
      this.changeRow(state, row.id, { status: 'expired', resolution: 'reason_invalidated', resolvedAt: at });
      return { status: 'quiet', reason: 'reason_invalidated', outboxId: row.id };
    }
    // Check policy again after composition and on restart; an existing reservation
    // has already paid the daily attempt budget and must not count a second time.
    const blocked = gate(state, context, at, p, { budget: false });
    if (blocked) return { status: 'quiet', reason: blocked, outboxId: row.id };
    if (this.callbacks.validateSources) {
      let valid = false;
      try { valid = await bounded(this.callbacks.validateSources, {
        target: clone(this.target), reasonId: row.reasonId, sourceRefs: row.sourceRefs,
        text: row.text, expiresAt: row.expiresAt
      }, p.validationTimeoutMs, 'VALIDATION_TIMEOUT', signal); } catch { /* Fail closed before delivery. */ }
      state = this.store.load();
      const current = state.outbox.find(item => item.id === row.id);
      if (current?.status !== 'ready') return { status: 'busy', reason: 'outbox_changed', outboxId: row.id };
      at = clock();
      if (valid !== true || timestamp(at) >= timestamp(row.expiresAt)) {
        this.changeRow(state, row.id, { status: 'expired', resolution: valid === true ? 'ttl' : 'sources_invalidated', resolvedAt: at });
        return { status: 'quiet', reason: valid === true ? 'expired' : 'sources_invalidated', outboxId: row.id };
      }
    }
    at = clock();
    const blockedAfterValidation = gate(state, context, at, p, { budget: false });
    if (blockedAfterValidation) return { status: 'quiet', reason: blockedAfterValidation, outboxId: row.id };
    abortIf(signal);
    state = this.changeRow(state, row.id, { status: 'sending', sendingAt: at });
    let result;
    try {
      result = await bounded(this.callbacks.deliver, {
        target: clone(this.target), text: row.text, idempotencyKey: row.idempotencyKey,
        reasonId: row.reasonId, expiresAt: row.expiresAt
      }, p.deliveryTimeoutMs, 'DELIVERY_TIMEOUT', signal);
    } catch { /* A timeout or thrown error cannot prove that the transport sent nothing. */ }
    state = this.store.load();
    const current = state.outbox.find(item => item.id === row.id);
    if (!['sending', 'unknown'].includes(current.status)) return { status: current.status, outboxId: row.id };
    if (confirmedReceipt(result, row)) {
      this.changeRow(state, row.id, { status: 'sent', deliveryId: result.deliveryId, sentAt: clock() });
      return { status: 'sent', deliveryId: result.deliveryId, outboxId: row.id };
    }
    // A host can reject before invoking its transport (for example, a live source
    // revision changed). This is distinct from a transport error or missing receipt.
    if (result?.status === 'rejected_before_send' && result.idempotencyKey === row.idempotencyKey && nonempty(result.reason, 1000)) {
      this.changeRow(state, row.id, { status: 'expired', resolution: 'host_rejected_before_send', rejectionReason: result.reason, resolvedAt: clock() });
      return { status: 'quiet', reason: 'host_rejected_before_send', outboxId: row.id };
    }
    this.changeRow(state, row.id, { status: 'unknown', uncertainty: 'no_confirmed_receipt' });
    return { status: 'unknown', reason: 'delivery_unresolved', outboxId: row.id };
  }
  async reconcile(state, row, clock, signal) {
    abortIf(signal);
    const at = clock(), p = this.policy;
    if (typeof this.callbacks.lookupDelivery !== 'function') return { status: 'unknown', reason: 'delivery_unresolved', outboxId: row.id };
    if (row.lastLookupAt && timestamp(at) - timestamp(row.lastLookupAt) < p.lookupIntervalMs) {
      return { status: 'unknown', reason: 'reconciliation_cooldown', outboxId: row.id };
    }
    // Reserve a lookup through CAS as well, preventing concurrent reconciliation.
    state = this.changeRow(state, row.id, { lastLookupAt: at });
    let receipt;
    try { receipt = await bounded(this.callbacks.lookupDelivery, {
      target: clone(this.target), idempotencyKey: row.idempotencyKey
    }, p.lookupTimeoutMs, 'LOOKUP_TIMEOUT', signal); } catch { /* Remain unknown. */ }
    if (!confirmedReceipt(receipt, row)) return { status: 'unknown', reason: 'delivery_unresolved', outboxId: row.id };
    state = this.store.load();
    const current = state.outbox.find(item => item.id === row.id);
    if (current.status === 'sent') return { status: 'sent', deliveryId: current.deliveryId, outboxId: row.id };
    this.changeRow(state, row.id, { status: 'sent', deliveryId: receipt.deliveryId, sentAt: clock(), reconciledAt: clock() });
    return { status: 'sent', deliveryId: receipt.deliveryId, outboxId: row.id };
  }
}
