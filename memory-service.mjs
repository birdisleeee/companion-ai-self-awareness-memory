import path from 'node:path';
import { MemoryComponent } from './memory-component.mjs';
import { MemoryScheduler, localTime } from './engine/scheduler.mjs';
import { check, identifier } from './engine/memory-store.mjs';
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

class ServiceAgent {
  constructor(connection, receipts, receiptMode, monthlyReview) {
    this.monthlyReview = monthlyReview;
    Object.assign(this, { connection, receipts, receiptMode, agentId: connection.agentId, entityRef: connection.entityRef });
    const proxy = Object.fromEntries(MEMORY_STAGES.filter(s => s.method).map(s => [s.method, (at, opts) => this.runStage(s.id, at, opts)]));
    // The same slot file, policy and source checkpoints. No second schedule ledger.
    this.scheduler = new MemoryScheduler(connection.scheduler.store, proxy, connection.scheduler.policy);
  }
  status() { return { ...this.connection.status(), receiptMode: this.receiptMode, unresolvedTasks: this.receipts?.pending() ?? [], checkpoints: this.checkpoints() }; }
  checkpoints() {
    const state = this.connection.runtime.memoryStore.load();
    return MEMORY_STAGES.map(stage => {
      const log = state[stage.ledger], batch = stage.task === 'self_profile' ? log.job : log.batches.at(-1);
      return { stage: stage.id, name: stage.name, cursor: log.cursor ?? null, version: log.current?.version ?? null,
        checkpoint: batch ? { id: batch.id, status: batch.status, pageIndex: batch.pageIndex ?? null, attempts: batch.attempts ?? null } : null,
        unresolvedTasks: this.receipts?.pending(stage.task) ?? [] };
    });
  }
  recordEvent(event) { return this.connection.recordEvent(event); }
  recordOwnEvent(event) { return this.connection.recordOwnEvent(event); }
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
    if (this.receipts?.pending(stage.task).length) return { status: 'outcome_unknown', reason: 'reconcile_host_task', stage: id };
    if (stage.task === 'self_profile') {
      const job = this.connection.runtime.memoryStore.load().selfProfile.job;
      if (job && ['inflight', 'unknown'].includes(job.status) && this.receipts) {
        const row = this.receipts.entries().find(r => r.task === 'self_profile' && r.jobRef === job.id && r.status === 'answered');
        if (row) return this.connection.reconcileSelfProfile({ jobId: job.id, status: 'completed', output: this.receipts.answer(row.id), receipt: 'service_saved_host_answer' }, at);
      }
      return this.connection.profile.run(at);
    }
    const result = await this.connection.runtime[stage.method](at, options);
    if (['archive', 'integrate'].includes(stage.task)) {
      this.connection.rebuildSelfMemory();
      if (stage.task === 'integrate') this.connection.profile.rebuildView();
    }
    return result;
  }
  async maintain(at = this.connection.clock()) {
    const stages = {};
    for (const s of MEMORY_STAGES) stages[s.id] = await this.runStage(s.id, at);
    return { extraction: stages.incremental_extraction, archive: stages.episodic_consolidation,
      integration: stages.knowledge_integration, selfProfile: stages.self_profile_synthesis, stages };
  }
  async runDue(at = this.connection.clock()) {
    const result = await this.scheduler.runDue(at);
    if (this.monthlyReview && result.results.every(row => !['busy', 'timed_out', 'failed'].includes(row.status))) {
      const { timezone } = this.scheduler.policy, { day } = localTime(at, timezone);
      const slot = result.results.find(row => row.lane === 'archive')?.slotId;
      const archive = slot && this.scheduler.store.load().attempts.find(row => row.slotId === slot);
      if (archive?.status === 'succeeded' && ['complete', 'idle'].includes(archive.outcomeCode))
        result.monthlyReview = this.connection.profile.inviteMonthly(day.slice(0, 7), at);
    }
    const selfProfile = result.results.some(row => ['busy', 'timed_out'].includes(row.status)) ?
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
