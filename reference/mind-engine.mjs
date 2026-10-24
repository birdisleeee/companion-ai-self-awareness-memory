// Mechanism reference for an EXISTING agent, not a standalone chatbot or provider client.
// All time and reflection outputs are supplied by the host. No network or message delivery.
import fs from 'node:fs';
import path from 'node:path';
import crypto from 'node:crypto';

export const DEFAULT_POLICY = Object.freeze({
  minIntervalMs: 3600000, maxIntervalMs: 7 * 86400000,
  maxCyclesPer24h: 4, maxFocuses: 3, maxUnderstanding: 6, maxQuestions: 6,
  reflectionTimeoutMs: 60000
});
const clone = value => structuredClone(value);
const hash = value => crypto.createHash('sha256').update(JSON.stringify(value)).digest('hex');
const iso = value => new Date(time(value)).toISOString();
function time(value) {
  if (typeof value !== 'string' || !Number.isFinite(Date.parse(value))) throw new Error('INVALID_TIME');
  return Date.parse(value);
}
function check(ok, code) { if (!ok) throw new Error(code); }
function text(value, max = 1200) { return typeof value === 'string' && value.trim().length > 0 && value.length <= max; }
function exact(object, keys) {
  check(object && typeof object === 'object' && !Array.isArray(object), 'INVALID_OBJECT');
  check(Object.keys(object).length === keys.length && keys.every(k => Object.hasOwn(object, k)), 'INVALID_FIELDS');
}
function policyFor(overrides = {}) {
  const p = { ...DEFAULT_POLICY, ...overrides };
  for (const n of Object.values(p)) check(Number.isSafeInteger(n) && n > 0, 'INVALID_POLICY');
  check(p.maxIntervalMs >= p.minIntervalMs, 'INVALID_POLICY');
  check(p.reflectionTimeoutMs <= p.minIntervalMs, 'INVALID_POLICY');
  return p;
}
const lists = ['focuses', 'selfUnderstanding', 'openQuestions'];
const live = item => item.status === 'active' || item.status === 'waiting';
const liveEvidence = state => new Map(state.evidence.filter(e => e.active).map(e => [e.id, e]));
const allItems = mind => lists.flatMap(k => mind[k]);

export function createState(at) {
  return {
    schemaVersion: 1, revision: 0, evidenceRevision: 0, evidence: [],
    mind: { revision: 0, evaluatedAt: null, nextReviewAt: iso(at), dirty: false,
      focuses: [], selfUnderstanding: [], openQuestions: [], closedThreads: [], summary: '', unchangedCycles: 0 },
    audit: []
  };
}

export function addEvidence(state, input, at) {
  exact(input, ['id', 'kind', 'text', 'sourceRefs']);
  check(text(input.id, 100) && /^[a-zA-Z0-9_-]+$/.test(input.id), 'INVALID_EVIDENCE_ID');
  check(['event', 'memory'].includes(input.kind) && text(input.text, 8000), 'INVALID_EVIDENCE');
  check(!state.evidence.some(e => e.id === input.id), 'DUPLICATE_EVIDENCE_ID');
  const sources = liveEvidence(state);
  check(Array.isArray(input.sourceRefs) && input.sourceRefs.every(id => sources.has(id)), 'INVALID_SOURCE');
  // Memories retain lineage, including attributed subjective or tentative reports.
  // An authorized source does not independently verify the truth of its content.
  check(input.kind !== 'memory' || input.sourceRefs.length > 0, 'MEMORY_NEEDS_LINEAGE');
  const next = clone(state);
  next.evidence.push({ ...clone(input), active: true, at: iso(at) });
  next.evidenceRevision++;
  next.revision++;
  next.mind.dirty = true;
  next.audit.push({ type: 'evidence_added', id: input.id, at: iso(at), revision: next.revision });
  return next;
}

export function invalidateEvidence(state, sourceId, at) {
  check(state.evidence.some(e => e.id === sourceId && e.active), 'SOURCE_NOT_ACTIVE');
  const next = clone(state);
  const invalid = new Set([sourceId]);
  // Transitive invalidation prevents an extracted memory reintroducing a revoked event.
  let changed = true;
  while (changed) {
    changed = false;
    for (const e of next.evidence) {
      if (e.active && !invalid.has(e.id) && e.sourceRefs.some(id => invalid.has(id))) {
        invalid.add(e.id); changed = true;
      }
    }
  }
  for (const e of next.evidence) if (invalid.has(e.id)) { e.active = false; e.invalidatedAt = iso(at); }
  for (const item of allItems(next.mind)) {
    if (item.sourceRefs.some(id => invalid.has(id))) item.status = 'invalidated';
  }
  next.mind.closedThreads = next.mind.closedThreads.filter(i => !i.sourceRefs.some(id => invalid.has(id)));
  // A free-text summary cannot be safely edited by substring removal: retract it wholesale.
  next.mind.summary = '';
  next.mind.dirty = true;
  next.mind.revision++;
  next.evidenceRevision++;
  next.revision++;
  next.audit.push({ type: 'evidence_invalidated', ids: [...invalid], at: iso(at), revision: next.revision });
  return next;
}

