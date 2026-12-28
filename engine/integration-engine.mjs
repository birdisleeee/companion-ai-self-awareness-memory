import crypto from 'node:crypto';
import { check, digest, identifier, timestamp } from './memory-store.mjs';

const clone = value => structuredClone(value);
const abort = signal => { if (signal?.aborted) throw new Error('OPERATION_ABORTED'); };
const code = error => /^[A-Z][A-Z0-9_]{0,79}$/.test(error?.message ?? '') ? error.message : 'INTEGRATION_FAILED';
function update(store, action) {
  for (let attempt = 0; attempt < 3; attempt++) {
    const state = store.load(), revision = state.revision;
    const result = action(state);
    if (result.unchanged) return result.value;
    try { store.commit(revision, state); return result.value; }
    catch (error) { if (error.message !== 'REVISION_CONFLICT' || attempt === 2) throw error; }
  }
}
function ledger(state) {
  state.integration ??= { cursor: 0, batches: [], links: [] };
  const value = state.integration;
  check(Number.isSafeInteger(value.cursor) && value.cursor >= 0 && Array.isArray(value.batches) && Array.isArray(value.links), 'INVALID_INTEGRATION_STATE');
  return value;
}
function validSnapshot(state, input) {
  return input.memories.every(item => state.memories.some(current => current.id === item.id && current.active && current.fingerprint === item.fingerprint)) &&
    input.events.every(item => state.events.some(current => current.id === item.id && current.active && digest(current) === digest(item)));
}
async function callHost(callback, input, timeoutMs, signal) {
  abort(signal);
  const controller = new AbortController(); let timer, listener;
  try {
    return await Promise.race([
      Promise.resolve().then(() => { abort(signal); return callback({ ...clone(input), signal: controller.signal }); }),
      new Promise((_, reject) => { timer = setTimeout(() => { controller.abort(); reject(new Error('INTEGRATION_TIMEOUT')); }, timeoutMs); }),
      new Promise((_, reject) => {
        listener = () => { controller.abort(); reject(new Error('OPERATION_ABORTED')); };
        signal?.addEventListener('abort', listener, { once: true });
      })
    ]);
  } finally { clearTimeout(timer); signal?.removeEventListener('abort', listener); }
}
function normalizePlan(output, input) {
  check(output && Object.keys(output).length === 1 && Array.isArray(output.links) && output.links.length <= 100, 'INVALID_INTEGRATION_PLAN');
  const memories = new Map(input.memories.map(item => [item.id, item])), events = new Set(input.events.map(item => item.id));
  const links = output.links.map(item => {
    check(item && Object.keys(item).sort().join(',') === 'fromId,id,kind,note,sourceRefs,toId', 'INVALID_INTEGRATION_LINK');
    check(identifier(item.id) && input.newMemoryIds.includes(item.fromId) && memories.has(item.toId) && item.fromId !== item.toId, 'INVALID_INTEGRATION_TARGET');
    check(['related', 'updates', 'corrects'].includes(item.kind) && typeof item.note === 'string' && item.note.trim().length > 0 && item.note.length <= 4000, 'INVALID_INTEGRATION_LINK');
    check(Array.isArray(item.sourceRefs) && item.sourceRefs.length > 0 && item.sourceRefs.length <= 100 &&
      new Set(item.sourceRefs).size === item.sourceRefs.length && item.sourceRefs.every(id => events.has(id)), 'INVALID_INTEGRATION_SOURCE');
    check([item.fromId, item.toId].every(id => memories.get(id).sourceRefs.some(ref => item.sourceRefs.includes(ref))), 'INTEGRATION_EVIDENCE_MISSING');
    return { id: item.id, fromId: item.fromId, toId: item.toId, kind: item.kind, note: item.note.trim(), sourceRefs: [...item.sourceRefs].sort() };
  });
  check(new Set(links.map(item => item.id)).size === links.length, 'DUPLICATE_INTEGRATION_LINK');
  return { links };
}

/** Small-library integration: one canonical file holds work, frozen decisions,
 * relationships and the cursor. It never rewrites the original experience. */
