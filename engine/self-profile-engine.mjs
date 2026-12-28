import fs from 'node:fs';
import path from 'node:path';
import crypto from 'node:crypto';
import { atomicWrite, check, digest, identifier, timestamp } from './memory-store.mjs';
import { withFileLock } from './file-lock.mjs';
import { privateDirectory, ordinaryFile } from './private-paths.mjs';

const clone = value => structuredClone(value);
const HEADER = '<!-- generated self-profile; canonical: memory-state.json -->\n';
function change(store, action) {
  for (let i = 0; i < 3; i++) {
    const state = store.load(), outcome = action(state);
    if (outcome.unchanged) return clone(outcome.result);
    try { store.commit(state.revision, state); return clone(outcome.result); }
    catch (error) { if (error.message !== 'REVISION_CONFLICT' || i === 2) throw error; }
  }
}
// Eligibility belongs to a committed record. No draft or reader can assign the author.
export function profileRequest(item, clean, sources, batch) {
  const direct = Object.hasOwn(item, 'profile_write'), review = Object.hasOwn(item, 'profile_review');
  if (!direct && !review) return null;
  check(direct !== review && batch.profileBrief && batch.selfOwnerRef &&
    (clean.self || clean.category === 'experience') &&
    clean.sourceRefs.some(id => sources.get(id)?.role === 'assistant' &&
      sources.get(id).speakerRef === batch.selfOwnerRef), 'INVALID_PROFILE_MATERIAL');
  if (review) {
    check(item.profile_review === true, 'INVALID_REVIEW_FLAG');
    return { mode: 'review' };
  }
  const w = item.profile_write;
  check(w && typeof w === 'object' && Object.keys(w).every(k => ['text', 'brief', 'nature', 'revise', 'version'].includes(k)) &&
    typeof w.text === 'string' && w.text.trim() && w.text.length <= 12000 &&
    (w.brief === undefined ? w.text.length <= 600 : typeof w.brief === 'string' && w.brief.trim() && w.brief.length <= 600) &&
    ['subjective', 'inference'].includes(w.nature ?? 'subjective'), 'INVALID_AUTHORED_PROFILE');
  if (w.revise !== undefined || w.version !== undefined)
    check(identifier(w.revise) && batch.profileBrief.version === w.version &&
      batch.profileBrief.claims.some(c => c.id === w.revise), 'UNKNOWN_PROFILE_REVISION');
  return { mode: 'authored', write: clone(w) };
}

