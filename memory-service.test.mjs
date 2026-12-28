import test from 'node:test';
import assert from 'node:assert/strict';
import fs from 'node:fs';
import os from 'node:os';
import path from 'node:path';
import { MemoryService, MEMORY_STAGES } from './memory-service.mjs';
import { HostTaskStore } from './engine/host-task-store.mjs';
import { AT, FIRST_EVENTS } from './example/memory-host.mjs';
import { syntheticComponentTask } from './example/component-host.mjs';
import { openService } from './example/service-host.mjs';

function fixture(t) {
  const dir = fs.mkdtempSync(path.join(os.tmpdir(), 'memory-service-test-'));
  t.after(() => { assert.ok(dir.startsWith(os.tmpdir()) && path.basename(dir).startsWith('memory-service-test-')); fs.rmSync(dir, { recursive: true, force: true }); });
  return dir;
}
const identity = key => ({ hostId: 'synthetic-host', profileId: `synthetic-${key}` });
const later = '2031-02-03T12:02:00.000Z';

test('one service binds stable owners, reuses entities and keeps source views private', async t => {
  const directory = fixture(t), service = new MemoryService({ directory, resolveEntity: entityId => ({ entityId, kind: 'agent' }) });
  const a = service.connectAgent('a', { ...identity('a'), existingEntityRef: 'synthetic-existing-a' }, { runTask: syntheticComponentTask });
  const b = service.connectAgent('b', identity('b'), { runTask: syntheticComponentTask });
  for (const [agent, marker] of [[a, 'synthetic-alpha'], [b, 'synthetic-beta']]) {
    FIRST_EVENTS.forEach(e => agent.recordEvent({ ...e, text: `${e.text} ${marker}` }));
    assert.equal((await agent.maintain(AT)).selfProfile.status, 'complete');
  }
  assert.equal(service.connectAgent('a', { ...identity('a'), displayName: 'synthetic renamed' }), a);
  assert.throws(() => service.connectAgent('a', identity('b')), /AGENT_KEY_BINDING_CHANGED/);
  assert.throws(() => service.connectAgent('other', identity('a')), /AGENT_ALREADY_CONNECTED/);
  assert.throws(() => service.agent('stranger'), /AGENT_NOT_ADMITTED/);
  assert.equal(fs.readdirSync(path.join(directory, 'persons')).length, 1);
  assert.doesNotMatch(JSON.stringify(a.requestParts('标本盒')), /synthetic-beta/);
  assert.throws(() => a.recordEvent({ ...FIRST_EVENTS[0], scope: b.agentId }), /SCOPE/);
  assert.equal(a.checkpoints().length, 4);
  assert.ok(a.checkpoints().every(s => s.checkpoint?.status === 'complete'));
});

test('independent stage checkpoints and shared scheduler do not repeat earlier judgments', async t => {
  const calls = [], service = new MemoryService({ directory: fixture(t) });
  const a = service.connectAgent('a', identity('a'), { runTask: request => { calls.push(request.task); return syntheticComponentTask(request); } });
  FIRST_EVENTS.forEach(e => a.recordEvent(e));
  for (const stage of MEMORY_STAGES) assert.equal((await a.runStage(stage.id, AT)).status, 'complete');
  await a.runStage('knowledge_integration', later);
  assert.deepEqual(calls, ['extract', 'archive', 'integrate', 'self_profile']);
  await a.runDue(later); const after = calls.length; await a.runDue(later);
  assert.equal(calls.length, after);
  assert.equal(a.scheduler.store.filename(), a.connection.scheduler.store.filename());
});

test('unknown extraction survives restart; reconciliation uses original answer without new judgment', async t => {
  const directory = fixture(t); let captured, calls = 0;
  let service = new MemoryService({ directory });
  let a = service.connectAgent('a', identity('a'), { runTask: request => { calls++; captured = request; throw new Error('synthetic_disconnect'); } });
  FIRST_EVENTS.forEach(e => a.recordEvent(e));
  assert.equal((await a.runStage('incremental_extraction', AT)).status, 'failed');
  const pending = a.status().unresolvedTasks[0];
  assert.equal(pending.status, 'unknown');
  service = new MemoryService({ directory }); a = service.connectAgent('a', identity('a'), { runTask: () => { calls++; throw new Error('must_not_call'); } });
  assert.equal((await a.runStage('incremental_extraction', later)).status, 'outcome_unknown');
  assert.equal(calls, 1);
  a.reconcileTask({ taskId: pending.id, status: 'completed', output: syntheticComponentTask(captured), receipt: 'synthetic-provider-receipt' }, later);
  assert.equal((await a.runStage('incremental_extraction', later)).status, 'complete');
  assert.equal(calls, 1); assert.equal(a.checkpoints()[0].checkpoint.attempts, 0);
});

