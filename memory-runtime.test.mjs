import test from 'node:test';
import assert from 'node:assert/strict';
import fs from 'node:fs';
import os from 'node:os';
import path from 'node:path';
import { fileURLToPath } from 'node:url';
import { MemoryRuntime, MemoryScheduler, FileScheduleStore } from './memory-runtime.mjs';
import { createMemoryHost } from './engine/memory-host.mjs';
import { AT, FIRST_EVENTS, CORRECTION_EVENT, syntheticMemoryTask } from './example/memory-host.mjs';

function fixture(t, runTask = syntheticMemoryTask) {
  const directory = fs.mkdtempSync(path.join(os.tmpdir(), 'memory-core-test-'));
  t.after(() => {
    const resolved = path.resolve(directory);
    assert.ok(resolved.startsWith(path.resolve(os.tmpdir()) + path.sep) && path.basename(resolved).startsWith('memory-core-test-'));
    fs.rmSync(resolved, { recursive: true, force: true });
  });
  const host = createMemoryHost({ directory, runTask });
  const runtime = new MemoryRuntime({ directory, host, clock: () => AT }).initialize();
  return { directory, host, runtime };
}
async function initial(runtime) {
  FIRST_EVENTS.forEach(event => runtime.recordEvent(event));
  const result = await runtime.maintain(AT);
  assert.equal(result.archive.status, 'complete'); assert.equal(result.integration.status, 'complete');
}

test('host assigns batch-scoped version identities when a model reuses the same draft topic', async t => {
  let archiveInput;
  const { runtime, host } = fixture(t, request => {
    if (request.task === 'integrate') return { links: [] };
    if (request.task !== 'archive') return syntheticMemoryTask(request);
    archiveInput = request.data;
    const event = request.data.events.find(item => item.role === 'user');
    return [{ id: 'synthetic-repeated-topic', category: 'knowledge', text: event.text,
      sourceRefs: [event.id], epistemicStatus: 'reported', candidateIds: request.data.candidates.map(item => item.id) }];
  });
  await initial(runtime);
  const first = runtime.memoryStore.load().memories[0];
  runtime.recordEvent(CORRECTION_EVENT);
  assert.equal((await runtime.maintain(CORRECTION_EVENT.at)).archive.status, 'complete');
  const memories = runtime.memoryStore.load().memories;
  assert.equal(memories.length, 2); assert.notEqual(memories[0].id, memories[1].id);
  assert.equal(memories[0].id, first.id); assert.equal(memories[0].text, first.text);
  const replay = await host.archive(archiveInput);
  assert.equal(replay[0].id, memories[1].id);
});

test('batch scoping does not hide duplicate draft names inside one archival decision', async t => {
  const { runtime } = fixture(t, request => {
    const result = syntheticMemoryTask(request);
    if (request.task !== 'archive') return result;
    return result.map(item => ({ ...item, id: 'synthetic-duplicate-draft' }));
  });
  FIRST_EVENTS.forEach(event => runtime.recordEvent(event));
  await runtime.extractOnce(AT);
  assert.equal((await runtime.archiveOnce(AT)).status, 'failed');
  assert.equal(runtime.memoryStore.load().memories.length, 0);
  assert.ok(runtime.memoryStore.load().candidates.every(item => item.status === 'pending'));
});

test('batch-scoped new records coexist with legacy IDs without rewriting saved memories', async t => {
  const { directory, host } = fixture(t);
  const direct = Object.fromEntries(['extract', 'archive', 'integrate'].map(task => [task, input => syntheticMemoryTask({ task, data: input })]));
  const legacy = new MemoryRuntime({ directory, host: direct }).initialize();
  await initial(legacy);
  const originals = legacy.memoryStore.load().memories.map(item => ({ id: item.id, text: item.text }));
  const current = new MemoryRuntime({ directory, host }).initialize();
  current.recordEvent(CORRECTION_EVENT);
  const result = await current.maintain(CORRECTION_EVENT.at);
  assert.equal(result.archive.status, 'complete'); assert.equal(result.integration.links, 1);
  const state = current.memoryStore.load();
  for (const old of originals) assert.equal(state.memories.find(item => item.id === old.id)?.text, old.text);
  assert.ok(state.memories.some(item => /^[a-z]+-[a-f\d]{32}$/.test(item.id) && item.sourceRefs.includes(CORRECTION_EVENT.id)));
  assert.equal(current.context('蓝色').relations[0].kind, 'corrects');
});

