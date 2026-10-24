import test from 'node:test';
import assert from 'node:assert/strict';
import fs from 'node:fs';
import os from 'node:os';
import path from 'node:path';
import { FileMemoryStore } from './memory-store.mjs';
import { MemoryPipeline, tokenize } from './memory-pipeline.mjs';

const AT = '2026-01-01T00:00:00.000Z';
const later = seconds => new Date(Date.parse(AT) + seconds * 1000).toISOString();
function fixture(t, host = {}, policy = {}) {
  const directory = fs.mkdtempSync(path.join(os.tmpdir(), 'memory-mechanism-test-'));
  t.after(() => fs.rmSync(directory, { recursive: true, force: true }));
  const store = new FileMemoryStore(directory, { scope: 'synthetic' }); store.initialize();
  const pipeline = new MemoryPipeline(store, host, { retryAfterMs: 10, ...policy });
  const event = (id, role = 'user', sessionId = 'synthetic-session', text = `synthetic text ${id}`) =>
    pipeline.recordEvent({ id, role, sessionId, text, at: AT, scope: 'synthetic' });
  return { store, pipeline, event, directory };
}
const candidate = event => ({ category: 'experience', text: `Remember ${event.text}`,
  sourceRefs: [event.id], epistemicStatus: 'reported' });

test('a separate personal-reading archive is outside core categories while learning uses ordinary knowledge', async t => {
  let proposedCategory = 'reading';
  const f = fixture(t, { extract: async input => input.events.map(event => ({ ...candidate(event), category: proposedCategory })) });
  f.event('learning-source', 'user', 'learning-session', 'Synthetic: a useful idea from a source document.');
  assert.equal(fs.existsSync(path.join(f.directory, 'archive', 'reading.md')), false);
  const rejected = await f.pipeline.extractOnce(AT);
  assert.equal(rejected.status, 'failed'); assert.equal(rejected.error, 'INVALID_CATEGORY');
  assert.equal(f.store.load().extraction.cursor, 0); assert.equal(f.store.load().candidates.length, 0);
  proposedCategory = 'knowledge';
  const accepted = await f.pipeline.extractOnce(later(1));
  assert.equal(accepted.status, 'complete'); assert.equal(f.store.load().candidates[0].category, 'knowledge');
});
function memory(input, overrides = {}) {
  return { id: 'synthetic-memory', category: 'experience', text: 'A synthetic shared experience.',
    sourceRefs: input.events.map(e => e.id), epistemicStatus: 'reported',
    candidateIds: input.candidates.map(c => c.id), ...overrides };
}

test('fixed extraction batch pages every user event exactly once; assistants never reach extractor', async t => {
  const calls = [];
  const f = fixture(t, { extract: async input => { calls.push(input); return input.events.map(candidate); } }, { batchSize: 3, pageSize: 2 });
  f.event('u1'); f.event('a1', 'assistant'); f.event('u2'); f.event('u3');
  const first = await f.pipeline.extractOnce(AT);
  assert.equal(first.status, 'ready');
  assert.equal(f.store.load().extraction.cursor, 0);
  assert.deepEqual(f.store.load().candidates.map(c => c.status), ['staged', 'staged']);
  f.event('u4'); // A fresh event must wait for the next fixed batch.
  const second = await f.pipeline.extractOnce(later(1));
  assert.equal(second.status, 'complete'); assert.equal(first.batchId, second.batchId);
  assert.deepEqual(calls.map(c => c.events.map(e => e.id)), [['u1', 'u2'], ['u3']]);
  assert(calls.every(c => c.events.every(e => e.role === 'user')));
  assert(calls.every(c => c.readProof.eventCount === c.events.length));
  assert.equal(f.store.load().extraction.cursor, 4);
  assert(f.store.load().candidates.every(c => c.status === 'pending'));
  await f.pipeline.extractOnce(later(2));
  assert.deepEqual(calls.at(-1).events.map(e => e.id), ['u4']);
});

