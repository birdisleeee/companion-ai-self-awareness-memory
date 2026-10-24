import fs from 'node:fs';
import path from 'node:path';
import crypto from 'node:crypto';
import { fileURLToPath } from 'node:url';
import { FileMemoryStore, timestamp, check } from './engine/memory-store.mjs';
import { MemoryPipeline } from './engine/memory-pipeline.mjs';
import { FileProactiveStore, ProactiveEngine } from './engine/proactive-engine.mjs';
import { buildReflectionContext, validateReflectionSources } from './engine/context-builder.mjs';
import { FileInterestStore, InterestEngine, interestContext } from './engine/interest-engine.mjs';
import { FileMindStore, createState, addEvidence, invalidateEvidence, mindContext, reflectOnce } from './reference/mind-engine.mjs';

const packageDirectory = path.dirname(fileURLToPath(import.meta.url));
export const DEFAULT_CONFIG = JSON.parse(fs.readFileSync(path.join(packageDirectory, 'config/default.json'), 'utf8'));
const clone = value => structuredClone(value);
const evidenceId = (scope, kind, id) => `${kind}_${crypto.createHash('sha256').update(JSON.stringify([scope, id])).digest('hex')}`;
const excerpt = text => text.length <= 8000 ? text : `【原文节选；完整原文须回读】\n${text.slice(0, 7900)}`;
const profileNames = ['soul', 'user', 'memory', 'mind'];
const abortIf = signal => { if (signal?.aborted) throw new Error('OPERATION_ABORTED'); };

// Resolve the nearest existing ancestor before appending missing components.
// This catches aliases through directory symlinks and Windows junctions without
// creating a directory or reading any private file contents.
function physicalDirectory(directory) {
  let ancestor = path.resolve(directory);
  const missing = [];
  while (!fs.existsSync(ancestor)) {
    // A dangling link is not a safe nonexistent directory to create under.
    try { check(!fs.lstatSync(ancestor).isSymbolicLink(), 'INVALID_RUNTIME_DIRECTORY'); }
    catch (error) { if (error.code !== 'ENOENT' && error.code !== 'ENOTDIR') throw error; }
    const parent = path.dirname(ancestor);
    check(parent !== ancestor, 'INVALID_RUNTIME_DIRECTORY');
    missing.unshift(path.basename(ancestor)); ancestor = parent;
  }
  check(fs.statSync(ancestor).isDirectory(), 'INVALID_RUNTIME_DIRECTORY');
  return path.resolve(fs.realpathSync.native(ancestor), ...missing);
}
function comparableDirectory(directory) {
  const normalized = path.normalize(directory);
  if (process.platform !== 'win32') return normalized;
  // Extended-length and ordinary Windows paths identify the same location.
  return normalized.replace(/^\\\\\?\\UNC\\/i, '\\\\').replace(/^\\\\\?\\/, '').toLowerCase();
}
function assertSeparateDataDirectory(directory) {
  const data = comparableDirectory(physicalDirectory(directory));
  const source = comparableDirectory(physicalDirectory(packageDirectory));
  const contains = (parent, child) => parent === child || child.startsWith(parent.endsWith(path.sep) ? parent : parent + path.sep);
  check(!contains(source, data) && !contains(data, source), 'SOURCE_DATA_DIRECTORY_OVERLAP');
}