test('self-profile reconciliation publishes saved answer into the same owner checkpoint', async t => {
  let captured;
  const service = new MemoryService({ directory: fixture(t) });
  const a = service.connectAgent('a', identity('a'), { runTask: request => {
    if (request.task === 'self_profile') { captured = request; throw new Error('synthetic_disconnect'); }
    return syntheticComponentTask(request);
  } });
  FIRST_EVENTS.forEach(e => a.recordEvent(e));
  assert.equal((await a.maintain(AT)).selfProfile.status, 'outcome_unknown');
  const pending = a.status().unresolvedTasks[0];
  assert.equal(a.reconcileTask({ taskId: pending.id, status: 'completed', output: syntheticComponentTask(captured), receipt: 'synthetic-receipt' }, later).status, 'complete');
  assert.equal(a.requestParts('标本盒').memoryData.selfProfile.version, 1);
});

test('frozen output is replayed, input drift rejected, late old attempt cannot overwrite reconciliation', async t => {
  const directory = fixture(t), store = new HostTaskStore(directory, 'synthetic-owner');
  const request = { task: 'extract', data: { batchId: 'synthetic-batch', pageIndex: 0, at: AT, events: [] } };
  let calls = 0;
  assert.deepEqual(await store.run(request, {}, () => { calls++; return []; }), []);
  assert.deepEqual(await store.run({ ...request, data: { ...request.data, at: later } }, {}, () => { calls++; return ['bad']; }), []);
  assert.equal(calls, 1);
  await assert.rejects(store.run({ ...request, background: { changed: true } }, {}, () => []), /TASK_INPUT_CHANGED/);
  const controller = new AbortController(); let finish;
  const second = { ...request, data: { ...request.data, batchId: 'synthetic-batch-two' } };
  const old = store.run(second, { signal: controller.signal }, () => new Promise(resolve => { finish = resolve; }));
  await new Promise(resolve => setImmediate(resolve)); controller.abort();
  await assert.rejects(old, /HOST_TASK_ABORTED/);
  const row = store.pending()[0];
  assert.throws(() => store.reconcile({ taskId: row.id, status: 'completed', output: [] }), /INVALID_TASK_RECONCILIATION/);
  store.reconcile({ taskId: row.id, status: 'completed', output: ['synthetic-confirmed'], receipt: 'synthetic-proof' });
  finish(['synthetic-late']); await new Promise(resolve => setImmediate(resolve));
  assert.deepEqual(store.answer(row.id), ['synthetic-confirmed']);
});

test('actual stdio process enforces task owner and reopens the same sources after restart', async t => {
  const dir = fixture(t), configFile = path.join(dir, 'config.json');
  fs.writeFileSync(configFile, JSON.stringify({ directory: path.join(dir, 'data'), agents: ['a', 'b'].map(key => ({ key, identity: identity(key) })) }));
  let checkedOwner = false;
  let host = openService(configFile, (row, send) => {
    if (!checkedOwner) { send({ type: 'task_result', id: row.id, agentKey: 'b', result: [] }); checkedOwner = true; }
    return syntheticComponentTask(row.request);
  });
  try {
    await host.call('initialize');
    await assert.rejects(host.call('status', {}, 'unknown'), /AGENT_NOT_ADMITTED/);
    await host.call('record', { events: FIRST_EVENTS }, 'a');
    assert.equal((await host.call('maintain', { at: AT }, 'a')).selfProfile.status, 'complete');
    assert.ok(host.errors.includes('TASK_OWNER_MISMATCH'));
    const expected = await host.call('context', { query: '标本盒' }, 'a');
    assert.equal((await host.close()).code, 0);
    host = openService(configFile); await host.call('initialize');
    assert.deepEqual(await host.call('context', { query: '标本盒' }, 'a'), expected);
    assert.equal(host.tasks.length, 0);
    assert.equal((await host.call('context', { query: '标本盒' }, 'b')).memoryData.memories.length, 0);
  } finally { if (host.child.exitCode === null) await host.close(); }
});

