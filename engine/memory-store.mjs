import fs from 'node:fs';
import path from 'node:path';
import crypto from 'node:crypto';

export const MEMORY_CATEGORIES = Object.freeze([
  'experience', 'profile', 'commitment', 'lesson', 'knowledge', 'reflection', 'schedule'
]);
export const digest = value => crypto.createHash('sha256').update(JSON.stringify(value)).digest('hex');
export function check(condition, code) { if (!condition) throw new Error(code); }
export function timestamp(value) {
  check(typeof value === 'string' && Number.isFinite(Date.parse(value)), 'INVALID_TIME');
  return new Date(value).toISOString();
}
export function identifier(value) {
  return typeof value === 'string' && /^[a-zA-Z0-9][a-zA-Z0-9_.:-]{0,159}$/.test(value);
}
export function createMemoryState(scope = 'companion') {
  check(identifier(scope), 'INVALID_SCOPE');
  return { schemaVersion: 1, revision: 0, scope, nextSeq: 1, nextDeltaSeq: 1,
    events: [], candidates: [], memories: [], provenance: [], deltas: [], audit: [],
    extraction: { cursor: 0, batches: [] }, archive: { cursor: 0, batches: [] },
    integration: { cursor: 0, batches: [], links: [] } };
}
function validateState(state, scope) {
  check(state?.schemaVersion === 1 && state.scope === scope &&
    Number.isSafeInteger(state.revision) && state.revision >= 0, 'INVALID_MEMORY_STATE');
  for (const name of ['events', 'candidates', 'memories', 'provenance', 'deltas', 'audit']) {
    check(Array.isArray(state[name]), 'INVALID_MEMORY_STATE');
  }
  check(state.extraction && state.archive && Array.isArray(state.extraction.batches) &&
    Array.isArray(state.archive.batches), 'INVALID_MEMORY_STATE');
}
function atomicWrite(file, content, mode = 0o600) {
  const temp = `${file}.${process.pid}.${crypto.randomUUID()}.tmp`;
  let fd;
  try {
    fd = fs.openSync(temp, 'wx', mode);
    fs.writeFileSync(fd, content, 'utf8'); fs.fsyncSync(fd); fs.closeSync(fd); fd = undefined;
    fs.renameSync(temp, file);
    // Directory fsync is supported on Unix. Windows may reject opening a directory.
    try { const dir = fs.openSync(path.dirname(file), 'r'); try { fs.fsyncSync(dir); } finally { fs.closeSync(dir); } } catch {}
  } finally {
    if (fd !== undefined) fs.closeSync(fd);
    if (fs.existsSync(temp)) fs.unlinkSync(temp);
  }
}
function escaped(value) { return String(value).replaceAll('\r', '').replaceAll('\n', '\n> '); }

