import fs from 'node:fs';
import path from 'node:path';
import { fileURLToPath } from 'node:url';
import { MemoryRuntime, MemoryScheduler, FileScheduleStore, createMemoryHost } from './memory-runtime.mjs';
import { SelfProfileEngine } from './engine/self-profile-engine.mjs';
import { selfMemoryView, rebuildSelfMemory } from './engine/self-memory.mjs';
import { atomicWrite, check, digest, identifier } from './engine/memory-store.mjs';
import { withFileLock } from './engine/file-lock.mjs';
import { assertSeparateDataDirectory } from './engine/runtime-directory.mjs';
import { privateDirectory, ordinaryFile, noAliases } from './engine/private-paths.mjs';

const root = path.dirname(fileURLToPath(import.meta.url)), clone = value => structuredClone(value);
const preset = fs.readFileSync(path.join(root, 'templates/agent-profile-synthesis.md'), 'utf8');
function binding(value) {
  check(value && identifier(value.hostId) && identifier(value.profileId), 'STABLE_HOST_BINDING_REQUIRED');
  return { hostId: value.hostId, profileId: value.profileId };
}
function read(filename) { ordinaryFile(filename); return JSON.parse(fs.readFileSync(filename, 'utf8')); }
function write(filename, value) { ordinaryFile(filename); atomicWrite(filename, `${JSON.stringify(value, null, 2)}\n`); }
function ensure(filename, value) {
  ordinaryFile(filename);
  if (fs.existsSync(filename)) check(JSON.stringify(read(filename)) === JSON.stringify(value), 'COMPONENT_IDENTITY_CONFLICT');
  else write(filename, value);
}

