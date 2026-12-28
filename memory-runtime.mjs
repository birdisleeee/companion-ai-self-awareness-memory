import fs from 'node:fs';
import path from 'node:path';
import { fileURLToPath } from 'node:url';
import { FileMemoryStore, check, identifier } from './engine/memory-store.mjs';
import { MemoryPipeline } from './engine/memory-pipeline.mjs';
import { IntegrationEngine } from './engine/integration-engine.mjs';
import { assertSeparateDataDirectory } from './engine/runtime-directory.mjs';
export { MemoryScheduler, FileScheduleStore } from './engine/scheduler.mjs';
export { createMemoryHost } from './engine/memory-host.mjs';

const packageDirectory = path.dirname(fileURLToPath(import.meta.url));
export const DEFAULT_MEMORY_CONFIG = JSON.parse(fs.readFileSync(path.join(packageDirectory, 'config/default.json'), 'utf8'));
const profiles = ['soul', 'user', 'memory', 'mind'];
const clone = value => structuredClone(value);

/** Memory-only entrypoint. No reflection state, wake loop or message transport. */
export class MemoryRuntime {
  constructor({ directory, scope = 'companion', host = {}, config = {}, clock = () => new Date().toISOString() }) {
    check(typeof directory === 'string' && directory.length > 0 && identifier(scope), 'INVALID_RUNTIME_CONFIGURATION');
    check(Object.keys(config).every(key => ['memory', 'integration', 'context', 'modules'].includes(key)), 'UNKNOWN_CORE_CONFIGURATION');
    check(Object.keys(config.modules ?? {}).every(key => key === 'calendar'), 'UNKNOWN_CORE_MODULE');
    this.directory = path.resolve(directory); this.scope = scope; this.host = host; this.clock = clock;
    assertSeparateDataDirectory(packageDirectory, this.directory);
    this.config = Object.fromEntries(['memory', 'integration', 'context', 'modules'].map(key => [key, { ...DEFAULT_MEMORY_CONFIG[key], ...config[key] }]));
    check(typeof this.config.modules.calendar === 'boolean', 'INVALID_CORE_MODULE');
    check(Number.isSafeInteger(this.config.context.maxRelatedMemories) && this.config.context.maxRelatedMemories >= 0 && this.config.context.maxRelatedMemories <= 100, 'INVALID_CONTEXT_LIMIT');
    this.memoryStore = new FileMemoryStore(path.join(this.directory, 'memory'), { scope });
    this.pipeline = new MemoryPipeline(this.memoryStore, host, { ...this.config.memory, scope, scheduleEnabled: this.config.modules.calendar });
    this.integration = new IntegrationEngine(this.memoryStore, this.pipeline, host, this.config.integration);
  }
  initialize() {
    assertSeparateDataDirectory(packageDirectory, this.directory);
    fs.mkdirSync(this.directory, { recursive: true, mode: 0o700 });
    for (const relative of ['', 'profiles', 'memory']) {
      const target = path.join(this.directory, relative);
      fs.mkdirSync(target, { recursive: true, mode: 0o700 });
      check(!fs.lstatSync(target).isSymbolicLink(), 'SYMLINK_STORE_FORBIDDEN');
    }
    for (const name of profiles) {
      const destination = path.join(this.directory, 'profiles', `${name}.md`);
      if (!fs.existsSync(destination)) fs.copyFileSync(path.join(packageDirectory, 'templates', `${name}.md`), destination, fs.constants.COPYFILE_EXCL);
      check(fs.lstatSync(destination).isFile() && !fs.lstatSync(destination).isSymbolicLink(), 'SYMLINK_PROFILE_FORBIDDEN');
      fs.chmodSync(destination, 0o600);
    }
    this.memoryStore.initialize(); this.integration.initialize(); return this;
  }
  recordEvent(event) { return this.pipeline.recordEvent({ ...event, scope: event.scope ?? this.scope }); }
  extractOnce(at = this.clock(), options = {}) {
    return typeof this.host.extract === 'function' ? this.pipeline.extractOnce(at, options) : Promise.resolve({ status: 'unconfigured', reason: 'extract_callback_required' });
  }
  archiveOnce(at = this.clock(), options = {}) {
    return typeof this.host.archive === 'function' ? this.pipeline.archiveOnce(at, options) : Promise.resolve({ status: 'unconfigured', reason: 'archive_callback_required' });
  }
  integrateOnce(at = this.clock(), options = {}) { return this.integration.run(at, options); }
  revokeSource(id, at = this.clock()) { return this.pipeline.revokeSource(id, at); }
  readSource(id) {
    const event = this.memoryStore.load().events.find(item => item.id === id && item.active);
    check(event, 'SOURCE_NOT_ACTIVE'); return clone(event);
  }
  async maintain(at = this.clock(), options = {}) {
    const extraction = await this.extractOnce(at, options);
    const archive = await this.archiveOnce(at, options);
    const integration = await this.integrateOnce(at, options);
    return { extraction, archive, integration };
  }
  context(query = '', { limit = 8, semantic } = {}) {
    check(typeof query === 'string' && Number.isInteger(limit) && limit > 0 && limit <= 100, 'INVALID_QUERY');
    for (let attempt = 0; attempt < 3; attempt++) {
      const state = this.memoryStore.load();
      const hits = query.trim() ? this.pipeline.retrieve(query, { limit, semantic }) : [];
      const ids = new Set(hits.map(item => item.id));
      const links = this.integration.links(state).filter(item => ids.has(item.fromId) || ids.has(item.toId));
      // Carry a correction/update alongside a lexical hit on the older record.
      const related = new Set(links.flatMap(item => [item.fromId, item.toId]).filter(id => !ids.has(id)).slice(0, this.config.context.maxRelatedMemories));
      const memories = state.memories.filter(item => item.active && (ids.has(item.id) || related.has(item.id)));
      const selected = new Set(memories.map(item => item.id));
      const relations = links.filter(item => selected.has(item.fromId) && selected.has(item.toId));
      const refs = new Set([...memories.flatMap(item => item.sourceRefs), ...relations.flatMap(item => item.sourceRefs)]);
      const profile = Object.fromEntries(profiles.map(name => [name.toUpperCase(), fs.readFileSync(path.join(this.directory, 'profiles', `${name}.md`), 'utf8')]));
      if (this.memoryStore.load().revision !== state.revision) continue;
      return { scope: this.scope, memoryRevision: state.revision, profile, memories: clone(memories), relations,
        sources: clone(state.events.filter(item => item.active && refs.has(item.id))),
        recentEvents: clone(state.events.filter(item => item.active).slice(-12)),
        integrationCursor: state.integration?.cursor ?? 0 };
    }
    throw new Error('MEMORY_CHANGED');
  }
  requestParts(query = '', options = {}) {
    const view = this.context(query, options);
    return { instructions: { SOUL: view.profile.SOUL, MIND: view.profile.MIND },
      background: { USER: view.profile.USER, MEMORY: view.profile.MEMORY },
      memoryData: { scope: view.scope, revision: view.memoryRevision, memories: view.memories, relations: view.relations,
        sources: view.sources, recentEvents: view.recentEvents, integrationCursor: view.integrationCursor } };
  }
}