test('a killed service holds its inflight checkpoint; another owner remains readable during judgment', async t => {
  const dir = fixture(t), configFile = path.join(dir, 'config.json');
  fs.writeFileSync(configFile, JSON.stringify({ directory: path.join(dir, 'data'), agents: ['a', 'b'].map(key => ({ key, identity: identity(key) })) }));
  let started;
  const seen = new Promise(resolve => { started = resolve; });
  let host = openService(configFile, row => { started(row); return undefined; });
  try {
    await host.call('initialize'); await host.call('record', { events: FIRST_EVENTS }, 'a');
    const work = host.call('stage', { stage: 'incremental_extraction', at: AT }, 'a');
    const stopped = assert.rejects(work, /SERVICE_CLOSED/);
    await seen;
    assert.equal((await host.call('status', {}, 'b')).storage, 'initialized');
    host.child.kill(); await host.exited; await stopped;
    host = openService(configFile); await host.call('initialize');
    assert.equal((await host.call('status', {}, 'a')).unresolvedTasks[0].status, 'inflight');
    assert.equal((await host.call('stage', { stage: 'incremental_extraction', at: later }, 'a')).status, 'outcome_unknown');
    assert.equal(host.tasks.length, 0);
    assert.equal((await host.call('source', { id: FIRST_EVENTS[0].id }, 'a')).text, FIRST_EVENTS[0].text);
  } finally { if (host.child.exitCode === null && !host.child.killed) await host.close(); }
});

test('source validation still rejects frozen foreign references without regenerating an answer', async t => {
  let calls = 0;
  const service = new MemoryService({ directory: fixture(t) });
  const a = service.connectAgent('a', identity('a'), { runTask: () => {
    calls++; return [{ category: 'knowledge', text: 'synthetic foreign result', sourceRefs: ['synthetic-other-owner-source'], epistemicStatus: 'reported' }];
  } });
  FIRST_EVENTS.forEach(e => a.recordEvent(e));
  assert.equal((await a.runStage('incremental_extraction', AT)).status, 'failed');
  const hold = await a.runStage('incremental_extraction', later);
  assert.equal(hold.status, 'needs_review');
  assert.equal(hold.ticket, a.status().issues[0].ticket);
  assert.equal(calls, 1); assert.equal(a.context('synthetic').memories.length, 0);
  assert.equal(a.connection.runtime.memoryStore.load().extraction.cursor, 0);
  assert.throws(() => a.retryInvalid('stale', later), /REPAIR_TICKET_UNAVAILABLE/);
  assert.equal(a.retryInvalid(hold.ticket, later).status, 'rearmed');
  assert.throws(() => a.retryInvalid(hold.ticket, later), /REPAIR_TICKET_UNAVAILABLE/);
  await a.runStage('incremental_extraction', later);
  assert.equal(calls, 2);
  assert.notEqual(a.status().issues[0].ticket, hold.ticket);
  assert.equal(a.receipts.entries().filter(r => r.status === 'answered').length, 2);
});

test('capacity is explicit and confirmed noncompletion permits exactly a fresh fenced attempt', async t => {
  const store = new HostTaskStore(fixture(t), 'synthetic-owner', { maxTasks: 1, maxOutputChars: 50 });
  const request = { task: 'extract', data: { batchId: 'synthetic-batch', events: [], at: AT } };
  await assert.rejects(store.run(request, {}, () => { throw new Error('synthetic-failure'); }));
  store.reconcile({ taskId: store.pending()[0].id, status: 'not_completed', receipt: 'synthetic-request-stopped' });
  assert.deepEqual(await store.run(request, {}, () => []), []);
  await assert.rejects(store.run({ ...request, data: { ...request.data, batchId: 'synthetic-other' } }, {}, () => []), /TASK_RECEIPT_CAPACITY/);
  assert.equal(store.entries().length, 1);
  assert.doesNotMatch(fs.readFileSync(store.filename, 'utf8'), /"events"/);
});