/** Trusted-host library facade. Not an authenticated server or a Hermes plugin. */
export class MemoryComponent {
  constructor({ directory, resolveEntity, clock = () => new Date().toISOString() }) {
    check(typeof directory === 'string' && directory.length > 0, 'COMPONENT_DIRECTORY_REQUIRED');
    this.directory = path.resolve(directory); this.clock = clock; this.resolveEntity = resolveEntity; this.connections = new Map();
    assertSeparateDataDirectory(root, this.directory); noAliases(this.directory);
    this.registryFile = path.join(this.directory, 'agents.json');
  }
  initialize() {
    assertSeparateDataDirectory(root, this.directory);
    for (const dir of ['', 'agents', 'persons']) privateDirectory(path.join(this.directory, dir));
    withFileLock(path.join(this.directory, '.component.lock'), () => {
      if (!fs.existsSync(this.registryFile)) write(this.registryFile, { schemaVersion: 1, agents: [] });
      this.registry();
    });
    return this;
  }
  registry() {
    const value = read(this.registryFile);
    check(value?.schemaVersion === 1 && Array.isArray(value.agents), 'INVALID_COMPONENT_REGISTRY');
    const seen = new Set();
    for (const row of value.agents) {
      const id = `agent-${digest(binding(row.binding)).slice(0, 32)}`;
      check(row.agentId === id && !seen.has(id) && identifier(row.entityRef) && ['preparing', 'initialized'].includes(row.status), 'INVALID_COMPONENT_REGISTRY');
      check(typeof row.externalEntity === 'boolean' && typeof row.displayName === 'string' &&
        row.personRef === (row.externalEntity ? `external:${row.entityRef}` : `persons/${id}/entity.json`), 'INVALID_COMPONENT_REGISTRY');
      seen.add(id);
    }
    return value;
  }
  lookupAgent(identity) {
    const key = binding(identity), id = `agent-${digest(key).slice(0, 32)}`;
    if (!fs.existsSync(this.registryFile)) { noAliases(this.registryFile); return null; }
    return clone(this.registry().agents.find(row => row.agentId === id) ?? null);
  }
  connectAgent(identity, { runTask, config = {}, schedule = {}, selfProfile = {} } = {}) {
    const key = binding(identity);
    check(Object.keys(identity).every(k => ['hostId', 'profileId', 'displayName', 'existingEntityRef'].includes(k)), 'UNKNOWN_AGENT_REGISTRATION_FIELD');
    check(identity.existingEntityRef === undefined || identifier(identity.existingEntityRef), 'INVALID_EXISTING_ENTITY_REF');
    check(identity.displayName === undefined || typeof identity.displayName === 'string' && identity.displayName.length <= 160 && !/[\u0000-\u001f]/.test(identity.displayName), 'INVALID_DISPLAY_NAME');
    check(runTask === undefined || typeof runTask === 'function', 'INVALID_TASK_RUNNER');
    this.initialize();
    let result;
    withFileLock(path.join(this.directory, '.component.lock'), () => {
      const registry = this.registry(), id = `agent-${digest(key).slice(0, 32)}`;
      let row = registry.agents.find(v => v.agentId === id);
      if (row) check(identity.existingEntityRef === undefined || row.entityRef === identity.existingEntityRef, 'EXISTING_ENTITY_BINDING_CHANGED');
      else {
        const externalEntity = identity.existingEntityRef !== undefined, entityRef = identity.existingEntityRef ?? id;
        check(!registry.agents.some(v => v.entityRef === entityRef), 'ENTITY_ALREADY_BOUND');
        row = { agentId: id, binding: key, entityRef, externalEntity, displayName: identity.displayName ?? '',
          personRef: externalEntity ? `external:${entityRef}` : `persons/${id}/entity.json`, status: 'preparing' };
        registry.agents.push(row); write(this.registryFile, registry);
      }
      if (row.externalEntity) {
        check(typeof this.resolveEntity === 'function', 'EXISTING_ENTITY_RESOLVER_REQUIRED');
        const entity = this.resolveEntity(row.entityRef);
        check(entity && typeof entity.then !== 'function' && entity.entityId === row.entityRef && entity.kind === 'agent', 'EXISTING_ENTITY_NOT_VERIFIED');
      } else {
        const personDirectory = privateDirectory(path.join(this.directory, 'persons', id));
        ensure(path.join(personDirectory, 'entity.json'), { schemaVersion: 1, entityId: row.entityRef, kind: 'agent', displayName: row.displayName });
      }
      const directory = privateDirectory(path.join(this.directory, 'agents', id));
      for (const name of ['profiles', 'memory', 'self', 'maintenance']) privateDirectory(path.join(directory, name));
      // Runtime code writes these files too; refuse aliases before invoking it.
      for (const name of ['soul', 'user', 'memory', 'mind']) ordinaryFile(path.join(directory, 'profiles', `${name}.md`));
      for (const name of ['memory-state.json', 'pending.md', 'progress.json']) ordinaryFile(path.join(directory, 'memory', name));
      ordinaryFile(path.join(directory, 'maintenance', 'scheduler-state.json'));
      const host = runTask ? createMemoryHost({ directory, runTask }) : {};
      const memory = { extractionRoles: ['user', 'assistant'], ...config.memory, selfEntityRef: row.entityRef };
      check(config.memory?.selfEntityRef === undefined || config.memory.selfEntityRef === row.entityRef, 'SELF_OWNER_HOST_ASSIGNED');
      const runtime = new MemoryRuntime({ directory, scope: id, host, config: { ...config, memory }, clock: this.clock }).initialize();
      ensure(path.join(directory, 'self', 'identity.json'), { schemaVersion: 1, agentId: id, entityRef: row.entityRef, personRef: row.personRef });
      const synthesize = runTask ? async input => {
        const { signal, ...data } = input;
        const profile = runtime.context().profile;
        const response = await runTask({ task: 'self_profile', instructions: { SOUL: profile.SOUL, MIND: profile.MIND, task: preset },
          background: { USER: profile.USER, MEMORY: profile.MEMORY }, data }, { signal });
        return response;
      } : undefined;
      check(Object.keys(selfProfile).every(k => ['timeoutMs', 'maxMemories', 'maxEvents', 'maxChars', 'maxHistory'].includes(k)), 'UNKNOWN_SELF_PROFILE_POLICY');
      const profile = new SelfProfileEngine(runtime.memoryStore, { ...selfProfile, entityRef: row.entityRef,
        directory: path.join(directory, 'self'), synthesize }).initialize();
      rebuildSelfMemory(runtime.memoryStore, path.join(directory, 'self'), row.entityRef);
      const store = new FileScheduleStore(path.join(directory, 'maintenance'));
      if (!fs.existsSync(store.filename())) store.initialize(); else store.load();
      const scheduler = new MemoryScheduler(store, runtime, schedule);
      row.status = 'initialized'; write(this.registryFile, registry);
      result = new AgentMemoryConnection(row, runtime, profile, scheduler, this.clock, Boolean(runTask));
    });
    this.connections.set(result.agentId, result); return result;
  }
  async runDue(at = this.clock()) {
    const results = [];
    for (const [agentId, connection] of this.connections) {
      try { results.push({ agentId, result: await connection.runDue(at) }); }
      catch { results.push({ agentId, result: { status: 'failed', reason: 'agent_maintenance_failed' } }); }
    }
    return { at, results };
  }
}

