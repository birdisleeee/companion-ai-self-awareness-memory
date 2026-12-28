import path from 'node:path';
import { MemoryComponent } from './memory-component.mjs';
import { MemoryScheduler, localTime } from './engine/scheduler.mjs';
import { check, identifier, digest, timestamp } from './engine/memory-store.mjs';
import { MEMORY_STAGES, memoryStage } from './engine/memory-stages.mjs';
import { HostTaskStore } from './engine/host-task-store.mjs';
export { MEMORY_STAGES } from './engine/memory-stages.mjs';

/** Trusted host service. Admitted bindings, not model arguments, select an owner. */
export class MemoryService {
  constructor(options) { this.component = new MemoryComponent(options); this.agents = new Map(); }
  connectAgent(key, identity, { runTask, receipts = 'service', receiptPolicy, monthlyReview = false, ...options } = {}) {
    check(identifier(key), 'INVALID_AGENT_KEY');
    check(['service', 'host_managed'].includes(receipts), 'INVALID_RECEIPT_MODE');
    check(typeof monthlyReview === 'boolean', 'INVALID_MONTHLY_REVIEW');
    const known = this.component.lookupAgent(identity);
    if (this.agents.has(key)) {
      const current = this.agents.get(key);
      check(known?.agentId === current.agentId && (identity.existingEntityRef === undefined || identity.existingEntityRef === current.entityRef), 'AGENT_KEY_BINDING_CHANGED');
      return current;
    }
    check(![...this.agents.values()].some(a => a.agentId === known?.agentId), 'AGENT_ALREADY_CONNECTED');
    let store;
    const callback = runTask && ((request, opts) => receipts === 'host_managed' ? runTask(request, opts) : store.run(request, opts, runTask));
    const connection = this.component.connectAgent(identity, { ...options, runTask: callback });
    if (receipts === 'service') store = new HostTaskStore(path.join(connection.runtime.directory, 'maintenance'), connection.agentId, receiptPolicy);
    const agent = new ServiceAgent(connection, store, receipts, monthlyReview);
    this.agents.set(key, agent); return agent;
  }
  agent(key) { check(this.agents.has(key), 'AGENT_NOT_ADMITTED'); return this.agents.get(key); }
  status() { return { stages: MEMORY_STAGES, agents: [...this.agents].map(([key, a]) => ({ key, ...a.status() })) }; }
  async runDue(at) {
    const results = [];
    for (const [key, agent] of this.agents) {
      try { results.push({ key, agentId: agent.agentId, result: await agent.runDue(at) }); }
      catch { results.push({ key, agentId: agent.agentId, result: { status: 'failed', reason: 'agent_maintenance_failed' } }); }
    }
    return { results };
  }
}

// Only rejected model payloads may acquire a new judgment identity. Transport,
// storage, ownership, stale inputs and uncertain outcomes must never use this path.
const rejectedPayload = /^(?:INVALID_(?:MEMORY_TASK_RESULT|ARCHIVE_DRAFT_ID|ARCHIVE_OUTPUT|CANDIDATE_REFERENCE|CATEGORY|EPISTEMIC_STATUS|EXTRACTION_OUTPUT|ITEM|MEMORY_ID|SELF_KIND|SELF_MEMORY_NATURE|SOURCE|TEXT|AUTHORED_PROFILE|REVIEW_FLAG|PROFILE_MATERIAL|INTEGRATION_(?:LINK|PLAN|SOURCE|TARGET))|EXTRACTION_REQUIRES_USER_SOURCE|DUPLICATE_MEMORY_ID|USER_FACT_REQUIRES_USER_SOURCE|SUBJECTIVE_REQUIRES_ASSISTANT_SOURCE|CANDIDATE_SOURCE_MISSING|SELF_REQUIRES_OWN_SOURCE|SELF_OWNER_HOST_ASSIGNED|SCHEDULE_DISABLED|UNKNOWN_PROFILE_REVISION|DUPLICATE_INTEGRATION_LINK|INTEGRATION_EVIDENCE_MISSING|INTEGRATION_LINK_CONFLICT)$/;

function fault(state, stage) {
  const profile = stage.task === 'self_profile';
  const log = state[stage.ledger], row = profile ? log.job : log.batches.at(-1);
  if (!row || !['failed','blocked','invalid'].includes(row.status)) return null;
  const reason = row.error ?? row.status;
  const id = row.id;
  const repairable = profile ? row.status === 'invalid' && row.input?.mode !== 'authored' &&
    reason !== 'PROFILE_CLAIM_CAPACITY' : rejectedPayload.test(reason);
  const ticket = digest([state.scope, stage.id, id, row.pageIndex, row.attempts, row.repair, reason]).slice(0, 32);
  return { stage: stage.id, task: stage.task, id, status: row.status, reason,
    page: row.pageIndex ?? null, previousTicket: row.repair?.ticket ?? null,
    ...(repairable ? { ticket } : {}) };
}