export class IntegrationEngine {
  constructor(store, pipeline, host = {}, policy = {}) {
    this.store = store; this.pipeline = pipeline; this.host = host;
    this.policy = { deltaBatchSize: 100, relatedLimit: 8, callbackTimeoutMs: 60000, retryAfterMs: 60000, maxAttempts: 3, ...policy };
    for (const value of Object.values(this.policy)) check(Number.isSafeInteger(value) && value > 0, 'INVALID_INTEGRATION_POLICY');
    check(this.policy.relatedLimit <= 100, 'INVALID_INTEGRATION_POLICY');
  }
  initialize() {
    return update(this.store, state => {
      if (state.integration) { ledger(state); return { unchanged: true, value: state.integration }; }
      return { value: ledger(state) };
    });
  }
  prepare(at) {
    const p = this.policy;
    return update(this.store, state => {
      const log = ledger(state);
      let batch = log.batches.find(item => !['complete', 'cancelled'].includes(item.status));
      if (batch?.status === 'prepared') return { unchanged: true, value: { batchId: batch.id, prepared: true } };
      if (batch && Date.parse(batch.leaseUntil ?? '') > Date.parse(at)) return { unchanged: true, value: { status: 'in_progress' } };
      if (batch && !validSnapshot(state, batch.input)) {
        batch.status = 'cancelled'; batch.reason = 'source_changed';
        return { value: { status: 'cancelled', reason: batch.reason } };
      }
      if (batch && Date.parse(batch.retryAt ?? '') > Date.parse(at)) return { unchanged: true, value: { status: 'backoff' } };
      if (batch && batch.attempts >= p.maxAttempts) return { unchanged: true, value: { status: 'blocked' } };
      if (!batch) {
        const deltas = state.deltas.filter(item => item.seq > log.cursor).slice(0, p.deltaBatchSize);
        if (!deltas.length) return { unchanged: true, value: { status: 'idle' } };
        const ids = new Set(deltas.filter(item => item.type === 'memory_added').map(item => item.id));
        const items = state.memories.filter(item => item.active && ids.has(item.id));
        const throughSeq = deltas.at(-1).seq;
        if (!items.length) { log.cursor = throughSeq; return { value: { status: 'idle', throughSeq } }; }
        const related = new Set(items.flatMap(item => this.pipeline.retrieve(item.text, { limit: p.relatedLimit }).map(hit => hit.id)));
        const memories = state.memories.filter(item => item.active && (ids.has(item.id) || related.has(item.id)));
        const refs = new Set(memories.flatMap(item => item.sourceRefs));
        const events = state.events.filter(item => item.active && refs.has(item.id));
        check(events.length === refs.size, 'INTEGRATION_SOURCE_MISSING');
        const id = `integration-${digest({ scope: state.scope, afterSeq: log.cursor, throughSeq, ids: items.map(item => item.id), sources: digest({ memories, events }) }).slice(0, 24)}`;
        const input = { scope: state.scope, batchId: id, at, afterSeq: log.cursor, throughSeq,
          newMemoryIds: items.map(item => item.id), memories: clone(memories), events: clone(events),
          readProof: { eventIds: events.map(item => item.id), digest: digest(events), coverage: 'delivered_snapshot' } };
        batch = { id, status: 'ready', attempts: 0, input }; log.batches.push(batch);
      }
      batch.status = 'running'; batch.attempts++; batch.token = crypto.randomUUID(); batch.retryAt = null;
      batch.leaseUntil = new Date(Date.parse(at) + p.callbackTimeoutMs + 1000).toISOString();
      return { value: { batchId: batch.id, token: batch.token, input: { ...clone(batch.input), ...(batch.repair ? { repair: clone(batch.repair) } : {}) } } };
    });
  }
  commitPrepared(batchId, at, signal) {
    return update(this.store, state => {
      abort(signal);
      const log = ledger(state), batch = log.batches.find(item => item.id === batchId);
      check(batch?.status === 'prepared', 'INTEGRATION_NOT_PREPARED');
      if (!validSnapshot(state, batch.input)) {
        batch.status = 'cancelled'; batch.reason = 'source_changed';
        return { value: { status: 'source_changed', batchId } };
      }
      for (const link of batch.plan.links) {
        const existing = log.links.find(item => item.id === link.id);
        check(!existing || existing.fingerprint === digest(link), 'INTEGRATION_LINK_CONFLICT');
        if (!existing) log.links.push({ ...clone(link), fingerprint: digest(link), batchId, createdAt: at });
      }
      batch.status = 'complete'; batch.completedAt = at; batch.leaseUntil = null;
      log.cursor = batch.input.throughSeq;
      return { value: { status: 'complete', batchId, memoryIds: clone(batch.input.newMemoryIds), links: batch.plan.links.length, throughSeq: log.cursor } };
    });
  }
  async run(at, { signal } = {}) {
    at = timestamp(at); abort(signal);
    if (typeof this.host.integrate !== 'function') return { status: 'unconfigured', reason: 'integrate_callback_required' };
    const work = this.prepare(at);
    if (work.status) return work;
    if (work.prepared) return this.commitPrepared(work.batchId, at, signal);
    try {
      const output = await callHost(this.host.integrate, work.input, this.policy.callbackTimeoutMs, signal);
      abort(signal);
      const plan = normalizePlan(output, work.input);
      update(this.store, state => {
        abort(signal);
        const batch = ledger(state).batches.find(item => item.id === work.batchId);
        check(batch?.status === 'running' && batch.token === work.token, 'STALE_INTEGRATION_BATCH');
        if (!validSnapshot(state, batch.input)) {
          batch.status = 'cancelled'; batch.reason = 'source_changed';
          return { value: null };
        }
        batch.plan = plan; batch.status = 'prepared'; batch.leaseUntil = null;
        return { value: null };
      });
      const saved = this.store.load().integration.batches.find(item => item.id === work.batchId);
      if (saved.status === 'cancelled') return { status: 'source_changed', batchId: work.batchId };
      return this.commitPrepared(work.batchId, at, signal);
    } catch (error) {
      update(this.store, state => {
        const batch = ledger(state).batches.find(item => item.id === work.batchId);
        if (!batch || batch.token !== work.token || batch.status !== 'running') return { unchanged: true, value: null };
        batch.status = 'failed'; batch.error = code(error); batch.leaseUntil = null;
        batch.retryAt = new Date(Date.parse(at) + this.policy.retryAfterMs).toISOString();
        return { value: null };
      });
      throw error;
    }
  }
  links(state = this.store.load()) {
    const memories = new Set(state.memories.filter(item => item.active).map(item => item.id)), events = new Set(state.events.filter(item => item.active).map(item => item.id));
    return clone((state.integration?.links ?? []).filter(item => memories.has(item.fromId) && memories.has(item.toId) && item.sourceRefs.every(id => events.has(id))));
  }
}