test('archive rereads complete originals from both participants, then persists provenance and views', async t => {
  let observed;
  const f = fixture(t, { extract: async input => input.events.map(candidate), archive: async input => { observed = input; return [memory(input)]; } }, { pageSize: 1 });
  f.event('u1', 'user', 'conversation', '一起看了蓝色的海');
  f.event('a1', 'assistant', 'conversation', '我想记住这段旅程');
  await f.pipeline.extractOnce(AT);
  const result = await f.pipeline.archiveOnce(later(1));
  assert.equal(result.status, 'complete');
  assert.deepEqual(observed.events.map(e => e.id), ['u1', 'a1']);
  assert.equal(observed.pages.length, 2);
  assert.deepEqual(observed.readProof.roles, ['user', 'assistant']);
  const state = f.store.load();
  assert.equal(state.candidates[0].status, 'archived'); assert.equal(state.provenance.length, 1);
  assert.deepEqual(state.provenance[0].sourceRefs, ['a1', 'u1']);
  assert.equal(state.archive.cursor, 2);
  assert(fs.readFileSync(path.join(f.directory, 'pending.md'), 'utf8').includes('已处理'));
  assert(fs.readFileSync(path.join(f.directory, 'archive', 'experience.md'), 'utf8').includes('synthetic-memory'));
  assert.deepEqual(f.pipeline.deltas().map(d => d.type), ['event_added', 'event_added', 'memory_added']);
  assert.equal((await f.pipeline.archiveOnce(later(2))).status, 'idle');
});

test('independent daily reread can record assistant subjective experience when extraction produced no candidates', async t => {
  const f = fixture(t, { extract: async () => [], archive: async input => [memory(input, {
    text: 'I found a synthetic conversation interesting.', sourceRefs: ['a1'], epistemicStatus: 'subjective', candidateIds: []
  })] });
  f.event('u1'); f.event('a1', 'assistant');
  await f.pipeline.extractOnce(AT);
  assert.equal(f.store.load().candidates.length, 0);
  await f.pipeline.archiveOnce(later(1));
  assert.equal(f.store.load().memories[0].epistemicStatus, 'subjective');
  assert.equal(f.store.load().archive.cursor, 2);
  assert.equal(f.store.load().extraction.cursor, 1);
});

test('daily archive during partial extraction cannot consume staged or future pending candidates', async t => {
  const archiveCalls = [];
  const f = fixture(t, { extract: async input => input.events.map(candidate), archive: async input => {
    archiveCalls.push(input);
    return [memory(input, { sourceRefs: ['u1', 'u2'], candidateIds: input.candidates.map(c => c.id) })];
  } }, { pageSize: 1 });
  f.event('u1'); f.event('a1', 'assistant'); f.event('u2');
  assert.equal((await f.pipeline.extractOnce(AT)).status, 'ready');
  await f.pipeline.archiveOnce(later(1));
  assert.equal(archiveCalls[0].candidates.length, 0);
  assert.deepEqual(archiveCalls[0].events.map(e => e.id), ['u1', 'a1', 'u2']);
  assert.equal(f.store.load().candidates[0].status, 'staged');
  assert.equal(f.store.load().archive.cursor, 3);
  await f.pipeline.extractOnce(later(2));
  assert.equal(f.store.load().candidates.filter(c => c.status === 'pending').length, 2);
  await f.pipeline.archiveOnce(later(3));
  assert.equal(archiveCalls[1].candidates.length, 2);
  assert.deepEqual(archiveCalls[1].events.map(e => e.id), ['u1', 'a1', 'u2']);
  assert(f.store.load().candidates.every(c => c.status === 'archived'));
  assert.equal(f.store.load().memories.length, 1); // Same target is reused, not duplicated.
  assert.equal(f.store.load().archive.cursor, 3);
});

test('candidates completed while archive callback runs remain pending for the next archive batch', async t => {
  let first = true;
  const f = fixture(t, { extract: async input => input.events.map(candidate), archive: async input => {
    if (first) { first = false; await f.pipeline.extractOnce(later(1)); }
    return input.candidates.length ? [memory(input)] : [];
  } });
  f.event('u1'); f.event('a1', 'assistant');
  await f.pipeline.archiveOnce(AT);
  assert.equal(f.store.load().candidates[0].status, 'pending');
  assert.equal(f.store.load().archive.cursor, 2);
  await f.pipeline.archiveOnce(later(2));
  assert.equal(f.store.load().candidates[0].status, 'archived');
  assert.equal(f.store.load().memories.length, 1);
});

test('failed archive preserves pending candidate and retries same batch identity after backoff', async t => {
  let calls = 0; const ids = [];
  const f = fixture(t, { extract: async input => input.events.map(candidate), archive: async input => {
    calls++; ids.push(input.batchId); if (calls === 1) throw new Error('synthetic private failure detail');
    return [memory(input)];
  } });
  f.event('u1'); await f.pipeline.extractOnce(AT);
  const failed = await f.pipeline.archiveOnce(AT);
  assert.equal(failed.status, 'failed'); assert.equal(failed.error, 'HOST_CALLBACK_FAILED');
  assert.equal(f.store.load().candidates[0].status, 'pending');
  assert.equal((await f.pipeline.archiveOnce(AT)).reason, 'backoff');
  const recovered = await f.pipeline.archiveOnce(later(1));
  assert.equal(recovered.status, 'complete'); assert.equal(ids[0], ids[1]);
  assert.equal(f.store.load().memories.length, 1);
});

