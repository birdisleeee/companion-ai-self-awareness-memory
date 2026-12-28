import { profileBrief, profileRequest } from './self-profile-engine.mjs';
import { MEMORY_CATEGORIES, check, digest, identifier, timestamp } from './memory-store.mjs';

export const DEFAULT_MEMORY_POLICY = Object.freeze({
  batchSize: 100, pageSize: 25, archiveEventLimit: 100, callbackTimeoutMs: 60000,
  retryAfterMs: 60000, maxAttempts: 3, maxCandidatesPerPage: 100, maxMemoriesPerBatch: 100,
  scheduleEnabled: false, extractionRoles: ['user'], selfEntityRef: null
});
const clone = value => structuredClone(value);
const active = event => event.active;
const failureCode = error => /^[A-Z][A-Z0-9_]{0,80}$/.test(error?.message ?? '') ? error.message : 'HOST_CALLBACK_FAILED';
function policyFor(options) {
  const p = { ...DEFAULT_MEMORY_POLICY, ...options };
  for (const key of ['batchSize', 'pageSize', 'archiveEventLimit', 'callbackTimeoutMs', 'retryAfterMs',
    'maxAttempts', 'maxCandidatesPerPage', 'maxMemoriesPerBatch']) {
    check(Number.isSafeInteger(p[key]) && p[key] > 0, 'INVALID_POLICY');
  }
  check(typeof p.scheduleEnabled === 'boolean', 'INVALID_POLICY');
  check(Array.isArray(p.extractionRoles) && p.extractionRoles.length > 0 &&
    new Set(p.extractionRoles).size === p.extractionRoles.length && p.extractionRoles.every(v => ['user', 'assistant'].includes(v)), 'INVALID_EXTRACTION_ROLES');
  check(p.selfEntityRef === null || identifier(p.selfEntityRef), 'INVALID_SELF_OWNER');
  p.extractionRoles = Object.freeze([...p.extractionRoles]);
  return p;
}
function abortIf(signal) { if (signal?.aborted) throw new Error('OPERATION_ABORTED'); }
async function bounded(callback, input, timeoutMs, signal) {
  abortIf(signal);
  const controller = new AbortController(); let timer, onAbort;
  try {
    return await Promise.race([
      Promise.resolve().then(() => { abortIf(signal); return callback({ ...input, signal: controller.signal }); }),
      new Promise((_, reject) => { timer = setTimeout(() => { controller.abort(); reject(new Error('CALLBACK_TIMEOUT')); }, timeoutMs); }),
      new Promise((_, reject) => {
        onAbort = () => { controller.abort(); reject(new Error('OPERATION_ABORTED')); };
        signal?.addEventListener('abort', onAbort, { once: true });
      })
    ]);
  } finally { clearTimeout(timer); signal?.removeEventListener('abort', onAbort); }
}
function delta(state, type, data, at) {
  state.deltas.push({ seq: state.nextDeltaSeq++, type, scope: state.scope, at, ...clone(data) });
}
function mutate(store, fn) {
  for (let attempt = 0; attempt < 3; attempt++) {
    const next = store.load(), revision = next.revision;
    const result = fn(next);
    if (result?.unchanged) return { state: next, result: result.value };
    try { return { state: store.commit(revision, next), result }; }
    catch (error) { if (error.message !== 'REVISION_CONFLICT' || attempt === 2) throw error; }
  }
}
function validateSources(item, sourceMap, { extraction = false, extractionRoles = ['user'] } = {}) {
  check(Array.isArray(item.sourceRefs) && item.sourceRefs.length > 0 && item.sourceRefs.length <= 100 &&
    new Set(item.sourceRefs).size === item.sourceRefs.length && item.sourceRefs.every(id => sourceMap.has(id)), 'INVALID_SOURCE');
  const roles = item.sourceRefs.map(id => sourceMap.get(id).role);
  check(['reported', 'observed', 'subjective', 'inference'].includes(item.epistemicStatus), 'INVALID_EPISTEMIC_STATUS');
  if (extraction) check(roles.every(role => extractionRoles.includes(role)), 'EXTRACTION_REQUIRES_USER_SOURCE');
  if (item.epistemicStatus === 'reported') check(roles.includes('user'), 'USER_FACT_REQUIRES_USER_SOURCE');
  if (item.epistemicStatus === 'subjective') check(roles.includes('assistant'), 'SUBJECTIVE_REQUIRES_ASSISTANT_SOURCE');
  // Transcript events support observations of the conversation, not independently verified outside facts.
  // Semantic truth and the choice between observed / inference remain the host's responsibility.
}
function validateItem(item, sourceMap, p, options = {}) {
  check(item && typeof item === 'object' && !Array.isArray(item), 'INVALID_ITEM');
  check(typeof item.text === 'string' && item.text.trim().length > 0 && item.text.length <= 12000, 'INVALID_TEXT');
  check(MEMORY_CATEGORIES.includes(item.category), 'INVALID_CATEGORY');
  check(p.scheduleEnabled || item.category !== 'schedule', 'SCHEDULE_DISABLED');
  validateSources(item, sourceMap, { ...options, extractionRoles: p.extractionRoles });
  let self;
  if (Object.hasOwn(item, 'selfKind')) {
    check(p.selfEntityRef && ['preference', 'stance', 'change', 'identity'].includes(item.selfKind), 'INVALID_SELF_KIND');
    check(['profile', 'reflection'].includes(item.category) && ['subjective', 'inference'].includes(item.epistemicStatus), 'INVALID_SELF_MEMORY_NATURE');
    check(!['self', 'authorRef', 'subjectRef', 'ownerRef', 'scope'].some(k => Object.hasOwn(item, k)), 'SELF_OWNER_HOST_ASSIGNED');
    check(item.sourceRefs.some(id => { const e = sourceMap.get(id); return e.role === 'assistant' && e.speakerRef === p.selfEntityRef; }), 'SELF_REQUIRES_OWN_SOURCE');
    self = { kind: item.selfKind, subjectRef: p.selfEntityRef, authorRef: p.selfEntityRef };
  }
  return { category: item.category, text: item.text.trim(), sourceRefs: [...item.sourceRefs].sort(), epistemicStatus: item.epistemicStatus,
    ...(self ? { self } : {}) };
}
function pagesOf(events, pageSize) {
  const pages = [];
  for (let i = 0; i < events.length; i += pageSize) pages.push(events.slice(i, i + pageSize));
  return pages;
}
function proof(events) {
  return { eventIds: events.map(e => e.id), eventCount: events.length,
    digest: digest(events), roles: [...new Set(events.map(e => e.role))],
    coverage: 'complete_snapshot', meaning: 'Program delivered every snapshot event; not proof of semantic comprehension.' };
}
function expiredBrief(state, batch) {
  if (!batch?.profileBrief?.claims.length) return false;
  const current = profileBrief(state);
  return batch.profileBrief.claims.some(old => !current.claims.some(c => c.id === old.id && digest(c) === digest(old)));
}
function pendingBatch(state, lane) { return state[lane].batches.find(b => !['complete', 'cancelled'].includes(b.status)); }
function available(batch, at, p) {
  if (batch.status === 'blocked') return 'attempt_limit';
  if (batch.leaseUntil && Date.parse(batch.leaseUntil) > Date.parse(at)) return 'in_progress';
  if (batch.retryAt && Date.parse(batch.retryAt) > Date.parse(at)) return 'backoff';
  if (batch.attempts >= p.maxAttempts) return 'attempt_limit';
  return null;
}
function claim(batch, at, p) {
  batch.status = 'running'; batch.attempts++; batch.runNumber = (batch.runNumber ?? 0) + 1;
  batch.runToken = `${batch.id}:${batch.runNumber}`;
  batch.startedAt = at; batch.leaseUntil = new Date(Date.parse(at) + p.callbackTimeoutMs + 1000).toISOString();
  batch.retryAt = null; return batch.runToken;
}
function failBatch(store, lane, id, token, at, code, p) {
  return mutate(store, state => {
    const batch = state[lane].batches.find(b => b.id === id);
    if (!batch || batch.runToken !== token || batch.status !== 'running') return { unchanged: true, value: false };
    batch.status = batch.attempts >= p.maxAttempts ? 'blocked' : 'failed'; batch.error = code;
    batch.leaseUntil = null; batch.retryAt = new Date(Date.parse(at) + p.retryAfterMs).toISOString();
    state.audit.push({ type: `${lane}_failed`, batchId: id, at, code }); return true;
  });
}