export function prepareReflection(state, at, overrides = {}) {
  const p = policyFor(overrides), t = time(at), mind = state.mind;
  const sources = liveEvidence(state);
  const supported = allItems(mind).filter(i => live(i) && i.sourceRefs.every(id => sources.has(id)));
  const hasEvidence = sources.size > 0;
  const due = supported.some(i => time(i.nextReviewAt) <= t) ||
    (supported.length > 0 && time(mind.nextReviewAt) <= t);
  if (!hasEvidence && !mind.dirty) return { ready: false, reason: 'empty' };
  if (!mind.dirty && !due) return { ready: false, reason: supported.length ? 'not_due' : 'quiet' };
  const started = new Set(state.audit.filter(a => a.type === 'reflection_started').map(a => a.batchId));
  const attempts = state.audit.filter(a => a.type === 'reflection_started' ||
    (a.type === 'reflection_committed' && !started.has(a.batchId)));
  const lastAttempt = attempts.at(-1)?.at ?? mind.evaluatedAt;
  if (lastAttempt && t - time(lastAttempt) < p.minIntervalMs) return { ready: false, reason: 'cooldown' };
  const recent = attempts.filter(a => t - time(a.at) >= 0 && t - time(a.at) < 86400000);
  if (recent.length >= p.maxCyclesPer24h) return { ready: false, reason: 'budget' };
  const cause = mind.dirty ? 'evidence_changed' : 'self_review_due';
  const ticket = { baseRevision: state.revision, evidenceRevision: state.evidenceRevision,
    cause, preparedAt: iso(at), snapshotHash: hash(state) };
  ticket.batchId = hash(ticket);
  return { ready: true, ticket, context: {
    baseRevision: state.revision, evidenceRevision: state.evidenceRevision, cause,
    at: iso(at), currentMind: mindContext(state), evidence: clone([...sources.values()]),
    closedThreads: clone(mind.closedThreads.filter(i => i.sourceRefs.every(id => sources.has(id)))),
    limits: p
  } };
}

function validateItem(item, state, at, p) {
  exact(item, ['id', 'text', 'sourceRefs', 'epistemicStatus', 'status', 'nextStep', 'nextReviewAt']);
  check(text(item.id, 100) && /^[a-zA-Z0-9_-]+$/.test(item.id) && text(item.text), 'INVALID_ITEM');
  check(['hypothesis', 'intention'].includes(item.epistemicStatus), 'MIND_IS_NOT_FACT_STORE');
  check(['active', 'waiting', 'resolved', 'dropped'].includes(item.status), 'INVALID_STATUS');
  const sources = liveEvidence(state);
  check(Array.isArray(item.sourceRefs) && item.sourceRefs.length > 0 && item.sourceRefs.length <= 20 &&
    new Set(item.sourceRefs).size === item.sourceRefs.length && item.sourceRefs.every(id => sources.has(id)), 'INVALID_SOURCE');
  exact(item.nextStep, ['kind', 'note']);
  check(['recall', 'compare', 'reconsider', 'wait'].includes(item.nextStep.kind) && text(item.nextStep.note, 600), 'EXTERNAL_ACTION_FORBIDDEN');
  const delay = time(item.nextReviewAt) - time(at);
  check(delay >= p.minIntervalMs && delay <= p.maxIntervalMs, 'INVALID_REVIEW_TIME');
}