test('interrupted extraction keeps fixed identity and resumes lease expiry without losing earlier page', async t => {
  const f = fixture(t, { extract: async input => input.events.map(candidate) }, { pageSize: 1 });
  f.event('u1'); f.event('u2'); await f.pipeline.extractOnce(AT);
  const state = f.store.load(), batch = state.extraction.batches[0];
  batch.status = 'running'; batch.attempts = 1; batch.runToken = 'interrupted'; batch.leaseUntil = later(10);
  f.store.commit(state.revision, state);
  assert.equal((await f.pipeline.extractOnce(later(5))).reason, 'in_progress');
  const result = await f.pipeline.extractOnce(later(11));
  assert.equal(result.status, 'complete'); assert.equal(result.batchId, batch.id);
  assert.equal(f.store.load().candidates.length, 2);
  assert.equal(f.store.load().extraction.batches[0].pages[0].status, 'complete');
});

test('callback attempts and timeouts are bounded; explicit rearm retains batch identity', async t => {
  const f = fixture(t, { extract: () => new Promise(() => {}) }, { callbackTimeoutMs: 5, maxAttempts: 2 });
  f.event('u1'); const first = await f.pipeline.extractOnce(AT);
  assert.equal(first.error, 'CALLBACK_TIMEOUT');
  assert.equal((await f.pipeline.extractOnce(later(1))).error, 'CALLBACK_TIMEOUT');
  assert.equal((await f.pipeline.extractOnce(later(2))).reason, 'attempt_limit');
  f.pipeline.retryBatch('extraction', first.batchId, later(3));
  f.pipeline.host.extract = async input => input.events.map(candidate);
  assert.equal((await f.pipeline.extractOnce(later(4))).batchId, first.batchId);
});

test('scope and source-role boundaries reject foreign or fabricated source references', async t => {
  const f = fixture(t, { extract: async () => [{ category: 'profile', text: 'A made-up user fact.', sourceRefs: ['a1'], epistemicStatus: 'reported' }] });
  assert.throws(() => f.pipeline.recordEvent({ id: 'foreign', role: 'user', at: AT, sessionId: 's', scope: 'foreign', text: 'foreign' }), /SCOPE_MISMATCH/);
  f.event('u1'); f.event('a1', 'assistant');
  assert.equal((await f.pipeline.extractOnce(AT)).error, 'INVALID_SOURCE');
  f.pipeline.host.archive = async input => [memory(input, { sourceRefs: ['a1'], epistemicStatus: 'reported', candidateIds: [] })];
  assert.equal((await f.pipeline.archiveOnce(later(1))).error, 'USER_FACT_REQUIRES_USER_SOURCE');
  assert.equal(f.store.load().memories.length, 0);
});

test('schedule archiving is disabled by default and can be enabled explicitly', async t => {
  const f = fixture(t, { archive: async input => [memory(input, { category: 'schedule', candidateIds: [] })] });
  f.event('u1'); assert.equal((await f.pipeline.archiveOnce(AT)).error, 'SCHEDULE_DISABLED');
  const enabled = new MemoryPipeline(f.store, f.pipeline.host, { scheduleEnabled: true, retryAfterMs: 10 });
  assert.equal((await enabled.archiveOnce(later(1))).status, 'complete');
  assert.equal(f.store.load().memories[0].category, 'schedule');
});

test('repeat source events are idempotent; conflicting IDs fail; archive target deduplication survives reload', async t => {
  const f = fixture(t, { archive: async input => [memory(input, { sourceRefs: ['u1'], candidateIds: [] })] });
  assert.equal(f.event('u1').recorded, true); assert.equal(f.event('u1').recorded, false);
  assert.throws(() => f.event('u1', 'user', 'synthetic-session', 'different'), /EVENT_ID_CONFLICT/);
  await f.pipeline.archiveOnce(AT);
  const reopened = new FileMemoryStore(f.directory, { scope: 'synthetic' }); reopened.initialize();
  const pipeline = new MemoryPipeline(reopened, f.pipeline.host);
  pipeline.recordEvent({ id: 'a2', scope: 'synthetic', role: 'assistant', sessionId: 'synthetic-session', text: 'Another synthetic turn.', at: later(1) });
  await pipeline.archiveOnce(later(2));
  assert.equal(reopened.load().memories.length, 1); assert.equal(reopened.load().provenance.length, 1);
  assert.equal(pipeline.deltas().filter(d => d.type === 'memory_added').length, 1);
  assert.deepEqual(reopened.load().events.map(e => e.seq), [1, 2]);
});