/** Local, embeddable memory workflow. Host callbacks supply judgments; no model client or message sender. */
export class MemoryPipeline {
  constructor(store, host = {}, options = {}) {
    check(store?.scope && typeof store.load === 'function', 'INVALID_STORE');
    this.store = store; this.host = host; this.policy = policyFor(options);
    this.scope = options.scope ?? store.scope;
    check(this.scope === store.scope, 'SCOPE_MISMATCH');
  }
  recordEvent(input) {
    check(input?.scope === this.scope, 'SCOPE_MISMATCH');
    check(identifier(input.id) && identifier(input.sessionId), 'INVALID_EVENT_ID');
    check(['user', 'assistant'].includes(input.role), 'INVALID_ROLE');
    check(typeof input.text === 'string' && input.text.trim().length && input.text.length <= 1000000, 'INVALID_TEXT');
    const at = timestamp(input.at);
    check(input.speakerRef === undefined || identifier(input.speakerRef), 'INVALID_SPEAKER_REF');
    if (input.origin !== undefined) check(input.origin && Object.keys(input.origin).sort().join(',') === 'kind,reference' &&
      ['conversation', 'diary', 'activity'].includes(input.origin.kind) && identifier(input.origin.reference), 'INVALID_SOURCE_ORIGIN');
    const event = { id: input.id, sessionId: input.sessionId, scope: input.scope, role: input.role, at, text: input.text,
      ...(input.speakerRef === undefined ? {} : { speakerRef: input.speakerRef }), ...(input.origin === undefined ? {} : { origin: clone(input.origin) }) };
    return mutate(this.store, state => {
      const found = state.events.find(e => e.id === input.id);
      if (found) {
        check(digest(Object.fromEntries(Object.keys(event).map(k => [k, found[k]]))) === digest(event), 'EVENT_ID_CONFLICT');
        return { unchanged: true, value: { recorded: false, event: clone(found) } };
      }
      const stored = { ...event, seq: state.nextSeq++, active: true };
      state.events.push(stored);
      delta(state, 'event_added', { id: stored.id, kind: 'event', text: stored.text, sourceRefs: [], role: stored.role }, at);
      return { recorded: true, event: clone(stored) };
    }).result;
  }
  async extractOnce(at, { signal } = {}) {
    abortIf(signal);
    at = timestamp(at); check(typeof this.host.extract === 'function', 'EXTRACT_CALLBACK_REQUIRED');
    const p = this.policy;
    const reservation = mutate(this.store, state => {
      let batch = pendingBatch(state, 'extraction');
      if (!batch) {
        const users = state.events.filter(e => active(e) && p.extractionRoles.includes(e.role) && e.seq > state.extraction.cursor).slice(0, p.batchSize);
        if (!users.length) return { unchanged: true, value: { status: 'idle' } };
        const id = `extract-${digest({ scope: state.scope, ids: users.map(e => e.id) }).slice(0, 24)}`;
        batch = { id, scope: state.scope, status: 'ready', eventIds: users.map(e => e.id), throughSeq: users.at(-1).seq,
          pages: pagesOf(users, p.pageSize).map((items, index) => ({ index, eventIds: items.map(e => e.id), status: 'pending', digest: digest(items) })),
          pageIndex: 0, attempts: 0, createdAt: at, leaseUntil: null,
          ...(p.selfEntityRef ? { selfOwnerRef: p.selfEntityRef } : {}) };
        state.extraction.batches.push(batch);
      }
      const reason = available(batch, at, p);
      if (reason) return { unchanged: true, value: { status: 'deferred', reason, batchId: batch.id } };
      const token = claim(batch, at, p);
      return { status: 'reserved', batch: clone(batch), token };
    }).result;
    if (reservation.status !== 'reserved') return reservation;
    const { batch, token } = reservation;
    const page = batch.pages[batch.pageIndex];
    const snapshot = this.store.load(), events = page.eventIds.map(id => snapshot.events.find(e => e.id === id));
    try {
      check(events.every(e => e?.active && e.scope === this.scope), 'SOURCE_REVOKED');
      const output = await bounded(this.host.extract, { batchId: batch.id, pageIndex: page.index, pageCount: batch.pages.length,
        scope: this.scope, at, events: clone(events), readProof: proof(events),
        ...(batch.repair ? { repair: clone(batch.repair) } : {}),
        ...(batch.selfOwnerRef ? { selfOwnerRef: batch.selfOwnerRef } : {}) }, p.callbackTimeoutMs, signal);
      abortIf(signal);
      check(Array.isArray(output) && output.length <= p.maxCandidatesPerPage, 'INVALID_EXTRACTION_OUTPUT');
      const sources = new Map(events.map(e => [e.id, e]));
      const items = output.map(item => validateItem(item, sources, p, { extraction: true }));
      const committed = mutate(this.store, state => {
        abortIf(signal);
        const current = state.extraction.batches.find(b => b.id === batch.id);
        check(current?.runToken === token && current.status === 'running', 'STALE_BATCH');
        check(events.every(e => state.events.some(s => s.id === e.id && s.active)), 'SOURCE_REVOKED');
        for (const [index, item] of items.entries()) {
          const fingerprint = digest(item), id = `candidate-${digest({ batchId: batch.id, page: page.index, index, fingerprint }).slice(0, 24)}`;
          if (!state.candidates.some(c => c.fingerprint === fingerprint && c.status !== 'invalidated')) {
            state.candidates.push({ id, ...item, fingerprint, batchId: batch.id, scope: state.scope, status: 'staged', createdAt: at });
          }
        }
        current.pages[page.index].status = 'complete'; current.pages[page.index].readProof = proof(events);
        current.pageIndex++; current.attempts = 0; delete current.repair; delete current.error; current.leaseUntil = null;
        current.status = current.pageIndex === current.pages.length ? 'complete' : 'ready';
        if (current.status === 'complete') {
          for (const candidate of state.candidates.filter(c => c.batchId === batch.id && c.status === 'staged')) candidate.status = 'pending';
          state.extraction.cursor = Math.max(state.extraction.cursor, current.throughSeq); current.completedAt = at;
        }
        state.audit.push({ type: 'extraction_page_committed', batchId: batch.id, pageIndex: page.index, at });
        return { status: current.status, batchId: batch.id, pageIndex: page.index, candidates: items.length };
      }).result;
      return committed;
    } catch (error) {
      const code = failureCode(error); failBatch(this.store, 'extraction', batch.id, token, at, code, p);
      return { status: 'failed', batchId: batch.id, pageIndex: page.index, error: code };
    }
  }
  async archiveOnce(at, { signal } = {}) {
    abortIf(signal);
    at = timestamp(at); check(typeof this.host.archive === 'function', 'ARCHIVE_CALLBACK_REQUIRED');
    const p = this.policy;
    const reservation = mutate(this.store, state => {
      let batch = pendingBatch(state, 'archive');
      if (expiredBrief(state, batch)) {
        batch.status = 'cancelled'; batch.cancelledAt = at; batch.leaseUntil = null;
        return { status: 'deferred', reason: 'profile_context_changed', batchId: batch.id };
      }
      if (!batch) {
        const candidates = state.candidates.filter(c => c.status === 'pending');
        const fresh = state.events.filter(e => active(e) && e.seq > state.archive.cursor).slice(0, p.archiveEventLimit);
        if (!candidates.length && !fresh.length) return { unchanged: true, value: { status: 'idle' } };
        const sourceIds = new Set(candidates.flatMap(c => c.sourceRefs));
        const sessionIds = new Set(state.events.filter(e => sourceIds.has(e.id) || fresh.some(f => f.id === e.id)).map(e => e.sessionId));
        // Read every original turn in each selected session at this snapshot, never just candidate snippets.
        const events = state.events.filter(e => active(e) && sessionIds.has(e.sessionId));
        const id = `archive-${digest({ scope: state.scope, candidateIds: candidates.map(c => c.id), eventIds: events.map(e => e.id), cursor: state.archive.cursor, generation: state.archive.batches.length }).slice(0, 24)}`;
        batch = { id, scope: state.scope, status: 'ready', candidateIds: candidates.map(c => c.id), eventIds: events.map(e => e.id),
          sessionIds: [...sessionIds], throughSeq: fresh.at(-1)?.seq ?? state.archive.cursor,
          readProof: proof(events), attempts: 0, createdAt: at, leaseUntil: null,
          ...(p.selfEntityRef ? { selfOwnerRef: p.selfEntityRef } : {}) };
        if (state.selfProfile) batch.profileBrief = profileBrief(state);
        state.archive.batches.push(batch);
      }
      const reason = available(batch, at, p);
      if (reason) return { unchanged: true, value: { status: 'deferred', reason, batchId: batch.id } };
      return { status: 'reserved', batch: clone(batch), token: claim(batch, at, p) };
    }).result;
    if (reservation.status !== 'reserved') return reservation;
    const { batch, token } = reservation;
    const snapshot = this.store.load(), events = batch.eventIds.map(id => snapshot.events.find(e => e.id === id));
    const candidates = batch.candidateIds.map(id => snapshot.candidates.find(c => c.id === id));
    try {
      check(events.every(e => e?.active && e.scope === this.scope), 'SOURCE_REVOKED');
      check(!expiredBrief(snapshot, batch), 'PROFILE_CONTEXT_CHANGED');
      check(candidates.every(c => c?.status === 'pending'), 'CANDIDATE_NOT_PENDING');
      const output = await bounded(this.host.archive, { batchId: batch.id, scope: this.scope, at,
        candidates: clone(candidates), events: clone(events), readProof: clone(batch.readProof),
        ...(batch.repair ? { repair: clone(batch.repair) } : {}),
        ...(batch.selfOwnerRef ? { selfOwnerRef: batch.selfOwnerRef } : {}),
        ...(batch.profileBrief ? { profileBrief: clone(batch.profileBrief) } : {}),
        pages: pagesOf(events, p.pageSize).map((page, index) => ({ index, events: clone(page), readProof: proof(page) })) }, p.callbackTimeoutMs, signal);
      abortIf(signal);
      check(Array.isArray(output) && output.length <= p.maxMemoriesPerBatch, 'INVALID_ARCHIVE_OUTPUT');
      const sources = new Map(events.map(e => [e.id, e]));
      const items = output.map(item => {
        check(identifier(item?.id), 'INVALID_MEMORY_ID');
        check(Array.isArray(item.candidateIds) && new Set(item.candidateIds).size === item.candidateIds.length &&
          item.candidateIds.every(id => batch.candidateIds.includes(id)), 'INVALID_CANDIDATE_REFERENCE');
        const clean = validateItem(item, sources, p);
        for (const id of item.candidateIds) {
          const candidate = candidates.find(c => c.id === id);
          check(candidate.sourceRefs.some(ref => clean.sourceRefs.includes(ref)), 'CANDIDATE_SOURCE_MISSING');
        }
        const request = profileRequest(item, clean, sources, batch);
        return { id: item.id, ...clean, candidateIds: [...item.candidateIds], ...(request ? { request } : {}) };
      });
      check(new Set(items.map(item => item.id)).size === items.length, 'DUPLICATE_MEMORY_ID');
      return mutate(this.store, state => {
        abortIf(signal);
        const current = state.archive.batches.find(b => b.id === batch.id);
        check(current?.runToken === token && current.status === 'running', 'STALE_BATCH');
        check(events.every(e => state.events.some(s => s.id === e.id && s.active)), 'SOURCE_REVOKED');
        check(!expiredBrief(state, current), 'PROFILE_CONTEXT_CHANGED');
        const saved = [];
        for (const { request, ...item } of items) {
          const fingerprint = digest({ category: item.category, text: item.text, sourceRefs: item.sourceRefs, epistemicStatus: item.epistemicStatus,
            ...(item.self ? { self: item.self } : {}) });
          const existingById = state.memories.find(m => m.id === item.id);
          check(!existingById || existingById.fingerprint === fingerprint, 'MEMORY_ID_CONFLICT');
          const existing = existingById ?? state.memories.find(m => m.active && m.fingerprint === fingerprint);
          if (existing) { check(existing.active, 'MEMORY_REVOKED'); saved.push(existing.id); continue; }
          const memory = { ...item, fingerprint, scope: state.scope, status: 'active', active: true, createdAt: at, batchId: batch.id };
          state.memories.push(memory); saved.push(memory.id);
          if (request) {
            const log = state.selfProfile;
            (log.requests ??= []).push({ ...request, memoryId: memory.id, at, status: 'pending' });
          }
          state.provenance.push({ memoryId: memory.id, sourceRefs: clone(memory.sourceRefs), candidateIds: clone(memory.candidateIds),
            batchId: batch.id, sourceDigest: digest(events.filter(e => memory.sourceRefs.includes(e.id))), at });
          delta(state, 'memory_added', { id: memory.id, kind: 'memory', text: memory.text,
            sourceRefs: memory.sourceRefs, category: memory.category, epistemicStatus: memory.epistemicStatus }, at);
        }
        const accepted = new Set(items.flatMap(m => m.candidateIds));
        for (const candidate of state.candidates.filter(c => batch.candidateIds.includes(c.id))) {
          check(candidate.status === 'pending', 'CANDIDATE_NOT_PENDING');
          candidate.status = accepted.has(candidate.id) ? 'archived' : 'skipped'; candidate.handledAt = at; candidate.archiveBatchId = batch.id;
        }
        current.status = 'complete'; current.leaseUntil = null; current.completedAt = at; current.memoryIds = saved;
        state.archive.cursor = Math.max(state.archive.cursor, current.throughSeq);
        state.audit.push({ type: 'archive_committed', batchId: batch.id, at, memoryIds: saved });
        return { status: 'complete', batchId: batch.id, memoryIds: saved };
      }).result;
    } catch (error) {
      const code = failureCode(error); failBatch(this.store, 'archive', batch.id, token, at, code, p);
      return { status: 'failed', batchId: batch.id, error: code };
    }
  }
  retryBatch(lane, id, at) {
    check(['extraction', 'archive'].includes(lane), 'INVALID_LANE'); at = timestamp(at);
    return mutate(this.store, state => {
      const batch = state[lane].batches.find(b => b.id === id);
      check(batch && ['blocked', 'failed'].includes(batch.status), 'BATCH_NOT_RETRYABLE');
      batch.status = 'ready'; batch.attempts = 0; batch.retryAt = null;
      state.audit.push({ type: 'batch_manually_rearmed', lane, batchId: id, at }); return { batchId: id };
    }).result;
  }
  revokeSource(id, at) {
    at = timestamp(at);
    return mutate(this.store, state => {
      const event = state.events.find(e => e.id === id);
      check(event, 'SOURCE_NOT_FOUND');
      if (!event.active) return { unchanged: true, value: { revoked: false } };
      event.active = false; event.revokedAt = at;
      for (const c of state.candidates.filter(c => c.sourceRefs.includes(id))) c.status = 'invalidated';
      const memoryIds = [];
      for (const m of state.memories.filter(m => m.active && m.sourceRefs.includes(id))) {
        m.active = false; m.status = 'invalidated'; m.revokedAt = at; memoryIds.push(m.id);
      }
      for (const lane of ['extraction', 'archive']) {
        for (const batch of state[lane].batches.filter(b => !['complete', 'cancelled'].includes(b.status) &&
          (b.eventIds.includes(id) || (lane === 'archive' && expiredBrief(state, b))))) {
          batch.status = 'cancelled'; batch.cancelledAt = at; batch.leaseUntil = null;
          // Uncommitted staged candidates must not survive a cancelled extraction batch.
          for (const c of state.candidates.filter(c => c.batchId === batch.id && c.status === 'staged')) c.status = 'invalidated';
        }
      }
      for (const request of state.selfProfile?.requests ?? []) {
        if (request.status === 'pending' && memoryIds.includes(request.memoryId)) request.status = 'revoked';
      }
      delta(state, 'source_revoked', { id, memoryIds }, at);
      state.audit.push({ type: 'source_revoked', id, memoryIds, at }); return { revoked: true, memoryIds };
    }).result;
  }
  deltas(afterSeq = 0) {
    check(Number.isSafeInteger(afterSeq) && afterSeq >= 0, 'INVALID_CURSOR');
    return clone(this.store.load().deltas.filter(d => d.seq > afterSeq));
  }
  retrieve(query, { limit = 5, includeEvents = false, semantic } = {}) {
    check(typeof query === 'string' && query.trim().length && Number.isInteger(limit) && limit > 0 && limit <= 100, 'INVALID_QUERY');
    const state = this.store.load();
    const documents = [ ...state.memories.filter(m => m.active).map(m => ({ ...m, kind: 'memory' })),
      ...(includeEvents ? state.events.filter(active).map(e => ({ ...e, kind: 'event', sourceRefs: [e.id] })) : []) ];
    // BM25 over the complete active collection. Count document frequencies once per term.
    const terms = new Set(tokenize(query)), df = new Map();
    const tokenized = documents.map(d => tokenize(d.text));
    for (const tokens of tokenized) for (const term of new Set(tokens))
      if (terms.has(term)) df.set(term, (df.get(term) ?? 0) + 1);
    const mean = tokenized.reduce((sum, words) => sum + words.length, 0) / documents.length || 1;
    const lexical = new Map();
    for (const [index, tokens] of tokenized.entries()) {
      const frequency = new Map();
      for (const term of tokens) if (terms.has(term)) frequency.set(term, (frequency.get(term) ?? 0) + 1);
      const lengthPenalty = 1.2 * (0.25 + 0.75 * tokens.length / mean);
      let score = 0;
      for (const [term, tf] of frequency) {
        const n = df.get(term);
        score += Math.log1p((documents.length - n + 0.5) / (n + 0.5)) * tf * 2.2 / (tf + lengthPenalty);
      }
      if (documents[index].text.toLocaleLowerCase().includes(query.toLocaleLowerCase().trim())) score += 2;
      if (score > 0) lexical.set(index, score);
    }
    // External ranking is a hint, never a source of text, permissions or extra IDs.
    const ranked = semantic?.revision === state.revision && Array.isArray(semantic.ids) ?
      [...new Set(semantic.ids.slice(0, 128))] : [];
    const scores = new Map(lexical);
    if (ranked.length) {
      const sorted = [...lexical.keys()].sort((a, b) => lexical.get(b) - lexical.get(a));
      sorted.forEach((index, rank) => scores.set(index, 1 / (61 + rank)));
      documents.forEach((doc, index) => {
        const rank = doc.kind === 'memory' ? ranked.indexOf(doc.id) : -1;
        if (rank >= 0) scores.set(index, (scores.get(index) ?? 0) + 1 / (61 + rank));
      });
    }
    return [...scores].map(([index, score]) => {
      const doc = documents[index];
      return { id: doc.id, kind: doc.kind, text: doc.text, category: doc.category ?? null,
        epistemicStatus: doc.epistemicStatus ?? 'observed', sourceRefs: clone(doc.sourceRefs), scope: state.scope, score };
    }).sort((a, b) => b.score - a.score || a.id.localeCompare(b.id)).slice(0, limit);
  }
}

/** Unicode words plus Han bigrams for BM25. */
export function tokenize(text) {
  const normalized = text.normalize('NFKC').toLocaleLowerCase();
  const words = normalized.match(/[\p{L}\p{N}]+/gu) ?? [], result = [];
  for (const word of words) {
    const runs = word.match(/\p{Script=Han}+|[^\p{Script=Han}]+/gu) ?? [];
    for (const run of runs) {
      if (/^\p{Script=Han}+$/u.test(run)) {
        const chars = [...run];
        if (chars.length === 1) result.push(run);
        else for (let i = 0; i < chars.length - 1; i++) result.push(chars[i] + chars[i + 1]);
      } else result.push(run);
    }
  }
  return result;
}