export function applyReflection(state, ticket, draft, at, overrides = {}) {
  const p = policyFor(overrides);
  if (state.audit.some(a => a.type === 'reflection_committed' && a.batchId === ticket.batchId)) return { state, committed: false, reason: 'duplicate' };
  check(state.revision === ticket.baseRevision && state.evidenceRevision === ticket.evidenceRevision &&
    hash(state) === ticket.snapshotHash, 'STALE_REFLECTION');
  check(time(at) >= time(ticket.preparedAt) && time(at) - time(ticket.preparedAt) <= p.reflectionTimeoutMs, 'EXPIRED_REFLECTION');
  exact(draft, ['baseRevision', 'evidenceRevision', 'reason', 'focuses', 'selfUnderstanding', 'openQuestions', 'summary', 'nextReviewAt']);
  check(draft.baseRevision === state.revision && draft.evidenceRevision === state.evidenceRevision, 'STALE_REFLECTION');
  check(text(draft.reason, 600) && typeof draft.summary === 'string' && draft.summary.length <= 2000, 'INVALID_SUMMARY');
  const limits = [p.maxFocuses, p.maxUnderstanding, p.maxQuestions];
  for (const [i, name] of lists.entries()) {
    check(Array.isArray(draft[name]) && draft[name].length <= limits[i], 'ITEM_LIMIT');
    for (const item of draft[name]) validateItem(item, state, ticket.preparedAt, p);
  }
  const items = allItems(draft);
  check(new Set(items.map(i => i.id)).size === items.length, 'DUPLICATE_ITEM_ID');
  for (const item of items.filter(live)) {
    const closed = state.mind.closedThreads.find(i => i.id === item.id);
    check(!closed || item.sourceRefs.some(id => !closed.sourceRefs.includes(id)), 'CLOSED_THREAD_NEEDS_NEW_SOURCE');
  }
  const requestedDelay = time(draft.nextReviewAt) - time(ticket.preparedAt);
  check(requestedDelay >= p.minIntervalMs && requestedDelay <= p.maxIntervalMs, 'INVALID_REVIEW_TIME');
  const content = m => ({ summary: m.summary, ...Object.fromEntries(lists.map(k => [k,
    m[k].map(({ nextReviewAt, ...rest }) => rest)
  ])) });
  const unchanged = hash(content(draft)) === hash(content(state.mind));
  const repeats = unchanged ? state.mind.unchangedCycles + 1 : 0;
  const backoff = Math.min(p.maxIntervalMs, p.minIntervalMs * 2 ** Math.min(repeats, 20));
  const next = clone(state);
  for (const k of lists) next.mind[k] = clone(draft[k]);
  const closed = new Map(state.mind.closedThreads.map(i => [i.id, i]));
  for (const item of items.filter(i => ['resolved', 'dropped'].includes(i.status))) {
    closed.set(item.id, { ...clone(item), closedAt: iso(at), closureReason: draft.reason });
  }
  for (const item of items.filter(live)) closed.delete(item.id);
  // A bounded closure ledger is a working-memory aid, not an unlimited lifetime archive.
  next.mind.closedThreads = [...closed.values()].slice(-64);
  next.mind.summary = draft.summary;
  next.mind.dirty = false;
  next.mind.revision++;
  next.mind.evaluatedAt = iso(at);
  // Clamp item deadlines too: otherwise an earlier item can bypass global no-change backoff.
  const deadline = time(at) + Math.max(requestedDelay, backoff);
  next.mind.nextReviewAt = iso(new Date(deadline).toISOString());
  for (const item of allItems(next.mind)) {
    if (time(item.nextReviewAt) < deadline) item.nextReviewAt = next.mind.nextReviewAt;
  }
  next.mind.unchangedCycles = repeats;
  next.revision++;
  next.audit.push({ type: 'reflection_committed', batchId: ticket.batchId, at: iso(at),
    revision: next.revision, mindRevision: next.mind.revision, evidenceRevision: next.evidenceRevision,
    cause: ticket.cause, reason: draft.reason, unchanged });
  // No memory, SOUL, USER, tool permissions or delivery state is mutated.
  return { state: next, committed: true, reason: 'committed' };
}

export function mindContext(state) {
  const sources = liveEvidence(state), result = clone(state.mind);
  delete result.closedThreads;
  for (const k of lists) result[k] = result[k].filter(i => live(i) && i.sourceRefs.every(id => sources.has(id)));
  return result;
}

export function renderMind(state) {
  const mind = mindContext(state);
  const rows = [
    '# MIND — 当前自驱状态', '',
    `<!-- generated from canonical state; state_revision=${state.revision}; mind_revision=${mind.revision} -->`,
    '', `评估时间：${mind.evaluatedAt ?? '尚未反思'}`, `下次复查：${mind.nextReviewAt}`,
    '', '本文件为自动投影。MIND 条目是可修订的理解或意向，不是用户事实或新权限。',
    '', '## 当前理解摘要', '', mind.summary || '（空）'
  ];
  for (const [key, title] of [['focuses', '持续关注与内在方向'], ['selfUnderstanding', '暂定自我理解'], ['openQuestions', '尚未想明白的问题']]) {
    rows.push('', `## ${title}`, '');
    if (!mind[key].length) rows.push('（空）');
    for (const i of mind[key]) rows.push(`- [${i.status}/${i.epistemicStatus}] ${i.text}`,
      `  - 来源：${i.sourceRefs.join(', ')}；内部下一步：${i.nextStep.kind} / ${i.nextStep.note}；复查：${i.nextReviewAt}`);
  }
  return `${rows.join('\n')}\n`;
}