test('canonical atomic CAS rejects stale writes; corrupt projections are rebuilt', async t => {
  const f = fixture(t); const stale = f.store.load(); f.event('u1');
  assert.throws(() => f.store.commit(stale.revision, stale), /REVISION_CONFLICT/);
  fs.writeFileSync(path.join(f.directory, 'pending.md'), 'broken derived projection');
  f.store.rebuildProjections();
  assert(fs.readFileSync(path.join(f.directory, 'pending.md'), 'utf8').includes('canonical revision: 1'));
  assert.throws(() => new FileMemoryStore(f.directory, { scope: 'foreign' }).load(), /INVALID_MEMORY_STATE/);
});

test('archive symlink or junction cannot redirect private projections outside the store', t => {
  const directory = fs.mkdtempSync(path.join(os.tmpdir(), 'memory-projection-boundary-'));
  t.after(() => {
    const resolved = path.resolve(directory), temporary = path.resolve(os.tmpdir());
    assert.ok(resolved.startsWith(temporary + path.sep) && path.basename(resolved).startsWith('memory-projection-boundary-'));
    fs.rmSync(resolved, { recursive: true, force: true });
  });
  const storeRoot = path.join(directory, 'private'), unrelated = path.join(directory, 'unrelated');
  fs.mkdirSync(storeRoot); fs.mkdirSync(unrelated);
  const sentinel = path.join(unrelated, 'experience.md'); fs.writeFileSync(sentinel, 'unrelated original content');
  fs.symlinkSync(unrelated, path.join(storeRoot, 'archive'), process.platform === 'win32' ? 'junction' : 'dir');
  assert.throws(() => new FileMemoryStore(storeRoot).initialize(), /SYMLINK_STORE_FORBIDDEN/);
  assert.equal(fs.readFileSync(sentinel, 'utf8'), 'unrelated original content');
  assert.deepEqual(fs.readdirSync(unrelated), ['experience.md']);
  assert.equal(fs.existsSync(path.join(storeRoot, 'pending.md')), false);
});

test('withdrawal invalidates derived memories, removes them from recall, emits source revocation delta', async t => {
  const f = fixture(t, { archive: async input => [memory(input, { text: 'The synthetic observatory telescope.', candidateIds: [] })] });
  f.event('u1'); await f.pipeline.archiveOnce(AT);
  assert.equal(f.pipeline.retrieve('telescope').length, 1);
  const result = f.pipeline.revokeSource('u1', later(1));
  assert.deepEqual(result.memoryIds, ['synthetic-memory']);
  assert.equal(f.pipeline.retrieve('telescope').length, 0);
  assert.equal(f.pipeline.retrieve('synthetic', { includeEvents: true }).length, 0);
  assert.equal(f.pipeline.deltas().at(-1).type, 'source_revoked');
  assert.equal(f.pipeline.revokeSource('u1', later(2)).revoked, false);
});

test('source revoked during host callback cannot be committed and cancels stale batch', async t => {
  const f = fixture(t, { archive: async input => {
    f.pipeline.revokeSource('u1', later(1)); return [memory(input, { candidateIds: [] })];
  } });
  f.event('u1'); const result = await f.pipeline.archiveOnce(AT);
  assert.equal(result.status, 'failed'); assert.equal(f.store.load().memories.length, 0);
  assert.equal(f.store.load().archive.batches[0].status, 'cancelled');
});

test('candidate rejection keeps it in processed history rather than deleting it', async t => {
  const f = fixture(t, { extract: async input => input.events.map(candidate), archive: async () => [] });
  f.event('u1'); await f.pipeline.extractOnce(AT); await f.pipeline.archiveOnce(later(1));
  assert.equal(f.store.load().candidates.length, 1); assert.equal(f.store.load().candidates[0].status, 'skipped');
  assert(fs.readFileSync(path.join(f.directory, 'pending.md'), 'utf8').includes('skipped'));
});

test('Chinese bigram lexical fallback finds archived Chinese text and labels inference', async t => {
  const f = fixture(t, { archive: async input => [memory(input, { text: '一次关于望远镜和星空的合成经历。', epistemicStatus: 'inference', candidateIds: [] })] });
  f.event('u1'); await f.pipeline.archiveOnce(AT);
  assert(tokenize('望远镜').includes('望远'));
  const result = f.pipeline.retrieve('望远镜');
  assert.equal(result.length, 1); assert.equal(result[0].epistemicStatus, 'inference'); assert.equal(result[0].scope, 'synthetic');
});