class AgentMemoryConnection {
  constructor(row, runtime, profile, scheduler, clock, configured) {
    Object.assign(this, { agentId: row.agentId, entityRef: row.entityRef, personRef: row.personRef,
      runtime, profile, scheduler, clock, configured });
  }
  status() {
    const log = this.runtime.memoryStore.load().selfProfile;
    const job = log.job, current = this.profile.view();
    return { agentId: this.agentId, storage: 'initialized', taskRunner: this.configured ? 'configured' : 'unconfigured',
      selfMemoryRecords: this.selfMemory().totalRecords,
      selfProfile: current.status, profileVersion: current.version, pendingProfileWork: current.pending,
      profileViewConflict: !this.profile.editable(), monthlyReview: log.monthly ?? null, profileJob: job ? { id: job.id, status: job.status } : null,
      requestLoading: 'host_verification_required' };
  }
  reconcileSelfProfile(result, at = this.clock()) { return this.profile.reconcile(result, at); }
  recordEvent(event) {
    const prior = this.runtime.memoryStore.load().events.find(e => e.id === event.id);
    if (event.role === 'assistant') {
      check(event.speakerRef === undefined || event.speakerRef === this.entityRef, 'FOREIGN_SELF_SPEAKER');
      // Do not silently assign an author to a legacy event on delivery retry.
      if (!prior || prior.speakerRef !== undefined) event = { ...event, speakerRef: this.entityRef };
    }
    return this.runtime.recordEvent(event);
  }
  recordOwnEvent(input) {
    check(input && Object.keys(input).every(k => ['id', 'sessionId', 'at', 'text', 'kind', 'reference'].includes(k)), 'UNKNOWN_OWN_SOURCE_FIELD');
    const { id, sessionId, at, text, kind, reference } = input;
    check(['diary', 'activity'].includes(kind), 'INVALID_OWN_SOURCE_KIND');
    return this.recordEvent({ id, sessionId, at, text, role: 'assistant', origin: { kind, reference } });
  }
  selfMemory(limit = 12) { return selfMemoryView(this.runtime.memoryStore.load(), this.entityRef, limit); }
  rebuildSelfMemory() { return rebuildSelfMemory(this.runtime.memoryStore, path.join(this.runtime.directory, 'self'), this.entityRef); }
  revokeSource(id, at = this.clock()) {
    const result = this.runtime.revokeSource(id, at); this.rebuildSelfMemory(); this.profile.rebuildView(); return result;
  }
  context(query = '', options = {}) {
    for (let i = 0; i < 3; i++) {
      const data = this.runtime.context(query, options), profile = this.profile.view();
      const selfMemory = this.selfMemory();
      if (data.memoryRevision === profile.sourceRevision && profile.sourceRevision === selfMemory.sourceRevision)
        return { ...data, entityRef: this.entityRef, selfProfile: profile, selfMemory };
    }
    throw new Error('MEMORY_CHANGED');
  }
  requestParts(query = '', options = {}) {
    for (let i = 0; i < 3; i++) {
      const parts = this.runtime.requestParts(query, options), state = this.runtime.memoryStore.load();
      if (parts.memoryData.revision !== state.revision) continue;
      const profile = this.profile.view(state), selfMemory = selfMemoryView(state, this.entityRef, 12);
      const recentMoments = state.memories.filter(m => m.active && m.category === 'experience' &&
        m.sourceRefs.every(ref => state.events.some(e => e.active && e.id === ref))).slice(-6).reverse()
        .map(m => ({ id: m.id, at: m.createdAt, preview: m.text.slice(0, 160) }));
      return { ...parts, memoryData: { ...parts.memoryData, entityRef: this.entityRef, selfProfile: profile, selfMemory, recentMoments } };
    }
    throw new Error('MEMORY_CHANGED');
  }
  async maintain(at = this.clock()) {
    const memory = await this.runtime.maintain(at);
    const selfProfile = await this.profile.run(at);
    this.rebuildSelfMemory();
    return { ...memory, selfProfile };
  }
  async runDue(at = this.clock()) {
    const memory = await this.scheduler.runDue(at);
    const selfProfile = memory.results.some(r => ['busy', 'timed_out'].includes(r.status)) ?
      { status: 'busy', reason: 'upstream_in_progress' } : await this.profile.run(at);
    this.rebuildSelfMemory();
    return { ...memory, selfProfile };
  }
}