test('memory-only default creates no reflection, wake, interest or transport state', async t => {
  const calls = [];
  const { directory, runtime } = fixture(t, request => { calls.push(request.task); return syntheticMemoryTask(request); });
  await initial(runtime);
  assert.deepEqual(calls, ['extract', 'archive', 'integrate']);
  assert.equal(runtime.reflect, undefined); assert.equal(runtime.proactiveTick, undefined);
  for (const name of ['mind', 'proactive', 'interests']) assert.equal(fs.existsSync(path.join(directory, name)), false);
  assert.equal(runtime.context('标本盒').memories.length, 2);
});

test('self-selected experience, original sources, correction, request loading and restart survive', async t => {
  const { runtime, directory, host } = fixture(t); await initial(runtime);
  const file = path.join(directory, 'profiles/mind.md');
  fs.appendFileSync(file, '\n合成测试规则：先核对出处。\n');
  const stable = fs.readFileSync(file, 'utf8');
  runtime.recordEvent(CORRECTION_EVENT);
  assert.equal((await runtime.maintain(CORRECTION_EVENT.at)).integration.links, 1);
  const restarted = new MemoryRuntime({ directory, host }).initialize();
  const view = restarted.context('标本盒');
  assert.equal(view.memories.length, 3); assert.equal(view.relations[0].kind, 'corrects');
  assert.ok(view.memories.some(item => item.epistemicStatus === 'subjective' && item.candidateIds.length === 0));
  assert.equal(restarted.readSource(FIRST_EVENTS[0].id).text, FIRST_EVENTS[0].text);
  assert.equal(fs.readFileSync(file, 'utf8'), stable);
  const parts = restarted.requestParts('蓝色');
  assert.equal(parts.instructions.MIND, stable);
  assert.deepEqual(Object.keys(parts.instructions), ['SOUL', 'MIND']);
  assert.equal(JSON.stringify(parts.instructions).includes(CORRECTION_EVENT.text), false);
  assert.ok(parts.memoryData.sources.some(item => item.id === CORRECTION_EVENT.id));
  assert.equal(parts.memoryData.relations.length, 1);
  const count = restarted.memoryStore.load().memories.length;
  await restarted.maintain(CORRECTION_EVENT.at);
  assert.equal(restarted.memoryStore.load().memories.length, count);
});

test('integration brings a differently worded update alongside a hit on the old memory', async t => {
  const { runtime } = fixture(t); await initial(runtime);
  const update = { ...CORRECTION_EVENT, text: '合成演示：准确的颜色为绿色。' };
  runtime.recordEvent(update); await runtime.maintain(update.at);
  const view = runtime.context('蓝色');
  assert.ok(view.memories.some(item => item.sourceRefs.includes(update.id)));
  assert.equal(view.relations[0].kind, 'corrects');
});

test('frozen integration decision resumes after interrupted save without recalling cognition', async t => {
  let integrationCalls = 0;
  const { runtime, directory, host } = fixture(t, request => {
    if (request.task === 'integrate') integrationCalls++; return syntheticMemoryTask(request);
  });
  await initial(runtime); runtime.recordEvent(CORRECTION_EVENT);
  await runtime.extractOnce(CORRECTION_EVENT.at); await runtime.archiveOnce(CORRECTION_EVENT.at);
  runtime.integration.commitPrepared = () => { throw new Error('INJECTED_SAVE_INTERRUPTION'); };
  await assert.rejects(runtime.integrateOnce(CORRECTION_EVENT.at), /INJECTED_SAVE_INTERRUPTION/);
  assert.equal(runtime.memoryStore.load().integration.batches.at(-1).status, 'prepared');
  const before = integrationCalls;
  const restarted = new MemoryRuntime({ directory, host }).initialize();
  assert.equal((await restarted.integrateOnce(CORRECTION_EVENT.at)).status, 'complete');
  assert.equal(integrationCalls, before);
  assert.equal(restarted.context('标本盒').relations.length, 1);
});

test('revocation during integration rejects frozen input and never installs the relation', async t => {
  let runtime;
  const found = fixture(t, request => {
    if (request.task === 'integrate' && request.data.memories.some(item => request.data.newMemoryIds.includes(item.id) && item.sourceRefs.includes(CORRECTION_EVENT.id))) runtime.revokeSource(CORRECTION_EVENT.id, CORRECTION_EVENT.at);
    return syntheticMemoryTask(request);
  });
  runtime = found.runtime; await initial(runtime);
  const cursor = runtime.memoryStore.load().integration.cursor;
  runtime.recordEvent(CORRECTION_EVENT);
  const result = await runtime.maintain(CORRECTION_EVENT.at);
  assert.equal(result.integration.status, 'source_changed');
  assert.equal(runtime.memoryStore.load().integration.cursor, cursor);
  assert.equal(runtime.context('标本盒').relations.length, 0);
  assert.throws(() => runtime.readSource(CORRECTION_EVENT.id), /SOURCE_NOT_ACTIVE/);
});