/** One canonical JSON transaction; Markdown files are rebuildable views, not separate stores. */
export class FileMemoryStore {
  constructor(directory, { scope = 'companion' } = {}) {
    check(identifier(scope), 'INVALID_SCOPE');
    this.directory = path.resolve(directory); this.scope = scope;
    this.file = path.join(this.directory, 'memory-state.json');
    this.lock = path.join(this.directory, '.memory-write.lock');
  }
  _withLock(action) {
    let fd;
    try { fd = fs.openSync(this.lock, 'wx', 0o600); }
    catch (error) {
      if (error.code !== 'EEXIST') throw error;
      // A crashed writer leaves its PID. Never steal a lock from a live process.
      let owner;
      try { owner = JSON.parse(fs.readFileSync(this.lock, 'utf8')); } catch { throw new Error('STORE_LOCKED'); }
      check(Number.isSafeInteger(owner.pid) && owner.pid > 0, 'STORE_LOCKED');
      try { process.kill(owner.pid, 0); throw new Error('STORE_LOCKED'); }
      catch (probe) { if (probe.code !== 'ESRCH') throw new Error('STORE_LOCKED'); }
      // Claim stale-lock recovery separately so two recovering writers cannot remove each other's lock.
      const recovery = `${this.lock}.recovery`;
      let recoveryFd;
      try { recoveryFd = fs.openSync(recovery, 'wx', 0o600); }
      catch { throw new Error('STORE_LOCKED'); }
      try {
        const current = JSON.parse(fs.readFileSync(this.lock, 'utf8'));
        check(current.token === owner.token, 'STORE_LOCKED');
        fs.unlinkSync(this.lock);
        fd = fs.openSync(this.lock, 'wx', 0o600);
      } finally { fs.closeSync(recoveryFd); fs.unlinkSync(recovery); }
    }
    try {
      fs.writeFileSync(fd, JSON.stringify({ pid: process.pid, token: crypto.randomUUID() }));
      fs.fsyncSync(fd); return action();
    } finally { fs.closeSync(fd); fs.unlinkSync(this.lock); }
  }
  initialize() {
    fs.mkdirSync(this.directory, { recursive: true, mode: 0o700 });
    check(!fs.lstatSync(this.directory).isSymbolicLink(), 'SYMLINK_STORE_FORBIDDEN');
    fs.chmodSync(this.directory, 0o700);
    this._withLock(() => {
      if (!fs.existsSync(this.file)) atomicWrite(this.file, `${JSON.stringify(createMemoryState(this.scope), null, 2)}\n`);
      validateState(JSON.parse(fs.readFileSync(this.file, 'utf8')), this.scope);
      fs.chmodSync(this.file, 0o600);
    });
    this.rebuildProjections(); return this.load();
  }
  load() {
    const state = JSON.parse(fs.readFileSync(this.file, 'utf8'));
    validateState(state, this.scope); return state;
  }
  commit(expectedRevision, next) {
    const result = this._withLock(() => {
      const current = this.load();
      check(current.revision === expectedRevision, 'REVISION_CONFLICT');
      validateState(next, this.scope);
      check(next.revision === expectedRevision, 'INVALID_REVISION');
      const committed = structuredClone(next); committed.revision++;
      atomicWrite(this.file, `${JSON.stringify(committed, null, 2)}\n`); return committed;
    });
    // Failure here cannot undo the canonical commit. load()/initialize() can repair projections.
    try { this.rebuildProjections(); } catch { /* recoverable derived-view failure */ }
    return result;
  }
  rebuildProjections() {
    // Hold the canonical write lock so an older projection cannot overwrite a newer revision.
    return this._withLock(() => {
      const state = this.load(), header = `<!-- canonical revision: ${state.revision}; generated view -->\n`;
      const archiveDir = path.join(this.directory, 'archive');
      fs.mkdirSync(archiveDir, { recursive: true, mode: 0o700 });
      // Existing symlinks/junctions must not redirect private projections to an
      // unrelated directory. Check before writing any derived view.
      check(!fs.lstatSync(this.directory).isSymbolicLink() && !fs.lstatSync(archiveDir).isSymbolicLink(), 'SYMLINK_STORE_FORBIDDEN');
      const relative = path.relative(fs.realpathSync(this.directory), fs.realpathSync(archiveDir));
      check(relative.length > 0 && relative !== '..' && !relative.startsWith(`..${path.sep}`) && !path.isAbsolute(relative), 'PROJECTION_PATH_OUTSIDE_STORE');
      const row = c => `### ${c.id}\n\n- 状态：${c.status}\n- 分类：${c.category}\n- 来源：${c.sourceRefs.join(', ')}\n- 认识性质：${c.epistemicStatus}\n\n> ${escaped(c.text)}\n`;
      atomicWrite(path.join(this.directory, 'pending.md'), `${header}# 记忆暂存区\n\n## 待整理\n\n${state.candidates.filter(c => ['staged', 'pending'].includes(c.status)).map(row).join('\n')}\n## 已处理\n\n${state.candidates.filter(c => !['staged', 'pending'].includes(c.status)).map(row).join('\n')}`);
      atomicWrite(path.join(this.directory, 'progress.json'), `${JSON.stringify({ revision: state.revision,
        extraction: state.extraction, archive: state.archive }, null, 2)}\n`);
      for (const category of MEMORY_CATEGORIES) {
        atomicWrite(path.join(archiveDir, `${category}.md`), `${header}# ${category}\n\n${state.memories.filter(m => m.category === category).map(row).join('\n')}`);
      }
      return { revision: state.revision };
    });
  }
}