class ServiceAgent {
  constructor(connection, receipts, receiptMode, monthlyReview) {
    this.monthlyReview = monthlyReview;
    Object.assign(this, { connection, receipts, receiptMode, agentId: connection.agentId, entityRef: connection.entityRef });
    const proxy = Object.fromEntries(MEMORY_STAGES.filter(s => s.method).map(s => [s.method, (at, opts) => this.runStage(s.id, at, opts)]));
    // The same slot file, policy and source checkpoints. No second schedule ledger.
    proxy.stopOnFailure = true;
    this.scheduler = new MemoryScheduler(connection.scheduler.store, proxy, connection.scheduler.policy);
  }
  status() {
    const state = this.connection.runtime.memoryStore.load();
    return { ...this.connection.status(), receiptMode: this.receiptMode,
      unresolvedTasks: this.receipts?.pending() ?? [], checkpoints: this.checkpoints(state),
      issues: MEMORY_STAGES.map(s => fault(state, s)).filter(Boolean),
      counts: { sources: state.events.filter(e => e.active).length,
        pendingCandidates: state.candidates.filter(c => c.status === 'pending').length,
        activeMemories: state.memories.filter(m => m.active).length,
        experiences: state.memories.filter(m => m.active && m.category === 'experience').length,
        unarchivedSources: state.events.filter(e => e.active && e.seq > state.archive.cursor).length } };
  }
  retryInvalid(ticket, at = this.connection.clock()) {
    const store = this.connection.runtime.memoryStore, state = store.load();
    const issue = MEMORY_STAGES.map(s => fault(state, s)).find(f => ticket && f?.ticket === ticket);
    check(issue && !this.receipts?.pending().length, 'REPAIR_TICKET_UNAVAILABLE');
    const stage = memoryStage(issue.stage), log = state[stage.ledger];
    const profile = stage.task === 'self_profile';
    const row = profile ? log.job : log.batches.at(-1);
    if (this.receipts) {
      const ref = profile ? row.id : row.id + ':' + (issue.page ?? 0) + (row.repair ? ':' + row.repair.ticket : '');
      check(this.receipts.entries().some(r => r.task === stage.task && r.jobRef === ref && r.status === 'answered'), 'ANSWER_NOT_CONFIRMED');
    }
    if (profile) {
      row.status = 'superseded'; // Retain the rejected input/output in previousJobs.
    } else {
      row.status = 'ready'; row.attempts = 0; row.retryAt = null; row.leaseUntil = null;
      row.repair = { ticket, rejectedBecause: issue.reason };
      delete row.error;
    }
    state.audit.push({ type: 'invalid_answer_rearmed', at: timestamp(at), ...issue });
    store.commit(state.revision, state);
    return { status: 'rearmed', stage: stage.id, ticket };
  }
  checkpoints(state = this.connection.runtime.memoryStore.load()) {
    return MEMORY_STAGES.map(stage => {
      const log = state[stage.ledger], batch = stage.task === 'self_profile' ? log.job : log.batches.at(-1);
      return { stage: stage.id, name: stage.name, cursor: log.cursor ?? null, version: log.current?.version ?? null,
        lastSuccess: stage.task === 'self_profile' ? log.current?.at ?? null :
          log.batches.findLast(b => b.status === 'complete')?.completedAt ?? null,
        checkpoint: batch ? { id: batch.id, status: batch.status, pageIndex: batch.pageIndex ?? null, attempts: batch.attempts ?? null } : null,
        unresolvedTasks: this.receipts?.pending(stage.task) ?? [] };
    });
  }
  recordEvent(event) { return this.connection.recordEvent(event); }
  recordOwnEvent(event) { return this.connection.recordOwnEvent(event); }
  embeddingInput() {
    const state = this.connection.runtime.memoryStore.load();
    const active = state.memories.filter(m => m.active);
    return { revision: state.revision, total: active.length,
      documents: active.slice(-128).map(m => ({ id: m.id, text: [...m.text].slice(0, 512).join('') })) };
  }
  search(query, limit = 8, semantic) {
    check(typeof query === 'string' && query.trim().length && query.length <= 2000, 'INVALID_QUERY');
    return { memories: this.connection.runtime.pipeline.retrieve(query, { limit, semantic }) };
  }
  browse({ collection = 'moments', query = '', offset = 0, limit = 6, id } = {}) {
    check(['moments', 'self', 'profile'].includes(collection) && typeof query === 'string' && query.length <= 500 &&
      Number.isSafeInteger(offset) && offset >= 0 && Number.isInteger(limit) && limit > 0 && limit <= 20 &&
      (id === undefined || identifier(id)), 'INVALID_BROWSE_REQUEST');
    const state = this.connection.runtime.memoryStore.load(), profile = this.connection.profile.view(state);
    const records = collection === 'profile' ? profile.claims : state.memories.filter(m => m.active &&
      (collection === 'self' ? m.self?.authorRef === this.entityRef : m.category === 'experience') &&
      m.sourceRefs.every(ref => state.events.some(e => e.id === ref && e.active)));
    if (id !== undefined) {
      const row = records.find(m => m.id === id);
      check(row, 'RECORD_UNAVAILABLE');
      const links = state.integration.links.filter(l => [l.fromId, l.toId].includes(id) &&
        [l.fromId, l.toId].every(key => state.memories.some(m => m.id === key && m.active)) &&
        l.sourceRefs.every(ref => state.events.some(e => e.id === ref && e.active)));
      return { collection, version: profile.version, record: structuredClone(row), links };
    }
    const hits = records.filter(m => m.text.toLowerCase().includes(query.toLowerCase())).reverse();
    return { collection, version: profile.version, total: hits.length,
      next: offset + limit < hits.length ? offset + limit : null,
      items: hits.slice(offset, offset + limit).map(m => ({ id: m.id, at: m.createdAt, preview: m.text.slice(0, 160) })) };
  }
  selfMemory(limit) { return this.connection.selfMemory(limit); }
  requestParts(query, options) { return this.connection.requestParts(query, options); }
  context(query, options) { return this.connection.context(query, options); }
  rules() { return { MIND: this.connection.runtime.context().profile.MIND }; }
  readSource(id) { return this.connection.runtime.readSource(id); }
  revokeSource(id, at) { return this.connection.revokeSource(id, at); }
  async runStage(id, at = this.connection.clock(), options = {}) {
    const stage = memoryStage(id);
    if (this.receipts?.pending().length) return { status: 'outcome_unknown', reason: 'reconcile_host_task', stage: id };
    const issue = fault(this.connection.runtime.memoryStore.load(), stage);
    if (issue?.ticket) return { status: 'needs_review', reason: issue.reason, ticket: issue.ticket };
    if (stage.task === 'self_profile') {
      const job = this.connection.runtime.memoryStore.load().selfProfile.job;
      if (job && ['inflight', 'unknown'].includes(job.status) && this.receipts) {
        const row = this.receipts.entries().find(r => r.task === 'self_profile' && r.jobRef === job.id && r.status === 'answered');
        if (row) return this.connection.reconcileSelfProfile({ jobId: job.id, status: 'completed', output: this.receipts.answer(row.id), receipt: 'service_saved_host_answer' }, at);
      }
      return this.connection.profile.run(at);
    }
    let result;
    try { result = await this.connection.runtime[stage.method](at, options); }
    catch (error) {
      const failed = fault(this.connection.runtime.memoryStore.load(), stage);
      if (!failed) throw error;
      return { status: 'failed', error: failed.reason, batchId: failed.id };
    }
    if (['archive', 'integrate'].includes(stage.task)) {
      this.connection.rebuildSelfMemory();
      if (stage.task === 'integrate') this.connection.profile.rebuildView();
    }
    return result;
  }
  async maintain(at = this.connection.clock()) {
    const stages = {};
    let stop;
    for (const s of MEMORY_STAGES) {
      const result = stop ? { status: 'deferred', reason: 'upstream_' + stop } : await this.runStage(s.id, at);
      stages[s.id] = result;
      if (!['complete','idle','quiet','ready'].includes(result.status)) stop ??= result.status;
    }
    return { extraction: stages.incremental_extraction, archive: stages.episodic_consolidation,
      integration: stages.knowledge_integration, selfProfile: stages.self_profile_synthesis, stages };
  }
  async runDue(at = this.connection.clock()) {
    const blocker = this.status().issues.find(i => i.ticket && i.task !== 'self_profile');
    if (blocker) return { status: 'needs_review', issue: blocker, results: [] };
    const result = await this.scheduler.runDue(at);
    if (this.monthlyReview && result.results.every(row => !['busy', 'timed_out', 'failed'].includes(row.status))) {
      const { timezone } = this.scheduler.policy, { day } = localTime(at, timezone);
      const slot = result.results.find(row => row.lane === 'archive')?.slotId;
      const archive = slot && this.scheduler.store.load().attempts.find(row => row.slotId === slot);
      if (archive?.status === 'succeeded' && ['complete', 'idle'].includes(archive.outcomeCode))
        result.monthlyReview = this.connection.profile.inviteMonthly(day.slice(0, 7), at);
    }
    const selfProfile = result.results.some(row => ['busy', 'timed_out', 'failed'].includes(row.status)) ?
      { status: 'busy', reason: 'upstream_in_progress' } : await this.runStage('self_profile_synthesis', at);
    return { ...result, selfProfile };
  }
  reconcileSelfProfile(result, at) { return this.connection.reconcileSelfProfile(result, at); }
  reconcileTask(result, at = this.connection.clock()) {
    check(this.receipts, 'HOST_MANAGES_TASK_RECEIPTS');
    const resolved = this.receipts.reconcile(result);
    if (resolved.task === 'self_profile') {
      const job = this.connection.runtime.memoryStore.load().selfProfile.job;
      if (job?.id === resolved.jobRef && ['inflight', 'unknown'].includes(job.status))
        return this.connection.reconcileSelfProfile({ jobId: job.id, status: result.status, output: result.output, receipt: result.receipt }, at);
    }
    return resolved;
  }
}