// Track each claim's own evidence and corrective edges, independently of unrelated additions.
function evidence(state, c) {
  const ids = new Set(c.memoryIds), refs = new Set(c.sourceRefs);
  const memories = state.memories.filter(m => m.active && ids.has(m.id));
  if (memories.length !== ids.size) return null;
  for (const m of memories) for (const id of m.sourceRefs) refs.add(id);
  const links = state.integration.links.filter(l => ['updates', 'corrects'].includes(l.kind) && ids.has(l.toId) &&
    state.memories.some(m => m.active && m.id === l.fromId) && l.sourceRefs.every(id => state.events.some(e => e.active && e.id === id)));
  const events = state.events.filter(e => e.active && refs.has(e.id));
  return events.length === refs.size ? digest({ memories, events, links }) : null;
}
function liveClaims(state) {
  return (state.selfProfile.current?.claims ?? []).filter(c => c.evidence && evidence(state, c) === c.evidence);
}
export function profileBrief(state) {
  return { version: state.selfProfile.current?.version ?? 0,
    claims: liveClaims(state).slice(-12).map(c => ({ id: c.id, text: c.brief ?? c.text.slice(0, 600), nature: c.nature })) };
}
function snapshot(state, entityRef) {
  const log = state.selfProfile, current = log.current;
  const active = new Map(state.memories.filter(m => m.active).map(m => [m.id, m]));
  const valid = liveClaims(state), affected = (current?.claims ?? []).filter(c => !valid.includes(c));
  const waiting = (log.requests ?? []).filter(r => r.status === 'pending' && active.has(r.memoryId));
  const first = waiting[0], direct = first?.mode === 'authored';
  const requests = direct ? [first] : waiting.filter(r => r.mode === 'review').slice(0, 8);
  const ids = new Set(requests.map(r => r.memoryId));
  if (direct) for (const l of state.integration.links)
    if (l.toId === first.memoryId && l.kind !== 'related' && active.has(l.fromId)) ids.add(l.fromId);
  if (!direct) {
    for (const claim of affected) for (const id of claim.memoryIds) if (active.has(id)) ids.add(id);
    // Include the immediate context of a selected experience, never every past session.
    const batches = new Set(requests.map(r => active.get(r.memoryId).batchId));
    const related = [...active.values()].filter(m => m.self || batches.has(m.batchId));
    if (ids.size) for (const m of related.slice(-8)) ids.add(m.id);
    const seeds = new Set(ids);
    for (const l of state.integration.links) if (seeds.has(l.fromId) || seeds.has(l.toId)) {
      if (active.has(l.fromId) && active.has(l.toId)) { ids.add(l.fromId); ids.add(l.toId); }
    }
  }
  const memories = [...active.values()].filter(m => ids.has(m.id));
  const refs = new Set(memories.flatMap(m => m.sourceRefs));
  const events = state.events.filter(e => e.active && refs.has(e.id));
  check(events.length === refs.size, 'PROFILE_SOURCE_UNAVAILABLE');
  const links = state.integration.links.filter(l => ids.has(l.fromId) && ids.has(l.toId) && l.sourceRefs.every(id => refs.has(id)));
  const data = { scope: state.scope, entityRef, version: current?.version ?? 0, memories, events, links,
    requests, affectedIds: affected.map(c => c.id), mode: direct ? 'authored' : 'review' };
  return { ...clone(data), fingerprint: digest(data) };
}
function normalize(output, input) {
  check(output && Object.keys(output).join(',') === 'claims' && Array.isArray(output.claims) && output.claims.length <= 40, 'INVALID_SELF_PROFILE');
  const memories = new Map(input.memories.map(m => [m.id, m])), events = new Set(input.events.map(e => e.id));
  const claims = output.claims.map(c => {
    check(c && Object.keys(c).sort().join(',') === 'id,kind,memoryIds,nature,sourceRefs,text', 'INVALID_PROFILE_CLAIM');
    check(identifier(c.id) && ['pattern', 'lesson', 'question'].includes(c.kind) && ['inference', 'subjective'].includes(c.nature), 'INVALID_PROFILE_CLAIM');
    check(typeof c.text === 'string' && c.text.trim() && c.text.length <= 4000, 'INVALID_PROFILE_CLAIM');
    for (const field of ['memoryIds', 'sourceRefs']) check(Array.isArray(c[field]) && c[field].length > 0 && c[field].length <= 100 && new Set(c[field]).size === c[field].length, 'INVALID_PROFILE_SOURCE');
    check(c.memoryIds.every(id => memories.has(id)) && c.sourceRefs.every(id => events.has(id)), 'INVALID_PROFILE_SOURCE');
    check(c.memoryIds.every(id => memories.get(id).sourceRefs.some(ref => c.sourceRefs.includes(ref))) &&
      c.sourceRefs.every(ref => c.memoryIds.some(id => memories.get(id).sourceRefs.includes(ref))), 'PROFILE_EVIDENCE_MISMATCH');
    if (c.nature === 'subjective') check(input.events.some(e => c.sourceRefs.includes(e.id) && e.role === 'assistant'), 'PROFILE_ASSISTANT_SOURCE_REQUIRED');
    return { ...clone(c), text: c.text.trim() };
  });
  check(new Set(claims.map(c => c.id)).size === claims.length, 'DUPLICATE_PROFILE_CLAIM');
  return { claims };
}