function atomicWrite(filename, content) {
  const temp = `${filename}.${crypto.randomUUID()}.tmp`;
  let fd;
  try {
    fd = fs.openSync(temp, 'wx', 0o600); fs.writeFileSync(fd, content); fs.fsyncSync(fd);
    fs.closeSync(fd); fd = undefined; fs.renameSync(temp, filename);
  } finally {
    if (fd !== undefined) fs.closeSync(fd);
    if (fs.existsSync(temp)) fs.unlinkSync(temp);
  }
}

export class FileMindStore {
  constructor(directory) { this.directory = directory; }
  locked(fn) {
    fs.mkdirSync(this.directory, { recursive: true });
    const lock = path.join(this.directory, '.mind.lock');
    let fd;
    try { fd = fs.openSync(lock, 'wx', 0o600); } catch { throw new Error('STORE_LOCKED'); }
    try { return fn(); } finally { fs.closeSync(fd); fs.unlinkSync(lock); }
  }
  initialize(state) {
    return this.locked(() => {
      check(!fs.existsSync(path.join(this.directory, 'state.json')), 'STORE_EXISTS');
      this.write(state); return clone(state);
    });
  }
  read() { return JSON.parse(fs.readFileSync(path.join(this.directory, 'state.json'), 'utf8')); }
  write(state) {
    // Canonical snapshot commits first. The Markdown projection is repairable, not a second truth.
    atomicWrite(path.join(this.directory, 'state.json'), JSON.stringify(state, null, 2));
    atomicWrite(path.join(this.directory, 'mind-state.md'), renderMind(state));
  }
  load() {
    return this.locked(() => {
      const state = this.read();
      const file = path.join(this.directory, 'mind-state.md'), expected = renderMind(state);
      if (!fs.existsSync(file) || fs.readFileSync(file, 'utf8') !== expected) atomicWrite(file, expected);
      return state;
    });
  }
  commit(expectedRevision, next) {
    return this.locked(() => {
      const current = this.read();
      check(current.revision === expectedRevision && next.revision === expectedRevision + 1, 'STORE_CONFLICT');
      this.write(next); return clone(next);
    });
  }
  context() { return mindContext(this.load()); }
}

// Existing-agent scheduling callback: exactly one bounded reflection, then automatic writeback.
// The callback emits structured draft only. No model wiring, tools or proactive delivery here.
export async function reflectOnce(store, reflect, clock = () => new Date().toISOString(), overrides = {}, { signal } = {}) {
  const abortIf = () => { if (signal?.aborted) throw new Error('OPERATION_ABORTED'); };
  abortIf();
  const p = policyFor(overrides);
  let snapshot = store.load();
  const prepared = prepareReflection(snapshot, clock(), p);
  if (!prepared.ready) return { committed: false, reason: prepared.reason };
  // Reserve an attempt BEFORE invoking the host. Failed/invalid/slow attempts consume budget too.
  // CAS ensures two simultaneous ticks cannot both invoke the reflection callback.
  const reserved = clone(snapshot);
  reserved.revision++;
  reserved.audit.push({ type: 'reflection_started', batchId: prepared.ticket.batchId,
    at: prepared.ticket.preparedAt, revision: reserved.revision });
  snapshot = store.commit(snapshot.revision, reserved);
  prepared.ticket.baseRevision = snapshot.revision;
  prepared.ticket.snapshotHash = hash(snapshot);
  prepared.context.baseRevision = snapshot.revision;
  const controller = new AbortController();
  let timer, draft, onAbort;
  try {
    draft = await Promise.race([
      Promise.resolve().then(() => { abortIf(); return reflect(clone(prepared.context), controller.signal); }),
      new Promise((_, reject) => { timer = setTimeout(() => {
        controller.abort(); reject(new Error('REFLECTION_TIMEOUT'));
      }, p.reflectionTimeoutMs); }),
      new Promise((_, reject) => {
        onAbort = () => { controller.abort(); reject(new Error('OPERATION_ABORTED')); };
        signal?.addEventListener('abort', onAbort, { once: true });
      })
    ]);
  } finally { clearTimeout(timer); signal?.removeEventListener('abort', onAbort); }
  abortIf();
  const applied = applyReflection(snapshot, prepared.ticket, draft, clock(), p);
  if (!applied.committed) return { committed: false, reason: applied.reason };
  abortIf();
  store.commit(snapshot.revision, applied.state);
  return { committed: true, reason: applied.reason, mindRevision: applied.state.mind.revision };
}
