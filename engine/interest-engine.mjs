// Optional Interest Development System for an existing agent. No task execution,
// network access, interest scoring or message transport is implemented here.
import fs from 'node:fs';
import path from 'node:path';
import crypto from 'node:crypto';
import { buildReflectionContext } from './context-builder.mjs';

export const DEFAULT_INTEREST_POLICY = Object.freeze({
  enabled: false, minIntervalMs: 6 * 3600000, maxIntervalMs: 14 * 86400000,
  maxCyclesPer24h: 2, maxInterests: 6, maxClosedThreads: 64,
  developmentTimeoutMs: 60000, maxEvidenceItems: 64, maxEvidenceChars: 32000,
  maxContextDiscoveries: 32, maxContextActivities: 32, maxContextRecordChars: 32000
});
const clone = value => structuredClone(value);
const hash = value => crypto.createHash('sha256').update(JSON.stringify(value)).digest('hex');
const check = (value, code) => { if (!value) throw new Error(code); };
const text = (value, max = 2000) => typeof value === 'string' && value.trim().length > 0 && value.length <= max;
const id = value => text(value, 160) && /^[a-zA-Z0-9][a-zA-Z0-9_.:-]*$/.test(value);
const live = item => ['emerging', 'active', 'dormant'].includes(item.status);
const allowedStates = ['emerging', 'active', 'dormant', 'closed'];
function time(value) { check(typeof value === 'string' && Number.isFinite(Date.parse(value)), 'INVALID_TIME'); return Date.parse(value); }
const iso = value => new Date(time(value)).toISOString();
function clockFor(at) {
  if (typeof at === 'function') return () => iso(at());
  const start = time(at ?? new Date().toISOString()), monotonic = performance.now();
  return () => new Date(start + performance.now() - monotonic).toISOString();
}
function exact(value, required, optional = []) {
  check(value && typeof value === 'object' && !Array.isArray(value) && required.every(k => Object.hasOwn(value, k)) &&
    Object.keys(value).every(k => required.includes(k) || optional.includes(k)), 'INVALID_FIELDS');
}
function policyFor(overrides = {}) {
  const p = { ...DEFAULT_INTEREST_POLICY, ...overrides };
  check(typeof p.enabled === 'boolean', 'INVALID_INTEREST_POLICY');
  for (const [key, value] of Object.entries(p)) if (key !== 'enabled') check(Number.isSafeInteger(value) && value > 0, 'INVALID_INTEREST_POLICY');
  check(p.maxIntervalMs >= p.minIntervalMs && p.developmentTimeoutMs <= p.minIntervalMs, 'INVALID_INTEREST_POLICY');
  return p;
}
function refs(value, allowed) {
  check(Array.isArray(value) && value.length > 0 && value.length <= 100 && new Set(value).size === value.length &&
    value.every(ref => id(ref) && allowed.has(ref)), 'INVALID_SOURCE');
}
function normalizedEvidence(context, scope) {
  check(context?.scope === scope && Number.isSafeInteger(context.evidenceRevision) && context.evidenceRevision >= 0 && Array.isArray(context.evidence), 'INVALID_INTEREST_CONTEXT');
  const rows = context.evidence.map(item => {
    check(item && item.scope === scope && id(item.id) && ['event', 'memory'].includes(item.kind) && text(item.text, 100000), 'INVALID_EVIDENCE');
    check(Array.isArray(item.sourceRefs) && item.sourceRefs.every(id) && new Set(item.sourceRefs).size === item.sourceRefs.length, 'INVALID_SOURCE');
    check(item.kind !== 'memory' || item.sourceRefs.length > 0, 'MEMORY_NEEDS_LINEAGE');
    time(item.at);
    // Preserve trusted source-role metadata, never accept it in generated drafts.
    return { ...clone(item), active: item.active !== false };
  });
  const byId = new Map(rows.map(row => [row.id, row]));
  check(byId.size === rows.length, 'DUPLICATE_EVIDENCE');
  // Reject cycles iteratively; missing/revoked ancestors invalidate descendants.
  const done = new Set();
  for (const first of rows) {
    const visiting = new Set(), stack = [{ id: first.id, exit: false }];
    while (stack.length) {
      const entry = stack.pop(), row = byId.get(entry.id);
      if (!row || done.has(entry.id)) continue;
      if (entry.exit) {
        row.active = row.active && row.sourceRefs.every(ref => byId.get(ref)?.active && done.has(ref));
        visiting.delete(row.id); done.add(row.id); continue;
      }
      check(!visiting.has(row.id), 'EVIDENCE_LINEAGE_CYCLE');
      visiting.add(row.id); stack.push({ id: row.id, exit: true });
      for (const ref of [...row.sourceRefs].reverse()) stack.push({ id: ref, exit: false });
    }
  }
  return rows;
}
function sourceMap(state) { return new Map(state.evidence.filter(row => row.active).map(row => [row.id, row])); }
function supported(row, state) { const sources = sourceMap(state); return row.sourceRefs.every(ref => sources.has(ref)); }
function createState(scope, at) {
  return { schemaVersion: 1, revision: 0, scope, evidenceRevision: -1, evidence: [], evidenceHash: null,
    interests: [], discoveries: [], activities: [], closedThreads: [], dirty: false,
    evaluatedAt: null, nextReviewAt: iso(at), unchangedCycles: 0, audit: [] };
}
function activityChain(rows, activityId) {
  const byId = new Map(rows.map(row => [row.id, row])), result = [], seen = new Set();
  let current = activityId;
  while (current) {
    check(!seen.has(current), 'RECORD_ANCESTRY_CYCLE'); seen.add(current);
    const row = byId.get(current); check(row, 'RECORD_ANCESTRY_NOT_DELIVERED');
    result.push(row); current = row.previousActivityId;
  }
  return result.reverse();
}
function selectRecords(state, interests, p, allowed = sourceMap(state)) {
  const discoveries = state.discoveries.filter(row => row.active && supported(row, state)), activities = state.activities.filter(row => row.active && supported(row, state));
  const mandatoryDiscoveries = new Set(interests.filter(live).flatMap(item => item.discoveryIds));
  const mandatoryActivities = new Set(interests.filter(live).flatMap(item => item.activityIds));
  for (const activityId of [...mandatoryActivities]) for (const row of activityChain(activities, activityId)) mandatoryActivities.add(row.id);
  const selected = { discoveries: discoveries.filter(row => mandatoryDiscoveries.has(row.id)), activities: activities.filter(row => mandatoryActivities.has(row.id)) };
  let chars = [...selected.discoveries, ...selected.activities].reduce((sum, row) => sum + JSON.stringify(row).length, 0);
  check(selected.discoveries.length <= p.maxContextDiscoveries && selected.activities.length <= p.maxContextActivities && chars <= p.maxContextRecordChars, 'INTEREST_CONTEXT_BUDGET_EXCEEDED');
  for (const row of [...selected.discoveries, ...selected.activities]) check(row.sourceRefs.every(ref => allowed.has(ref)), 'REQUIRED_RECORD_SOURCE_NOT_DELIVERED');
  const optional = [...discoveries.filter(row => !mandatoryDiscoveries.has(row.id)).map(row => ({ row, collection: 'discoveries', limit: p.maxContextDiscoveries })),
    ...activities.filter(row => !mandatoryActivities.has(row.id)).map(row => ({ row, collection: 'activities', limit: p.maxContextActivities }))]
    .sort((a, b) => time(b.row.recordedAt) - time(a.row.recordedAt));
  for (const { row, collection, limit } of optional) {
    // An optional continuation is delivered together with every predecessor,
    // or omitted as a group. Never offer a dangling activity to the host.
    const group = collection === 'activities' ? activityChain(activities, row.id) : [row];
    const additions = group.filter(item => !selected[collection].some(old => old.id === item.id));
    const size = additions.reduce((sum, item) => sum + JSON.stringify(item).length, 0);
    if (selected[collection].length + additions.length <= limit && chars + size <= p.maxContextRecordChars &&
        group.every(item => item.sourceRefs.every(ref => allowed.has(ref)))) {
      selected[collection].push(...additions); chars += size;
    }
  }
  return selected;
}
export function interestContext(state, policy = DEFAULT_INTEREST_POLICY) {
  const p = { ...DEFAULT_INTEREST_POLICY, ...policy };
  const interests = state.interests.filter(item => item.status !== 'invalidated' && supported(item, state));
  const records = selectRecords(state, interests, p);
  return { scope: state.scope, revision: state.revision, evidenceRevision: state.evidenceRevision,
    evaluatedAt: state.evaluatedAt, nextReviewAt: state.nextReviewAt,
    interests: clone(interests), summary: interests.filter(live).map(item => item.topic).join('\n'),
    discoveries: clone(records.discoveries), activities: clone(records.activities) };
}
export function renderInterests(state) {
  const context = { interests: state.interests.filter(item => item.status !== 'invalidated' && supported(item, state)),
    discoveries: state.discoveries.filter(item => item.active && supported(item, state)),
    activities: state.activities.filter(item => item.active && supported(item, state)) };
  return ['# Interest development state', '', `Revision: ${state.revision}`, `Scope: ${state.scope}`, '',
    ...context.interests.flatMap(item => [`## ${item.topic}`, `Status: ${item.status}`, item.why, `Next: ${item.nextStep.note}`, `Review: ${item.nextReviewAt}`, '']),
    '## Discoveries', ...context.discoveries.map(item => `- ${item.id}: ${item.observation}`), '',
    '## Activities', ...context.activities.map(item => `- ${item.id}: ${item.summary}`), ''].join('\n');
}
function validState(state, scope) {
  check(state?.schemaVersion === 1 && state.scope === scope && Number.isSafeInteger(state.revision) && state.revision >= 0 &&
    Number.isSafeInteger(state.evidenceRevision) && state.evidenceRevision >= -1, 'INVALID_INTEREST_STORE');
  for (const name of ['interests', 'discoveries', 'activities', 'closedThreads', 'evidence', 'audit']) check(Array.isArray(state[name]), 'INVALID_INTEREST_STORE');
  time(state.nextReviewAt); return state;
}
function atomicWrite(filename, content) {
  const temp = `${filename}.${crypto.randomUUID()}.tmp`; let fd;
  try {
    fd = fs.openSync(temp, 'wx', 0o600); fs.writeFileSync(fd, content); fs.fsyncSync(fd);
    fs.closeSync(fd); fd = undefined; fs.renameSync(temp, filename);
  } finally { if (fd !== undefined) fs.closeSync(fd); if (fs.existsSync(temp)) fs.unlinkSync(temp); }
}
export class FileInterestStore {
  constructor(directory, { scope = 'companion' } = {}) { check(id(scope), 'INVALID_SCOPE'); this.directory = directory; this.scope = scope; }
  locked(fn) {
    fs.mkdirSync(this.directory, { recursive: true, mode: 0o700 }); const lock = path.join(this.directory, '.interest.lock'); let fd;
    try { fd = fs.openSync(lock, 'wx', 0o600); } catch (error) { if (error.code === 'EEXIST') throw new Error('STORE_LOCKED'); throw error; }
    try { return fn(); } finally { fs.closeSync(fd); fs.unlinkSync(lock); }
  }
  filename() { return path.join(this.directory, 'interest-state.json'); }
  read() { return validState(JSON.parse(fs.readFileSync(this.filename(), 'utf8')), this.scope); }
  write(state) {
    validState(state, this.scope);
    // Canonical state commits first; the Markdown projection is rebuilt by load.
    atomicWrite(this.filename(), `${JSON.stringify(state, null, 2)}\n`);
    atomicWrite(path.join(this.directory, 'interest-state.md'), renderInterests(state));
  }
  initialize(at = new Date().toISOString()) {
    return this.locked(() => { check(!fs.existsSync(this.filename()), 'STORE_EXISTS'); const state = createState(this.scope, at); this.write(state); return clone(state); });
  }
  load() {
    return this.locked(() => {
      const state = this.read(), file = path.join(this.directory, 'interest-state.md'), content = renderInterests(state);
      if (!fs.existsSync(file) || fs.readFileSync(file, 'utf8') !== content) atomicWrite(file, content);
      return clone(state);
    });
  }
  commit(expectedRevision, next) {
    return this.locked(() => {
      const state = this.read();
      check(state.revision === expectedRevision && next.revision === expectedRevision + 1, 'STORE_CONFLICT');
      this.write(next); return clone(next);
    });
  }
}
function nextStep(value) {
  exact(value, ['kind', 'note']);
  check(['recall', 'compare', 'read', 'wait'].includes(value.kind) && text(value.note, 1000), 'INVALID_INTERNAL_NEXT_STEP');
}
function commitChanged(store, state, change) { const next = clone(state); change(next); next.revision++; return store.commit(state.revision, next); }