function authored(input) {
  const { write, memoryId } = input.requests[0];
  check(write.version === undefined || write.version === input.version, 'STALE_PROFILE_REVISION');
  check(!input.links.some(l => l.toId === memoryId && l.kind !== 'related'), 'AUTHORED_EVIDENCE_CHANGED');
  const memory = input.memories.find(m => m.id === memoryId);
  return { claims: [{ id: write.revise ?? 'authored-' + digest(memoryId).slice(0, 28),
    kind: 'pattern', nature: write.nature ?? 'subjective', text: write.text.trim(),
    brief: write.brief?.trim() ?? write.text.trim(), memoryIds: [memoryId], sourceRefs: memory.sourceRefs }] };
}
function mergeClaims(state, input, output) {
  const live = liveClaims(state);
  let incoming;
  if (input.mode === 'authored') {
    const revision = input.requests[0].write.revise;
    check(!revision || live.some(c => c.id === revision), 'STALE_PROFILE_REVISION');
    incoming = authored(input).claims;
  } else {
    incoming = normalize(output, input).claims;
    for (const c of incoming) {
      const old = live.find(x => x.id === c.id);
      check(!old || (!old.authored && old.memoryIds.some(id => c.memoryIds.includes(id))), 'UNRELATED_PROFILE_REPLACEMENT');
      check(input.events.some(e => c.sourceRefs.includes(e.id) && e.role === 'assistant' &&
        e.speakerRef === input.entityRef), 'PROFILE_OWN_SOURCE_REQUIRED');
      check(input.links.every(l => l.kind === 'related' || !c.memoryIds.includes(l.toId) ||
        c.memoryIds.includes(l.fromId)), 'PROFILE_CORRECTION_MISSING');
    }
  }
  const replaced = new Set(incoming.map(c => c.id));
  // A separate authored entry must not consume corrections awaiting a later review.
  // Keep affected evidence internally, still hidden by liveClaims on every read.
  const retain = input.mode === 'authored' ? (state.selfProfile.current?.claims ?? []).filter(c =>
    live.includes(c) || c.memoryIds.some(id => state.memories.some(m => m.id === id && m.active))) : live;
  const merged = [...retain.filter(c => !replaced.has(c.id)), ...incoming.map(c => ({
    ...c, authored: input.mode === 'authored', evidence: evidence(state, c)
  }))];
  check(merged.length <= 40, 'PROFILE_CLAIM_CAPACITY');
  return merged;
}