/** Embed in one existing Agent. Host callbacks supply cognition and delivery. */
export class CompanionRuntime {
  constructor({ directory, scope = 'companion', host = {}, config = {}, clock = () => new Date().toISOString() }) {
    check(typeof directory === 'string' && directory.length > 0, 'DIRECTORY_REQUIRED');
    this.directory = path.resolve(directory); this.scope = scope; this.host = host; this.clock = clock;
    assertSeparateDataDirectory(this.directory);
    this.config = { memory: { ...DEFAULT_CONFIG.memory, ...config.memory },
      mind: { ...DEFAULT_CONFIG.mind, ...config.mind },
      proactive: { ...DEFAULT_CONFIG.proactive, ...config.proactive,
        contactWindow: { ...DEFAULT_CONFIG.proactive.contactWindow, ...config.proactive?.contactWindow } },
      modules: { ...DEFAULT_CONFIG.modules, ...config.modules } };
    this.config.context = { ...DEFAULT_CONFIG.context, ...config.context };
    this.config.interests = { ...DEFAULT_CONFIG.interests, ...config.interests };
    check(typeof this.config.modules.interests === 'boolean', 'INVALID_MODULE_CONFIGURATION');
    check(this.config.modules.multiAgent === false, 'ONE_RUNTIME_PER_SCOPE_REQUIRED');
    this.memoryStore = new FileMemoryStore(path.join(this.directory, 'memory'), { scope });
    this.mindStore = new FileMindStore(path.join(this.directory, 'mind'));
    this.proactiveStore = new FileProactiveStore(path.join(this.directory, 'proactive'));
    this.interestStore = this.config.modules.interests ? new FileInterestStore(path.join(this.directory, 'interests'), { scope }) : null;
    // Every canonical commit made through this runtime shares a short process lock.
    // Async model/transport calls run outside it; optimistic revisions reject stale results.
    for (const store of [this.memoryStore, this.mindStore, this.proactiveStore]) {
      const commit = store.commit.bind(store);
      store.commit = (...args) => this._locked(() => commit(...args));
    }
    this.pipeline = new MemoryPipeline(this.memoryStore, host, { ...this.config.memory,
      scope, scheduleEnabled: this.config.modules.calendar });
  }
  _locked(action) {
    assertSeparateDataDirectory(this.directory);
    const lock = path.join(this.directory, '.runtime.lock');
    let fd;
    try { fd = fs.openSync(lock, 'wx', 0o600); }
    catch (error) { if (error.code === 'EEXIST') throw new Error('RUNTIME_BUSY'); throw error; }
    try { return action(); } finally { fs.closeSync(fd); fs.unlinkSync(lock); }
  }
  initialize() {
    // Repeat before the first write in case an ancestor changed after construction.
    assertSeparateDataDirectory(this.directory);
    fs.mkdirSync(this.directory, { recursive: true, mode: 0o700 });
    check(!fs.lstatSync(this.directory).isSymbolicLink(), 'SYMLINK_STORE_FORBIDDEN');
    for (const directory of ['profiles', 'memory', 'mind', 'proactive', ...(this.interestStore ? ['interests'] : [])]) {
      const target = path.join(this.directory, directory);
      fs.mkdirSync(target, { recursive: true, mode: 0o700 });
      check(!fs.lstatSync(target).isSymbolicLink(), 'SYMLINK_STORE_FORBIDDEN');
    }
    this._locked(() => {
      for (const name of profileNames) {
        const destination = path.join(this.directory, 'profiles', `${name}.md`);
        if (!fs.existsSync(destination)) fs.copyFileSync(path.join(packageDirectory, 'templates', `${name}.md`), destination, fs.constants.COPYFILE_EXCL);
        fs.chmodSync(destination, 0o600);
      }
      this.memoryStore.initialize();
      if (!fs.existsSync(path.join(this.mindStore.directory, 'state.json'))) this.mindStore.initialize(createState(this.clock()));
      if (!fs.existsSync(this.proactiveStore.filename())) this.proactiveStore.initialize();
      if (this.interestStore && !fs.existsSync(this.interestStore.filename())) this.interestStore.initialize(this.clock());
    });
    this._syncMind(); this._syncInterests(); return this;
  }
  recordEvent(input) {
    const result = this.pipeline.recordEvent({ ...input, scope: input.scope ?? this.scope });
    this._syncMind(); this._syncInterests(); return result;
  }
  async extractOnce(at = this.clock(), { signal } = {}) {
    abortIf(signal);
    if (typeof this.host.extract !== 'function') return { status: 'unconfigured', reason: 'extract_callback_required' };
    return this.pipeline.extractOnce(timestamp(at), { signal });
  }
  async archiveOnce(at = this.clock(), { signal } = {}) {
    abortIf(signal);
    if (typeof this.host.archive !== 'function') return { status: 'unconfigured', reason: 'archive_callback_required' };
    const result = await this.pipeline.archiveOnce(timestamp(at), { signal });
    this._syncMind(); this._syncInterests(); return result;
  }
  revokeSource(id, at = this.clock()) {
    const result = this.pipeline.revokeSource(id, timestamp(at));
    this._syncMind(); this._syncInterests(); return result;
  }
  _syncMind() {
    for (let attempt = 0; attempt < 4; attempt++) {
      const source = this.memoryStore.load();
      let next = this.mindStore.load(); const revision = next.revision, auditLength = next.audit.length;
      const deltas = source.deltas.filter(delta => delta.seq > (next.memoryDeltaCursor ?? 0));
      if (!deltas.length) return next;
      for (const delta of deltas) {
        const kind = delta.type === 'memory_added' ? 'memory' : 'event';
        const id = evidenceId(this.scope, kind, delta.id);
        if (['event_added', 'memory_added'].includes(delta.type)) {
          if (!next.evidence.some(item => item.id === id)) {
            next = addEvidence(next, { id, kind, text: excerpt(delta.text),
              sourceRefs: delta.sourceRefs.map(ref => evidenceId(this.scope, 'event', ref)) }, delta.at);
          }
        } else if (delta.type === 'source_revoked') {
          const eventId = evidenceId(this.scope, 'event', delta.id);
          if (next.evidence.some(item => item.id === eventId && item.active)) next = invalidateEvidence(next, eventId, delta.at);
        } else throw new Error('UNKNOWN_MEMORY_DELTA');
        next.memoryDeltaCursor = delta.seq;
      }
      // One canonical commit can fold several evidence revisions.
      next.revision = revision + 1;
      for (const row of next.audit.slice(auditLength)) row.revision = next.revision;
      try {
        return this._locked(() => {
          check(this.memoryStore.load().revision === source.revision, 'MEMORY_CHANGED');
          // Use the store's method directly to avoid taking .runtime.lock twice.
          return FileMindStore.prototype.commit.call(this.mindStore, revision, next);
        });
      } catch (error) {
        if (!['MEMORY_CHANGED', 'STORE_CONFLICT'].includes(error.message) || attempt === 3) throw error;
      }
    }
  }
  _snapshot(query = '', { limit = 8 } = {}) {
    this._syncMind(); this._syncInterests();
    return this._locked(() => {
      const memory = this.memoryStore.load(), state = this.mindStore.load();
      check((state.memoryDeltaCursor ?? 0) === memory.nextDeltaSeq - 1, 'MEMORY_CHANGED');
      const mind = mindContext(state);
      const interestState = this.interestStore ? this.interestStore.load() : null;
      if (interestState) check(interestState.evidenceRevision === state.evidenceRevision, 'INTEREST_EVIDENCE_CHANGED');
      const interests = interestState ? interestContext(interestState, this.config.interests) : null;
      const activeTopics = interests?.interests.filter(item => ['emerging', 'active'].includes(item.status)).map(item => item.topic) ?? [];
      const cue = [query, ...mind.focuses.map(item => item.text), ...mind.openQuestions.map(item => item.text), ...activeTopics].join(' ');
      const memories = cue.trim() ? this.pipeline.retrieve(cue, { limit }) : [];
      const profile = Object.fromEntries(profileNames.map(name => [name.toUpperCase(), fs.readFileSync(path.join(this.directory, 'profiles', `${name}.md`), 'utf8')]));
      const evidenceSources = state.evidence.filter(item => item.active).map(item => ({
        id: item.id, kind: item.kind, sourceRefs: item.sourceRefs,
        // Role/epistemic status are kept outside the draft and cannot be changed by reflection.
        ...this._sourceMetadata(item.id, memory)
      }));
      return { scope: this.scope, memoryRevision: memory.revision, profile, memories,
        recentEvents: memory.events.filter(item => item.active).slice(-12), mind, evidenceSources,
        interests, interestRevision: interests?.revision ?? null };
    });
  }
  _sourceMetadata(id, memory) {
    const event = memory.events.find(item => evidenceId(this.scope, 'event', item.id) === id);
    if (event) return { originalId: event.id, role: event.role, at: event.at, sessionId: event.sessionId };
    const saved = memory.memories.find(item => evidenceId(this.scope, 'memory', item.id) === id);
    return saved ? { originalId: saved.id, category: saved.category, epistemicStatus: saved.epistemicStatus, at: saved.createdAt } : {};
  }
  context(query = '', options = {}) { return this._snapshot(query, options); }
  _interestInput() {
    this._syncMind();
    return this._locked(() => {
      const memory = this.memoryStore.load(), state = this.mindStore.load();
      check((state.memoryDeltaCursor ?? 0) === memory.nextDeltaSeq - 1, 'MEMORY_CHANGED');
      const evidence = state.evidence.map(item => ({ ...item, scope: this.scope, ...this._sourceMetadata(item.id, memory) }));
      const topics = this.interestStore ? this.interestStore.load().interests.filter(item => ['emerging', 'active'].includes(item.status)).map(item => item.topic) : [];
      const cue = [...topics, ...mindContext(state).focuses.map(item => item.text)].join(' ');
      return { memoryRevision: memory.revision, context: { scope: this.scope,
        evidenceRevision: state.evidenceRevision, evidence, mind: mindContext(state),
        evidenceSources: evidence.map(({ text, ...metadata }) => metadata),
        recalledMemories: cue.trim() ? this.pipeline.retrieve(cue, { limit: 8 }) : [] } };
    });
  }
  _interestEngine(memoryRevision, signal) {
    const store = { scope: this.scope, load: () => this.interestStore.load(),
      commit: (expected, next) => this._locked(() => {
        // Source synchronization and failure receipts may still be persisted;
        // a cancelled generated draft may never become the current interest state.
        if (next.audit.at(-1)?.type === 'development_committed') abortIf(signal);
        check(this.memoryStore.load().revision === memoryRevision, 'MEMORY_CHANGED');
        return FileInterestStore.prototype.commit.call(this.interestStore, expected, next);
      }) };
    return new InterestEngine(store, { developInterests: this.host.developInterests },
      { ...this.config.interests, enabled: true });
  }
  _syncInterests() {
    if (!this.interestStore) return null;
    const input = this._interestInput();
    return this._interestEngine(input.memoryRevision).syncEvidence(input.context, this.clock());
  }
  recordDiscovery(input, at = this.clock()) {
    check(this.interestStore, 'INTEREST_DISABLED');
    const snapshot = this._interestInput();
    return this._interestEngine(snapshot.memoryRevision).recordDiscovery({ ...input, scope: input.scope ?? this.scope }, snapshot.context, timestamp(at));
  }
  recordActivity(input, at = this.clock()) {
    check(this.interestStore, 'INTEREST_DISABLED');
    const snapshot = this._interestInput();
    return this._interestEngine(snapshot.memoryRevision).recordActivity({ ...input, scope: input.scope ?? this.scope }, snapshot.context, timestamp(at));
  }
  async developInterests(at, { signal } = {}) {
    abortIf(signal);
    if (!this.interestStore) return { committed: false, reason: 'disabled' };
    const input = this._interestInput(), clock = this._clock(at);
    try { return await this._interestEngine(input.memoryRevision, signal).develop(input.context, clock, { signal }); }
    finally { this._syncInterests(); }
  }
  _interestPrompt(view, allowedIds) {
    if (!view) return null;
    const allowed = new Set(allowedIds), result = clone(view);
    result.interests = result.interests.filter(item => item.sourceRefs.every(id => allowed.has(id)));
    let remaining = this.config.context.maxInterestRecordChars;
    check(Number.isSafeInteger(remaining) && remaining > 0, 'INVALID_CONTEXT_BUDGET');
    for (const key of ['discoveries', 'activities']) {
      const selected = [];
      for (const item of [...result[key]].reverse()) {
        const size = JSON.stringify(item).length;
        if (selected.length < 8 && size <= remaining && item.sourceRefs.every(id => allowed.has(id))) {
          selected.unshift(item); remaining -= size;
        }
      }
      result[key] = selected;
    }
    result.summary = result.interests.filter(item => ['emerging', 'active'].includes(item.status)).map(item => item.topic).join('\n');
    return result;
  }
  async reflect(at, { signal } = {}) {
    abortIf(signal);
    const clock = this._clock(at);
    let development;
    if (this.interestStore) {
      try { development = await this.developInterests(clock, { signal }); }
      catch (error) { development = { committed: false, reason: /^[A-Z0-9_]+$/.test(error.message) ? error.message : 'DEVELOPMENT_FAILED' }; }
    }
    abortIf(signal);
    if (typeof this.host.reflect !== 'function') return { committed: false, reason: 'reflect_callback_required', ...(development && { interestDevelopment: development }) };
    const snapshot = this._snapshot();
    const guarded = {
      load: () => this.mindStore.load(),
      commit: (expected, next) => this._locked(() => {
        abortIf(signal);
        check(this.memoryStore.load().revision === snapshot.memoryRevision, 'MEMORY_CHANGED');
        if (this.interestStore) check(this.interestStore.load().revision === snapshot.interestRevision, 'INTEREST_CHANGED');
        return FileMindStore.prototype.commit.call(this.mindStore, expected, next);
      })
    };
    try {
      const result = await reflectOnce(guarded, async (context, reflectionSignal) => {
        const requiredSourceRefs = snapshot.interests?.interests.filter(item => ['emerging', 'active'].includes(item.status)).flatMap(item => item.sourceRefs) ?? [];
        const bounded = buildReflectionContext({ ...context, scope: this.scope,
          profile: snapshot.profile, retrievedMemories: snapshot.memories,
          evidenceSources: snapshot.evidenceSources }, { ...this.config.context, requiredSourceRefs });
        if (snapshot.interests) bounded.context.interestDevelopment = this._interestPrompt(snapshot.interests, bounded.allowedSourceIds);
        const draft = await this.host.reflect(bounded.context, reflectionSignal);
        validateReflectionSources(draft, bounded.allowedSourceIds);
        return draft;
      }, clock, this.config.mind, { signal });
      return development ? { ...result, interestDevelopment: development } : result;
    } finally { this._syncMind(); this._syncInterests(); }
  }
  _clock(at) {
    if (typeof at === 'function') return () => timestamp(at());
    if (at === undefined) return () => timestamp(this.clock());
    const start = Date.parse(timestamp(at)), monotonic = performance.now();
    return () => new Date(start + performance.now() - monotonic).toISOString();
  }
  _proactiveContext() {
    const snapshot = this._snapshot();
    const lastUser = this.memoryStore.load().events.filter(item => item.active && item.role === 'user')
      .sort((a, b) => Date.parse(a.at) - Date.parse(b.at)).at(-1);
    // MIND selects the subject; the host still decides whether it warrants contact.
    const reasons = [...snapshot.mind.focuses, ...snapshot.mind.openQuestions].map(item => ({
      id: `mind:${item.id}:${crypto.createHash('sha256').update(JSON.stringify([item.text, item.sourceRefs])).digest('hex').slice(0, 16)}`,
      text: item.text, sourceRefs: item.sourceRefs, meaningful: true
    }));
    return { ...this.host.target, scopeId: this.scope, userLastActivityAt: lastUser?.at,
      reasons, mind: { ...snapshot.mind, interestDevelopment: snapshot.interests ? this._interestPrompt(snapshot.interests, snapshot.evidenceSources.map(item => item.id)) : null },
      memories: snapshot.memories, memoryRevision: snapshot.memoryRevision, interestRevision: snapshot.interestRevision };
  }
  _validDelivery(input) {
    if (!this.host.target || this.host.target.scopeId !== this.scope) return false;
    const current = this._proactiveContext();
    if (input.target && ['scopeId', 'channel', 'recipientId'].some(key => input.target[key] !== this.host.target[key])) return false;
    const reason = current.reasons.find(item => item.id === input.reasonId);
    return Boolean(reason && (!input.sourceRefs || JSON.stringify(reason.sourceRefs) === JSON.stringify(input.sourceRefs)));
  }
  async proactiveTick(at, { signal } = {}) {
    abortIf(signal);
    const context = this._proactiveContext();
    const valid = input => !signal?.aborted && this.memoryStore.load().revision === context.memoryRevision &&
      (!this.interestStore || this.interestStore.load().revision === context.interestRevision) && this._validDelivery(input);
    // Each invocation captures its own revision. A new user message or a memory
    // change during composition cancels the ready delivery, even if its topic survives.
    const engine = new ProactiveEngine(this.proactiveStore, {
      target: this.host.target, compose: this.host.compose, lookupDelivery: this.host.lookupDelivery,
      validateSources: valid,
      deliver: typeof this.host.deliver === 'function' ? (input, signal) => {
        // A transport with its own async queue must repeat this validation at enqueue.
        if (!valid(input)) return { status: 'rejected_before_send',
          idempotencyKey: input.idempotencyKey, reason: 'context_changed' };
        return this.host.deliver(input, signal);
      } : undefined
    }, this.config.proactive);
    return engine.tick(context, this._clock(at), { signal });
  }
  /** Exactly one finite scheduler pass; the existing Agent owns its schedule. */
  async tick(at, { signal } = {}) {
    abortIf(signal);
    const clock = this._clock(at), result = {};
    for (const [key, operation] of [
      ['extraction', () => this.extractOnce(clock(), { signal })], ['archive', () => this.archiveOnce(clock(), { signal })],
      ['reflection', () => this.reflect(clock, { signal })], ['proactive', () => this.proactiveTick(clock, { signal })]
    ]) {
      try { result[key] = await operation(); }
      catch (error) { result[key] = { status: 'failed', code: /^[A-Z][A-Z0-9_]{0,80}$/.test(error.message) ? error.message : 'HOST_CALLBACK_FAILED' }; }
    }
    return result;
  }
}