export class InterestEngine {
  constructor(store, { developInterests } = {}, policy = {}) { this.store = store; this.developInterests = developInterests; this.policy = policyFor(policy); }
  context() { return interestContext(this.store.load(), this.policy); }
  syncEvidence(context, at) {
    const instant = iso(at ?? new Date().toISOString()), state = this.store.load(), evidence = normalizedEvidence(context, state.scope), fingerprint = hash(evidence);
    check(context.evidenceRevision >= state.evidenceRevision, 'STALE_EVIDENCE');
    if (context.evidenceRevision === state.evidenceRevision) { check(state.evidenceHash === fingerprint, 'EVIDENCE_REVISION_REUSED'); return state; }
    return commitChanged(this.store, state, next => {
      next.evidence = evidence; next.evidenceRevision = context.evidenceRevision; next.evidenceHash = fingerprint; next.dirty = true;
      for (const row of [...next.discoveries, ...next.activities]) if (!supported(row, next)) row.active = false;
      // A continuation records lineage to the preceding activity as well.
      let changed = true;
      while (changed) { changed = false; for (const row of next.activities) {
        if (row.active && row.previousActivityId && !next.activities.some(old => old.id === row.previousActivityId && old.active)) { row.active = false; changed = true; }
      } }
      for (const item of next.interests) {
        if (!supported(item, next) || item.activityIds.some(ref => !next.activities.some(row => row.id === ref && row.active)) ||
            item.discoveryIds.some(ref => !next.discoveries.some(row => row.id === ref && row.active))) item.status = 'invalidated';
      }
      next.closedThreads = next.closedThreads.filter(item => supported(item, next) &&
        item.activityIds.every(ref => next.activities.some(row => row.id === ref && row.active)) &&
        item.discoveryIds.every(ref => next.discoveries.some(row => row.id === ref && row.active)));
      next.audit.push({ type: 'evidence_synced', at: instant, evidenceRevision: context.evidenceRevision });
    });
  }
  recordDiscovery(input, context, at) { return this.record('discovery', input, context, at); }
  recordActivity(input, context, at) { return this.record('activity', input, context, at); }
  record(kind, input, context, at) {
    check(this.policy.enabled, 'INTEREST_DISABLED');
    const instant = iso(at ?? new Date().toISOString()), state = this.syncEvidence(context, instant), sources = sourceMap(state);
    const common = ['id', 'scope', 'sourceRefs'];
    if (kind === 'discovery') {
      exact(input, [...common, 'observation', 'newToMe', 'reflection', 'nextQuestion']);
      check(text(input.observation, 4000) && text(input.newToMe) && text(input.reflection, 4000) && typeof input.nextQuestion === 'string' && input.nextQuestion.length <= 2000, 'INVALID_DISCOVERY');
    } else {
      exact(input, [...common, 'kind', 'summary', 'reflection', 'nextStep', 'artifacts'], ['projectId', 'previousActivityId']);
      check(['reading', 'experiment', 'creation', 'comparison', 'conversation'].includes(input.kind) && text(input.summary, 4000) && text(input.reflection, 4000), 'INVALID_ACTIVITY'); nextStep(input.nextStep);
      if (input.projectId !== undefined) check(id(input.projectId), 'INVALID_PROJECT_ID');
      if (input.previousActivityId !== undefined) check(state.activities.some(row => row.id === input.previousActivityId && row.active), 'INVALID_PREVIOUS_ACTIVITY');
      check(Array.isArray(input.artifacts) && input.artifacts.length <= 20 && new Set(input.artifacts.map(a => a.id)).size === input.artifacts.length, 'INVALID_ARTIFACTS');
      for (const artifact of input.artifacts) { exact(artifact, ['id'], ['sha256']); check(id(artifact.id) && (artifact.sha256 === undefined || /^[a-f0-9]{64}$/i.test(artifact.sha256)), 'INVALID_ARTIFACT'); }
    }
    check(id(input.id) && input.scope === state.scope, 'INVALID_RECORD_SCOPE'); refs(input.sourceRefs, sources);
    const collection = kind === 'discovery' ? 'discoveries' : 'activities', existing = state[collection].find(row => row.id === input.id), fingerprint = hash(input);
    if (existing) { check(existing.fingerprint === fingerprint && existing.active, 'RECORD_ID_CONFLICT'); return { recorded: false, reason: 'duplicate', id: input.id }; }
    commitChanged(this.store, state, next => {
      next[collection].push({ ...clone(input), fingerprint, active: true, recordedAt: instant, evidenceRevision: state.evidenceRevision, verification: 'sources_reported' });
      next.dirty = true; next.audit.push({ type: `${kind}_recorded`, id: input.id, at: instant, verification: 'sources_reported' });
    });
    return { recorded: true, id: input.id, verification: 'sources_reported' };
  }
  async develop(context, at, { signal } = {}) {
    const p = this.policy, clock = clockFor(at);
    if (!p.enabled) return { committed: false, reason: 'disabled' };
    if (typeof this.developInterests !== 'function') return { committed: false, reason: 'unconfigured' };
    const abortIf = () => { if (signal?.aborted) throw new Error('OPERATION_ABORTED'); };
    abortIf();
    let state;
    try { state = this.syncEvidence(context, clock()); } catch (error) {
      if (['STORE_LOCKED', 'STORE_CONFLICT'].includes(error.message)) return { committed: false, reason: 'busy' }; throw error;
    }
    const instant = clock(), now = time(instant), view = interestContext(state, p), current = view.interests.filter(live);
    if (!state.evidence.some(row => row.active)) return { committed: false, reason: 'empty' };
    const ongoing = current.length > 0 || view.discoveries.length > 0 || view.activities.length > 0;
    const due = current.some(item => time(item.nextReviewAt) <= now) || (ongoing && time(state.nextReviewAt) <= now);
    if (!state.dirty && !due) return { committed: false, reason: ongoing ? 'not_due' : 'quiet' };
    const attempts = state.audit.filter(row => row.type === 'development_started');
    if (attempts.at(-1) && now - time(attempts.at(-1).at) < p.minIntervalMs) return { committed: false, reason: 'cooldown' };
    if (attempts.filter(row => now - time(row.at) >= 0 && now - time(row.at) < 86400000).length >= p.maxCyclesPer24h) return { committed: false, reason: 'budget' };
    const discoveryIds = new Set(current.flatMap(item => item.discoveryIds)), activityIds = new Set(current.flatMap(item => item.activityIds));
    // Include continuation chains for mandatory activities in the working set.
    for (const activityId of [...activityIds]) {
      let row = view.activities.find(item => item.id === activityId), seen = new Set();
      while (row?.previousActivityId && !seen.has(row.id)) { seen.add(row.id); activityIds.add(row.previousActivityId); row = view.activities.find(item => item.id === row.previousActivityId); }
    }
    // Reuse the general bounded-source selector with interests and required
    // records mapped to active references. Preserve complete source lineage.
    const requiredRecords = [...view.discoveries.filter(row => discoveryIds.has(row.id)), ...view.activities.filter(row => activityIds.has(row.id))];
    const selected = buildReflectionContext({ evidence: state.evidence,
      currentMind: { focuses: [...current, ...requiredRecords].map(item => ({ ...item, status: 'active' })), selfUnderstanding: [], openQuestions: [] },
      closedThreads: state.closedThreads }, p);
    const allowed = new Set(selected.allowedSourceIds);
    const { discoveries, activities } = selectRecords(state, current, p, allowed);
    const attemptId = crypto.randomUUID();
    try { state = commitChanged(this.store, state, next => { next.audit.push({ type: 'development_started', attemptId, at: instant, evidenceRevision: state.evidenceRevision }); }); }
    catch (error) { if (['STORE_CONFLICT', 'STORE_LOCKED'].includes(error.message)) return { committed: false, reason: 'busy' }; throw error; }
    const input = { scope: state.scope, at: instant, cause: state.dirty ? 'evidence_or_activity_changed' : 'review_due', baseRevision: state.revision,
      evidenceRevision: state.evidenceRevision, interests: clone(view.interests), closedThreads: selected.context.closedThreads,
      discoveries: clone(discoveries), activities: clone(activities), evidence: selected.context.evidence,
      mind: clone(context.mind ?? null), recalledMemories: clone(context.recalledMemories ?? []),
      evidenceSources: clone((context.evidenceSources ?? []).filter(row => allowed.has(row.id))), limits: clone(p) };
    const controller = new AbortController(); let timer, draft, onAbort;
    try {
      draft = await Promise.race([
        Promise.resolve().then(() => { abortIf(); return this.developInterests(clone(input), controller.signal); }),
        new Promise((_, reject) => { timer = setTimeout(() => { controller.abort(); reject(new Error('DEVELOPMENT_TIMEOUT')); }, p.developmentTimeoutMs); }),
        new Promise((_, reject) => {
          onAbort = () => { controller.abort(); reject(new Error('OPERATION_ABORTED')); };
          signal?.addEventListener('abort', onAbort, { once: true });
        })
      ]);
      abortIf();
      const completedAt = clock();
      check(time(completedAt) >= now && time(completedAt) - now <= p.developmentTimeoutMs, 'EXPIRED_DEVELOPMENT');
      exact(draft, ['baseRevision', 'evidenceRevision', 'reason', 'interests', 'nextReviewAt']);
      check(draft.baseRevision === state.revision && draft.evidenceRevision === state.evidenceRevision && text(draft.reason, 2000), 'STALE_DEVELOPMENT');
      check(Array.isArray(draft.interests) && draft.interests.length <= p.maxInterests && new Set(draft.interests.map(item => item.id)).size === draft.interests.length, 'INVALID_INTERESTS');
      const reviewTime = value => { const delay = time(value) - now; check(delay >= p.minIntervalMs && delay <= p.maxIntervalMs, 'INVALID_REVIEW_TIME'); };
      reviewTime(draft.nextReviewAt);
      for (const item of draft.interests) {
        exact(item, ['id', 'topic', 'why', 'sourceRefs', 'status', 'nextStep', 'nextReviewAt', 'activityIds', 'discoveryIds']);
        check(id(item.id) && text(item.topic, 500) && text(item.why, 2000) && allowedStates.includes(item.status), 'INVALID_INTEREST');
        refs(item.sourceRefs, allowed); nextStep(item.nextStep); reviewTime(item.nextReviewAt);
        check(Array.isArray(item.activityIds) && item.activityIds.length <= p.maxContextActivities && new Set(item.activityIds).size === item.activityIds.length && item.activityIds.every(ref => activities.some(row => row.id === ref)), 'INVALID_ACTIVITY_REFERENCE');
        check(Array.isArray(item.discoveryIds) && item.discoveryIds.length <= p.maxContextDiscoveries && new Set(item.discoveryIds).size === item.discoveryIds.length && item.discoveryIds.every(ref => discoveries.some(row => row.id === ref)), 'INVALID_DISCOVERY_REFERENCE');
        const requiredSources = new Set();
        for (const discoveryId of item.discoveryIds) for (const ref of discoveries.find(row => row.id === discoveryId).sourceRefs) requiredSources.add(ref);
        for (const activityId of item.activityIds) for (const record of activityChain(activities, activityId)) {
          for (const ref of record.sourceRefs) requiredSources.add(ref);
        }
        // Explicit union makes downstream MIND provenance complete. An activity
        // reference must never hide its real B dependency behind source A alone.
        check([...requiredSources].every(ref => item.sourceRefs.includes(ref)), 'INTEREST_RECORD_SOURCE_MISSING');
        const closed = state.closedThreads.find(row => row.id === item.id);
        if (live(item) && closed) check(item.sourceRefs.some(ref => !closed.sourceRefs.includes(ref)), 'CLOSED_INTEREST_NEEDS_NEW_SOURCE');
      }
      const latest = this.store.load(); check(latest.revision === state.revision && latest.evidenceRevision === state.evidenceRevision, 'STALE_DEVELOPMENT');
      const content = items => items.map(({ nextReviewAt, ...rest }) => rest);
      const unchanged = hash(content(draft.interests)) === hash(content(state.interests)), repeats = unchanged ? state.unchangedCycles + 1 : 0;
      const backoff = Math.min(p.maxIntervalMs, p.minIntervalMs * 2 ** Math.min(repeats, 20));
      const deadline = new Date(time(completedAt) + Math.max(time(draft.nextReviewAt) - now, backoff)).toISOString();
      abortIf();
      commitChanged(this.store, latest, next => {
        const closed = new Map(next.closedThreads.map(row => [row.id, row]));
        for (const item of state.interests.filter(live)) if (!draft.interests.some(row => row.id === item.id)) closed.set(item.id, { ...clone(item), status: 'closed', closedAt: completedAt });
        for (const item of draft.interests) { if (item.status === 'closed') closed.set(item.id, { ...clone(item), closedAt: completedAt }); else closed.delete(item.id); }
        next.closedThreads = [...closed.values()].slice(-p.maxClosedThreads);
        next.interests = clone(draft.interests).map(item => ({ ...item, nextReviewAt: time(item.nextReviewAt) < time(deadline) ? deadline : item.nextReviewAt }));
        next.evaluatedAt = completedAt; next.nextReviewAt = deadline; next.dirty = false; next.unchangedCycles = repeats;
        next.audit.push({ type: 'development_committed', attemptId, at: completedAt, reason: draft.reason,
          before: clone(state.interests), after: clone(next.interests), unchanged });
      });
      return { committed: true, reason: 'committed' };
    } catch (error) {
      // Reservation remains budgeted even when a guard rejects the final commit.
      try { const latest = this.store.load(); commitChanged(this.store, latest, next => { next.audit.push({ type: 'development_failed', attemptId, at: clock(), code: /^[A-Z0-9_]+$/.test(error.message) ? error.message : 'DEVELOPMENT_FAILED' }); }); } catch { /* Preserve the original failure and its durable reservation. */ }
      return { committed: false, reason: /^[A-Z0-9_]+$/.test(error.message) ? error.message : 'DEVELOPMENT_FAILED' };
    } finally { clearTimeout(timer); signal?.removeEventListener('abort', onAbort); }
  }
}

// File locks are never stolen automatically. After a process crash stop all
// writers, inspect the canonical snapshot and only then remove a stale lock.
// A read nextStep is an intention. Only the host's existing, authorized tools can
// create a real new event or artifact receipt; this engine does not execute it.