/** Small-library, source-backed synthesis. Unknown generation is never retried. */
export class SelfProfileEngine {
  constructor(store, { entityRef, directory, synthesize, timeoutMs = 60000, maxMemories = 100, maxEvents = 1000, maxChars = 200000, maxHistory = 100 }) {
    check(identifier(entityRef) && [timeoutMs, maxMemories, maxEvents, maxChars, maxHistory].every(v => Number.isSafeInteger(v) && v > 0), 'INVALID_PROFILE_CONFIGURATION');
    Object.assign(this, { store, entityRef, directory, synthesize, timeoutMs, maxMemories, maxEvents, maxChars, maxHistory });
  }
  initialize() {
    privateDirectory(this.directory);
    change(this.store, state => {
      if (state.selfProfile) {
        check(state.selfProfile.entityRef === this.entityRef && Array.isArray(state.selfProfile.history), 'PROFILE_OWNER_MISMATCH');
        return { unchanged: true, result: null };
      }
      state.selfProfile = { entityRef: this.entityRef, current: null, history: [], previousJobs: [], job: null };
      return { result: null };
    });
    this.rebuildView(); return this;
  }
  view(state = this.store.load()) {
    const log = state.selfProfile, claims = liveClaims(state), input = snapshot(state, this.entityRef);
    const stale = input.affectedIds.length > 0;
    return { entityRef: this.entityRef, scope: state.scope, sourceRevision: state.revision,
      status: !log.current ? 'empty' : stale ? 'stale' : 'current', version: log.current?.version ?? 0,
      claims: clone(claims), needsRefresh: stale || input.requests.length > 0,
      pending: (log.requests ?? []).filter(r => r.status === 'pending' && state.memories.some(m => m.active && m.id === r.memoryId)).length };
  }
  editable() {
    const filename = path.join(this.directory, 'profile.md'); ordinaryFile(filename);
    if (!fs.existsSync(filename)) return true;
    const text = fs.readFileSync(filename, 'utf8'), at = text.lastIndexOf('<!-- view:');
    return at > 0 && text.startsWith(HEADER) && text.slice(at) === '<!-- view:' + digest(text.slice(0, at)) + ' -->\n';
  }
  rebuildView() {
    privateDirectory(this.directory);
    return withFileLock(this.store.lock, () => {
      const filename = path.join(this.directory, 'profile.md'); ordinaryFile(filename);
      if (!this.editable()) return { status: 'needs_review', reason: 'profile_view_conflict' };
      const view = this.view();
      const text = view.claims.map(c => `## ${c.id}\n\n${c.text}\n\n- 性质：${c.nature}\n- 记忆依据：${c.memoryIds.join(', ')}\n- 原始来源：${c.sourceRefs.join(', ')}\n`).join('\n');
      const body = `${HEADER}# Agent self-profile\n\n- 状态：${view.status}\n- 版本：${view.version}\n\n${text}`;
      const content = body + '<!-- view:' + digest(body) + ' -->\n';
      if (!fs.existsSync(filename) || fs.readFileSync(filename, 'utf8') !== content) atomicWrite(filename, content);
      return view;
    });
  }
  publish(jobId, at) {
    if (!this.editable()) return { status: 'needs_review', reason: 'profile_view_conflict' };
    const outcome = change(this.store, state => {
      const log = state.selfProfile, job = log.job;
      check(job?.id === jobId && job.status === 'answered', 'PROFILE_JOB_MISMATCH');
      if (snapshot(state, this.entityRef).fingerprint !== job.input.fingerprint) {
        job.status = 'stale'; return { result: { status: 'rejected', reason: 'source_changed' } };
      }
      let plan;
      try { plan = { claims: mergeClaims(state, job.input, job.output) }; }
      catch (error) { job.status = 'invalid'; job.error = error.message; return { result: { status: 'needs_review', reason: error.message } }; }
      for (const req of log.requests ?? []) if (req.status === 'pending' && job.input.requests.some(r => r.memoryId === req.memoryId)) {
        req.status = 'complete'; req.jobId = jobId;
      }
      if (log.current) log.history.push(clone(log.current));
      log.current = { version: (log.current?.version ?? 0) + 1, at, entityRef: this.entityRef,
        fingerprint: job.input.fingerprint, claims: plan.claims, jobId, mode: job.input.mode,
        basis: { memories: job.input.memories.map(m => ({ id: m.id, fingerprint: digest(m) })),
          sources: job.input.events.map(e => ({ id: e.id, fingerprint: digest(e) })), linksFingerprint: digest(job.input.links) } };
      job.status = 'complete'; delete job.output; delete job.input;
      return { result: { status: 'complete', version: log.current.version, claims: liveClaims(state).length } };
    });
    const projected = this.rebuildView();
    return projected.reason === 'profile_view_conflict' ? projected : outcome;
  }
  // Opt-in opportunity to revisit new material. A local month has a single durable invitation.
  inviteMonthly(month, at) {
    check(/^\d{4}-\d{2}$/.test(month), 'INVALID_REVIEW_MONTH');
    return change(this.store, state => {
      const log = state.selfProfile, idle = reason => ({ unchanged: true, result: reason });
      if (log.monthly?.month >= month) return idle('already_invited');
      if (!this.editable() || ['unknown', 'inflight', 'answered', 'invalid'].includes(log.job?.status) ||
          this.view(state).needsRefresh) return idle('profile_pending');
      const fresh = state.memories.slice(log.monthly?.through ?? 0).filter(m => m.active &&
        (m.self || m.category === 'experience') && m.sourceRefs.some(ref =>
          state.events.some(e => e.id === ref && e.active && e.speakerRef === this.entityRef && e.role === 'assistant')));
      if (!fresh.length) return idle('no_material');
      const selected = fresh.slice(-8);
      log.monthly = { month, at, through: state.memories.length, available: fresh.length, selected: selected.length };
      for (const m of selected) (log.requests ??= []).push({ mode: 'review', month, memoryId: m.id, at, status: 'pending' });
      return { result: 'invited' };
    });
  }
  saveAnswer(id, output, expected = ['inflight']) {
    try {
      if (typeof output === 'string') { check(output.length <= this.maxChars, 'PROFILE_OUTPUT_BUDGET'); output = JSON.parse(output); }
      const raw = JSON.stringify(output);
      check(typeof raw === 'string' && raw.length <= this.maxChars, 'PROFILE_OUTPUT_BUDGET');
      output = JSON.parse(raw);
    } catch {
      change(this.store, current => {
        const job = current.selfProfile.job;
        check(job?.id === id && expected.includes(job.status), 'PROFILE_JOB_MISMATCH'); job.status = 'invalid';
        job.error = 'INVALID_SERIALIZABLE_PROFILE_OUTPUT';
        if (typeof output === 'string' && output.length <= this.maxChars) job.rawResponse = output;
        return { result: null };
      });
      return false;
    }
    change(this.store, current => {
      const job = current.selfProfile.job;
      check(job?.id === id && expected.includes(job.status), 'PROFILE_JOB_MISMATCH');
      Object.assign(job, { status: 'answered', output }); return { result: null };
    });
    return true;
  }
  // Trusted host reconciliation only: confirm the old provider request has settled.
  reconcile({ jobId, status, output, receipt }, at) {
    at = timestamp(at);
    check(identifier(jobId) && ['completed', 'not_completed'].includes(status) &&
      typeof receipt === 'string' && receipt.trim() && receipt.length <= 1000, 'INVALID_PROFILE_RECONCILIATION');
    change(this.store, state => {
      const job = state.selfProfile.job;
      check(job?.id === jobId && ['inflight', 'unknown'].includes(job.status), 'PROFILE_JOB_MISMATCH');
      job.reconciliation = { at, status, receipt };
      if (status === 'not_completed') job.status = 'abandoned';
      return { result: null };
    });
    if (status === 'not_completed') return { status: 'reconciled', reason: 'confirmed_not_completed' };
    if (!this.saveAnswer(jobId, output, ['inflight', 'unknown'])) return { status: 'needs_review', reason: 'invalid_serializable_profile_output' };
    return this.publish(jobId, at);
  }
  async run(at) {
    at = timestamp(at);
    const state = this.store.load(), input = snapshot(state, this.entityRef), log = state.selfProfile;
    if (!this.editable()) return { status: 'needs_review', reason: 'profile_view_conflict' };
    if (log.job?.status === 'answered') return this.publish(log.job.id, at);
    if (['inflight', 'unknown'].includes(log.job?.status)) return { status: 'outcome_unknown', reason: 'reconcile_before_new_generation' };
    if (!input.memories.length) { return { status: 'quiet', reason: log.current ? 'sources_unchanged' : 'no_committed_memories' }; }
    const direct = input.mode === 'authored';
    const safePrevious = log.current ? { version: log.current.version, at: log.current.at,
      claims: clone(liveClaims(state).filter(c => c.memoryIds.some(id => input.memories.some(m => m.id === id)))) } : null;
    if (input.memories.length > this.maxMemories || input.events.length > this.maxEvents ||
      JSON.stringify({ ...input, previousProfile: safePrevious }).length > this.maxChars) return { status: 'needs_review', reason: 'profile_input_budget_exceeded' };
    if (log.history.length >= this.maxHistory || (log.previousJobs ?? []).length >= this.maxHistory) return { status: 'needs_review', reason: 'profile_history_capacity' };
    if (['invalid', 'stale'].includes(log.job?.status) && log.job.fingerprint === input.fingerprint) return { status: 'needs_review', reason: 'saved_result_requires_review' };
    if (!direct && typeof this.synthesize !== 'function') return { status: 'unconfigured', reason: 'synthesis_adapter_required' };
    const id = crypto.randomUUID();
    const reserved = change(this.store, current => {
      const pending = current.selfProfile.job;
      if (pending && ['inflight', 'unknown', 'answered'].includes(pending.status)) return { unchanged: true, result: false };
      if (current.selfProfile.current?.fingerprint === input.fingerprint) return { unchanged: true, result: false };
      check(snapshot(current, this.entityRef).fingerprint === input.fingerprint, 'PROFILE_INPUT_CHANGED');
      current.selfProfile.previousJobs ??= [];
      if (pending) current.selfProfile.previousJobs.push(clone(pending));
      current.selfProfile.job = { id, fingerprint: input.fingerprint, status: direct ? 'answered' : 'inflight', at, input };
      return { result: true };
    });
    if (!reserved) return { status: 'busy' };
    if (direct) return this.publish(id, at);
    const controller = new AbortController(); let timer, output;
    try {
      output = await Promise.race([
        Promise.resolve().then(() => this.synthesize({ ...clone(input), jobId: id, previousProfile: safePrevious, signal: controller.signal })),
        new Promise((_, reject) => { timer = setTimeout(() => { controller.abort(); reject(new Error('PROFILE_TIMEOUT')); }, this.timeoutMs); })
      ]);
    } catch {
      change(this.store, current => {
        const job = current.selfProfile.job;
        if (job?.id !== id || job.status !== 'inflight') return { unchanged: true, result: null };
        job.status = 'unknown';
        return { result: null };
      });
      return { status: 'outcome_unknown', reason: 'reconcile_before_new_generation' };
    } finally { clearTimeout(timer); }
    if (!this.saveAnswer(id, output)) return { status: 'needs_review', reason: 'invalid_serializable_profile_output' };
    return this.publish(id, at);
  }
}