test('retracting evidence later removes correction notes from usable context', async t => {
  const { runtime } = fixture(t); await initial(runtime);
  runtime.recordEvent(CORRECTION_EVENT); await runtime.maintain(CORRECTION_EVENT.at);
  assert.equal(runtime.context('标本盒').relations.length, 1);
  runtime.revokeSource(CORRECTION_EVENT.id, CORRECTION_EVENT.at);
  assert.equal(runtime.context('标本盒').relations.length, 0);
});

test('invented integration evidence is rejected without advancing the work cursor', async t => {
  let invalid = false;
  const { runtime } = fixture(t, request => {
    const result = syntheticMemoryTask(request);
    if (invalid && request.task === 'integrate') result.links[0].sourceRefs = ['synthetic-nonexistent-source'];
    return result;
  });
  await initial(runtime); const cursor = runtime.memoryStore.load().integration.cursor;
  invalid = true; runtime.recordEvent(CORRECTION_EVENT);
  await runtime.extractOnce(CORRECTION_EVENT.at); await runtime.archiveOnce(CORRECTION_EVENT.at);
  await assert.rejects(runtime.integrateOnce(CORRECTION_EVENT.at), /INVALID_INTEGRATION_SOURCE/);
  assert.equal(runtime.memoryStore.load().integration.cursor, cursor);
  assert.equal(runtime.context('标本盒').relations.length, 0);
});

test('core scheduler has only three durable memory lanes and does not repeat a slot', async t => {
  const { runtime, directory } = fixture(t);
  const store = new FileScheduleStore(path.join(directory, 'scheduler')); store.initialize();
  const scheduler = new MemoryScheduler(store, runtime);
  const first = await scheduler.runDue(AT);
  assert.deepEqual(first.results.map(item => item.lane), ['extract', 'archive', 'integrate']);
  assert.ok(first.results.every(item => item.status === 'succeeded'));
  const repeated = await scheduler.runDue(AT);
  assert.ok(repeated.results.every(item => item.status === 'quiet'));
  assert.equal(store.load().attempts.length, 3);
  assert.throws(() => new MemoryScheduler(store, runtime, { lanes: { proactive: { enabled: true } } }), /UNKNOWN_SCHEDULE_LANE/);
});

test('legacy memory snapshots gain an integration ledger without replacing profiles or records', t => {
  const { runtime, directory, host } = fixture(t);
  runtime.recordEvent(FIRST_EVENTS[0]);
  const state = runtime.memoryStore.load(), revision = state.revision;
  delete state.integration; runtime.memoryStore.commit(revision, state);
  const restarted = new MemoryRuntime({ directory, host }).initialize();
  assert.equal(restarted.memoryStore.load().events.length, 1);
  assert.equal(restarted.memoryStore.load().integration.cursor, 0);
});

test('three core lanes process real synthetic increments and repeat neither judgment nor save after restart', async t => {
  const calls = [];
  const { runtime, directory, host } = fixture(t, request => { calls.push(request.task); return syntheticMemoryTask(request); });
  const store = new FileScheduleStore(path.join(directory, 'scheduler')); store.initialize();
  const scheduler = new MemoryScheduler(store, runtime);
  FIRST_EVENTS.forEach(event => runtime.recordEvent(event));
  const first = await scheduler.runDue(AT);
  assert.ok(first.results.every(item => item.status === 'succeeded'));
  assert.deepEqual(calls, ['extract', 'archive', 'integrate']);
  runtime.recordEvent(CORRECTION_EVENT);
  const second = await scheduler.runDue(CORRECTION_EVENT.at);
  assert.ok(second.results.every(item => item.status === 'succeeded'));
  assert.equal(runtime.context('标本盒').relations.length, 1);
  assert.deepEqual(calls, ['extract', 'archive', 'integrate', 'extract', 'archive', 'integrate']);
  const restarted = new MemoryRuntime({ directory, host }).initialize();
  const reloaded = new MemoryScheduler(new FileScheduleStore(path.join(directory, 'scheduler')), restarted);
  const repeat = await reloaded.runDue(CORRECTION_EVENT.at);
  assert.ok(repeat.results.every(item => item.status === 'quiet'));
  assert.equal(calls.length, 6); assert.equal(restarted.memoryStore.load().memories.length, 3);
});

test('data cannot be placed in source tree and optional configuration cannot silently enable transport', t => {
  const root = path.dirname(fileURLToPath(import.meta.url));
  assert.throws(() => new MemoryRuntime({ directory: path.join(root, 'synthetic-forbidden-data') }), /SOURCE_DATA_DIRECTORY_OVERLAP/);
  const { directory } = fixture(t);
  assert.throws(() => new MemoryRuntime({ directory, config: { proactive: { enabled: true } } }), /UNKNOWN_CORE_CONFIGURATION/);
});
