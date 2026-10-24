import test from 'node:test';
import assert from 'node:assert/strict';
import fs from 'node:fs';
import os from 'node:os';
import path from 'node:path';
import { DEFAULT_SCHEDULE_POLICY, FileScheduleStore, CompanionScheduler } from './scheduler.mjs';
import { CompanionRuntime } from '../runtime.mjs';
import { T, later, EVENTS, syntheticHost } from '../example/synthetic-host.mjs';

const AT = '2030-01-02T12:00:00.000Z';
const plus = ms => new Date(Date.parse(AT) + ms).toISOString();
const METHODS = ['extractOnce', 'archiveOnce', 'reflect', 'proactiveTick'];
function fixture(t, overrides = {}, policy = {}) {
  const directory = fs.mkdtempSync(path.join(os.tmpdir(), 'schedule-test-'));
  t.after(() => fs.rmSync(directory, { recursive: true, force: true }));
  const store = new FileScheduleStore(directory); store.initialize();
  const calls = Object.fromEntries(METHODS.map(method => [method, []]));
  const runtime = Object.fromEntries(METHODS.map(method => [method, async (at, options) => {
    calls[method].push({ at, options }); return { status: 'quiet', privateText: 'Synthetic nonpersistent payload.' };
  }]));
  Object.assign(runtime, overrides);
  return { directory, store, calls, runtime, scheduler: new CompanionScheduler(store, runtime, policy) };
}
const lane = (result, name) => result.results.find(row => row.lane === name);
const onlyExtract = { lanes: { archive: { enabled: false }, reflect: { enabled: false }, proactive: { enabled: false } } };

test('default configuration includes extraction, daily archive, reflection and proactive lanes', async t => {
  const { scheduler, calls, store } = fixture(t);
  const result = await scheduler.runDue(AT);
  assert.equal(result.results.length, 4);
  assert.ok(result.results.every(row => row.status === 'succeeded'));
  for (const method of METHODS) {
    assert.equal(calls[method].length, 1);
    assert.ok(calls[method][0].options.signal instanceof AbortSignal);
    assert.equal(typeof calls[method][0].options.slotId, 'string');
  }
  assert.equal(store.load().attempts.length, 4);
  assert.equal(JSON.stringify(store.load()).includes('Synthetic nonpersistent payload'), false);
  assert.equal(DEFAULT_SCHEDULE_POLICY.lanes.proactive.enabled, true);
});

test('same-slot invocation and restarted scheduler do not repeat host work', async t => {
  const { scheduler, runtime, store, directory, calls } = fixture(t);
  await scheduler.runDue(AT);
  const second = await scheduler.runDue(plus(60000));
  assert.ok(second.results.every(row => row.status === 'quiet'));
  const restarted = new CompanionScheduler(new FileScheduleStore(directory), runtime);
  const third = await restarted.runDue(plus(120000));
  assert.ok(third.results.every(row => row.status === 'quiet'));
  for (const method of METHODS) assert.equal(calls[method].length, 1);
  assert.equal(store.load().attempts.length, 4);
});

test('MIND reflection is scheduled with no messages, while each lane keeps its own cadence', async t => {
  const { scheduler, calls } = fixture(t);
  await scheduler.runDue(AT);
  const quarterHour = await scheduler.runDue(plus(15 * 60000));
  assert.equal(lane(quarterHour, 'reflect').status, 'quiet');
  assert.equal(lane(quarterHour, 'extract').status, 'succeeded');
  await scheduler.runDue(plus(3600000));
  assert.equal(calls.reflect.length, 2);
  assert.equal(calls.extractOnce.length, 3);
  assert.equal(calls.archiveOnce.length, 1);
  assert.equal(calls.proactiveTick.length, 3);
});

test('reservation is durable before host invocation and prevents concurrent ticks', async t => {
  let release, calls = 0;
  const held = new Promise(resolve => { release = resolve; });
  const { scheduler, store } = fixture(t, { extractOnce: async () => {
    calls++; assert.equal(store.load().attempts[0].status, 'reserved'); await held; return { status: 'done' };
  } }, onlyExtract);
  const first = scheduler.runDue(AT);
  await Promise.resolve();
  const second = await scheduler.runDue(AT);
  assert.equal(lane(second, 'extract').status, 'busy'); assert.equal(calls, 1);
  release(); assert.equal(lane(await first, 'extract').status, 'succeeded');
});

test('a concurrent runner defers downstream lanes without spending their slots', async t => {
  let release;
  const held = new Promise(resolve => { release = resolve; });
  const { scheduler, calls, store } = fixture(t, { extractOnce: async () => { await held; return { status: 'complete' }; } });
  const first = scheduler.runDue(AT); await Promise.resolve();
  const second = await scheduler.runDue(AT);
  assert.equal(lane(second, 'extract').status, 'busy');
  for (const name of ['archive', 'reflect', 'proactive']) assert.equal(lane(second, name).reason, 'dependency_in_progress');
  assert.equal(store.load().attempts.length, 1);
  assert.equal(calls.reflect.length, 0); assert.equal(calls.proactiveTick.length, 0);
  release(); const completed = await first;
  assert.ok(completed.results.every(row => row.status === 'succeeded'));
  assert.equal(store.load().attempts.length, 4);
});

test('one lane failure is receipted and does not block other lanes or retry the failed slot', async t => {
  let failures = 0;
  const { scheduler, store, calls } = fixture(t, { extractOnce: () => { failures++; throw new Error('Synthetic private diagnostic.'); } });
  const result = await scheduler.runDue(AT);
  assert.equal(lane(result, 'extract').status, 'failed');
  assert.equal(lane(result, 'reflect').status, 'succeeded');
  assert.equal(lane(result, 'archive').status, 'succeeded');
  assert.equal(lane(result, 'proactive').status, 'succeeded');
  assert.equal(calls.reflect.length, 1);
  assert.equal(lane(await scheduler.runDue(AT), 'extract').status, 'quiet');
  assert.equal(failures, 1);
  assert.equal(JSON.stringify(store.load()).includes('Synthetic private diagnostic'), false);
});

test('timeouts abort and record a spent slot without blocking other lanes', async t => {
  let aborted = false, calls = 0;
  const { scheduler, store } = fixture(t, { reflect: (_at, { signal }) => {
    calls++; signal.addEventListener('abort', () => { aborted = true; }); return new Promise(() => {});
  } }, { jobTimeoutMs: 10, leaseMs: 1000 });
  const result = await scheduler.runDue(AT);
  assert.equal(lane(result, 'reflect').status, 'timed_out');
  assert.equal(lane(result, 'extract').status, 'succeeded');
  assert.equal(aborted, true); assert.equal(calls, 1);
  assert.equal(lane(await scheduler.runDue(plus(1000)), 'reflect').status, 'quiet');
  assert.equal(store.load().attempts.find(row => row.lane === 'reflect').outcomeCode, 'JOB_TIMEOUT');
});

test('a crash-expired lease spends its original slot and allows only the next slot', async t => {
  const { scheduler, store, calls } = fixture(t, {}, onlyExtract);
  await scheduler.runDue(AT);
  const state = store.load();
  state.revision++;
  Object.assign(state.attempts[0], { status: 'reserved', leaseUntil: plus(1000) });
  delete state.attempts[0].completedAt;
  store.commit(state.revision - 1, state);
  assert.equal(lane(await scheduler.runDue(plus(2000)), 'extract').status, 'quiet');
  assert.equal(store.load().attempts[0].status, 'abandoned');
  assert.equal(calls.extractOnce.length, 1);
  assert.equal(lane(await scheduler.runDue(plus(15 * 60000)), 'extract').status, 'succeeded');
  assert.equal(calls.extractOnce.length, 2);
});

test('a live lease blocks a newer slot until expiry, without replaying the older slot', async t => {
  const { scheduler, store } = fixture(t, {}, { ...onlyExtract, leaseMs: 20 * 60000, jobTimeoutMs: 60000 });
  await scheduler.runDue(AT);
  const state = store.load(); state.revision++;
  Object.assign(state.attempts[0], { status: 'reserved', leaseUntil: plus(20 * 60000) });
  delete state.attempts[0].completedAt; store.commit(state.revision - 1, state);
  assert.equal(lane(await scheduler.runDue(plus(15 * 60000)), 'extract').reason, 'lane_leased');
  assert.equal(lane(await scheduler.runDue(plus(21 * 60000)), 'extract').status, 'succeeded');
  assert.equal(store.load().attempts[0].status, 'abandoned');
  assert.equal(store.load().attempts.length, 2);
});

test('daily archive uses configured local time and civil date, with no prior-day bulk catchup', async t => {
  const policy = { timezone: 'Asia/Shanghai' };
  const { scheduler, calls } = fixture(t, {}, policy);
  const before = '2030-01-01T17:59:00Z'; // local 01:59 on January 2
  const after = '2030-01-01T18:00:00Z';
  assert.equal(lane(await scheduler.runDue(before), 'archive').reason, 'not_due');
  const run = lane(await scheduler.runDue(after), 'archive');
  assert.equal(run.status, 'succeeded'); assert.ok(run.slotId.endsWith('2030-01-02'));
  assert.equal(lane(await scheduler.runDue('2030-01-01T19:00:00Z'), 'archive').status, 'quiet');
  await scheduler.runDue('2030-01-05T19:00:00Z');
  assert.equal(calls.archiveOnce.length, 2);
});

test('daylight-saving spring gap runs the daily slot at the first valid later minute', async t => {
  const { scheduler, calls } = fixture(t, {}, { timezone: 'America/New_York', lanes: { archive: { localTime: '02:30' } } });
  assert.equal(lane(await scheduler.runDue('2024-03-10T06:59:00Z'), 'archive').reason, 'not_due');
  assert.equal(lane(await scheduler.runDue('2024-03-10T07:00:00Z'), 'archive').status, 'succeeded');
  assert.equal(lane(await scheduler.runDue('2024-03-10T07:30:00Z'), 'archive').status, 'quiet');
  assert.equal(calls.archiveOnce.length, 1);
});

test('daylight-saving repeated autumn hour has only one daily slot', async t => {
  const { scheduler, calls } = fixture(t, {}, { timezone: 'America/New_York', lanes: { archive: { localTime: '01:30' } } });
  assert.equal(lane(await scheduler.runDue('2024-11-03T05:30:00Z'), 'archive').status, 'succeeded');
  assert.equal(lane(await scheduler.runDue('2024-11-03T06:30:00Z'), 'archive').status, 'quiet');
  assert.equal(calls.archiveOnce.length, 1);
});

test('disabled or unconfigured lanes stay quiet without consuming a slot', async t => {
  const { store } = fixture(t);
  const scheduler = new CompanionScheduler(store, { reflect: async () => ({ status: 'quiet' }) }, {
    lanes: { archive: { enabled: false } }
  });
  const result = await scheduler.runDue(AT);
  assert.equal(lane(result, 'archive').reason, 'disabled');
  assert.equal(lane(result, 'extract').status, 'unconfigured');
  assert.equal(lane(result, 'proactive').status, 'unconfigured');
  assert.equal(lane(result, 'reflect').status, 'succeeded');
  assert.equal(store.load().attempts.length, 1);
});

test('backward clock slots cannot replay earlier host work', async t => {
  const { scheduler, calls } = fixture(t, {}, onlyExtract);
  await scheduler.runDue(AT);
  assert.equal(lane(await scheduler.runDue(plus(-15 * 60000)), 'extract').reason, 'past_slot');
  assert.equal(calls.extractOnce.length, 1);
});

test('CAS rejects stale writes and the store never steals a live filesystem lock', t => {
  const { store, directory } = fixture(t);
  const first = store.load(); store.commit(0, { ...first, revision: 1 });
  assert.throws(() => store.commit(0, { ...first, revision: 1 }), /STORE_CONFLICT/);
  const lock = path.join(directory, '.scheduler.lock'); fs.writeFileSync(lock, '');
  assert.throws(() => store.load(), /STORE_LOCKED/); fs.unlinkSync(lock);
});

test('structured failures and MIND commitment reasons remain visible in receipts', async t => {
  const { scheduler, store } = fixture(t, {
    extractOnce: async () => ({ status: 'failed', error: 'Synthetic detail is not persisted.' }),
    reflect: async () => ({ committed: false, reason: 'not_due' }),
    proactiveTick: async () => ({ status: 'unconfigured' })
  });
  const result = await scheduler.runDue(AT);
  assert.equal(lane(result, 'extract').status, 'failed');
  assert.equal(lane(result, 'extract').outcomeCode, 'failed');
  assert.equal(lane(result, 'reflect').status, 'succeeded');
  assert.equal(lane(result, 'reflect').outcomeCode, 'not_due');
  assert.equal(lane(result, 'proactive').outcomeCode, 'unconfigured');
  assert.equal(JSON.stringify(store.load()).includes('Synthetic detail'), false);
  const committed = new CompanionScheduler(store, { reflect: async () => ({ committed: true }) });
  assert.equal(lane(await committed.runDue(plus(3600000)), 'reflect').outcomeCode, 'COMMITTED');
});

test('bounded receipt compaction retains watermarks so pruned slots never run again', async t => {
  const { scheduler, store, calls } = fixture(t, {}, { ...onlyExtract, maxReceipts: 2 });
  await scheduler.runDue(AT);
  await scheduler.runDue(plus(15 * 60000));
  await scheduler.runDue(plus(30 * 60000));
  assert.equal(store.load().attempts.length, 2);
  assert.equal(lane(await scheduler.runDue(AT), 'extract').reason, 'past_slot');
  assert.equal(calls.extractOnce.length, 3);
});

test('actual runtime integrates all four scheduled lanes with only synthetic data and transport', async t => {
  const directory = fs.mkdtempSync(path.join(os.tmpdir(), 'schedule-runtime-test-'));
  t.after(() => {
    const resolved = path.resolve(directory), root = path.resolve(os.tmpdir());
    assert.ok(resolved.startsWith(root + path.sep) && path.basename(resolved).startsWith('schedule-runtime-test-'));
    fs.rmSync(resolved, { recursive: true, force: true });
  });
  const deliveries = [];
  const runtime = new CompanionRuntime({ directory, clock: () => T,
    host: syntheticHost({ onDeliver: request => deliveries.push(request) }) }).initialize();
  for (const event of EVENTS) runtime.recordEvent(event);
  await runtime.extractOnce(T); await runtime.archiveOnce(T); await runtime.reflect(T);
  const evidenceRevision = runtime.mindStore.load().evidenceRevision;
  const store = new FileScheduleStore(path.join(directory, 'scheduler')); store.initialize();
  const scheduler = new CompanionScheduler(store, runtime);
  const result = await scheduler.runDue(later(T, 2));
  assert.equal(result.results.length, 4);
  assert.equal(lane(result, 'extract').status, 'succeeded');
  assert.equal(lane(result, 'archive').status, 'succeeded');
  assert.equal(lane(result, 'reflect').outcomeCode, 'COMMITTED');
  assert.equal(lane(result, 'proactive').outcomeCode, 'sent');
  assert.equal(runtime.mindStore.load().evidenceRevision, evidenceRevision);
  assert.equal(deliveries.length, 1);
  const repeated = await scheduler.runDue(later(T, 2));
  assert.ok(repeated.results.every(row => row.status === 'quiet'));
  assert.equal(deliveries.length, 1); assert.equal(store.load().attempts.length, 4);
});

test('fresh source events flow through the real scheduler without a preseeded memory cycle', async t => {
  const directory = fs.mkdtempSync(path.join(os.tmpdir(), 'schedule-fresh-runtime-'));
  t.after(() => {
    const resolved = path.resolve(directory), root = path.resolve(os.tmpdir());
    assert.ok(resolved.startsWith(root + path.sep) && path.basename(resolved).startsWith('schedule-fresh-runtime-'));
    fs.rmSync(resolved, { recursive: true, force: true });
  });
  const order = [], host = syntheticHost(), deliveries = [];
  for (const name of ['extract', 'archive', 'reflect']) {
    const callback = host[name]; host[name] = (...args) => { order.push(name); return callback(...args); };
  }
  host.deliver = request => { order.push('deliver'); deliveries.push(request); return { status: 'sent', deliveryId: 'synthetic-fresh-receipt', idempotencyKey: request.idempotencyKey }; };
  const runtime = new CompanionRuntime({ directory, clock: () => T, host }).initialize();
  for (const event of EVENTS) runtime.recordEvent(event);
  const store = new FileScheduleStore(path.join(directory, 'scheduler')); store.initialize();
  const scheduler = new CompanionScheduler(store, runtime), result = await scheduler.runDue(T);
  assert.equal(lane(result, 'archive').outcomeCode, 'complete');
  assert.equal(lane(result, 'reflect').outcomeCode, 'COMMITTED');
  assert.equal(lane(result, 'proactive').outcomeCode, 'sent');
  assert.deepEqual(order, ['extract', 'archive', 'reflect', 'deliver']);
  assert.equal(runtime.mindStore.load().audit.filter(row => row.type === 'reflection_started').length, 1);
  assert.equal(runtime.context().mind.focuses.length, 1); assert.equal(deliveries.length, 1);
  assert.ok((await scheduler.runDue(T)).results.every(row => row.status === 'quiet'));
  assert.equal(deliveries.length, 1);
});

for (const [laneName, callbackName] of [['extract', 'extract'], ['archive', 'archive'], ['reflect', 'reflect'], ['proactive', 'compose']]) {
  test(`scheduler cancellation reaches the actual ${laneName} host and rejects its late result`, async t => {
    const directory = fs.mkdtempSync(path.join(os.tmpdir(), 'schedule-abort-runtime-'));
    t.after(() => {
      const resolved = path.resolve(directory), root = path.resolve(os.tmpdir());
      assert.ok(resolved.startsWith(root + path.sep) && path.basename(resolved).startsWith('schedule-abort-runtime-'));
      fs.rmSync(resolved, { recursive: true, force: true });
    });
    let finish, receivedSignal, delivered = 0, callbackCalls = 0;
    const host = syntheticHost({ onDeliver: () => { delivered++; } });
    const runtime = new CompanionRuntime({ directory, clock: () => T, host }).initialize();
    EVENTS.forEach(event => runtime.recordEvent(event));
    if (laneName === 'proactive') await runtime.reflect(T);
    const original = host[callbackName];
    host[callbackName] = (...args) => {
      callbackCalls++; receivedSignal = ['extract', 'archive'].includes(callbackName) ? args[0].signal : args[1];
      return new Promise(resolve => { finish = () => resolve(original(...args)); });
    };
    const policy = { jobTimeoutMs: 20, leaseMs: 1000, lanes: Object.fromEntries(
      ['extract', 'archive', 'reflect', 'proactive'].map(name => [name, { enabled: name === laneName }])) };
    const store = new FileScheduleStore(path.join(directory, 'scheduler')); store.initialize();
    const result = await new CompanionScheduler(store, runtime, policy).runDue(T);
    assert.equal(lane(result, laneName).status, 'timed_out');
    assert.equal(callbackCalls, 1); assert.equal(receivedSignal.aborted, true);
    finish(); await new Promise(resolve => setTimeout(resolve, 25));
    if (laneName === 'extract') {
      const state = runtime.memoryStore.load(); assert.equal(state.extraction.cursor, 0); assert.deepEqual(state.candidates, []);
      assert.equal(state.extraction.batches[0].status, 'failed');
    } else if (laneName === 'archive') {
      const state = runtime.memoryStore.load(); assert.equal(state.archive.cursor, 0); assert.deepEqual(state.memories, []);
      assert.equal(state.archive.batches[0].status, 'failed');
    } else if (laneName === 'reflect') {
      assert.equal(runtime.mindStore.load().mind.revision, 0); assert.deepEqual(runtime.context().mind.focuses, []);
    } else {
      assert.equal(runtime.proactiveStore.load().outbox[0].status, 'expired'); assert.equal(delivered, 0);
    }
  });
}

test('scheduler cancellation reaches optional interest development before any late interest or MIND writeback', async t => {
  const directory = fs.mkdtempSync(path.join(os.tmpdir(), 'schedule-abort-interest-'));
  t.after(() => {
    const resolved = path.resolve(directory), root = path.resolve(os.tmpdir());
    assert.ok(resolved.startsWith(root + path.sep) && path.basename(resolved).startsWith('schedule-abort-interest-'));
    fs.rmSync(resolved, { recursive: true, force: true });
  });
  let finish, receivedSignal, reflections = 0;
  const host = syntheticHost({ onReflect: () => { reflections++; } });
  host.developInterests = (context, signal) => {
    receivedSignal = signal;
    return new Promise(resolve => { finish = () => resolve({ baseRevision: context.baseRevision, evidenceRevision: context.evidenceRevision,
      reason: 'Synthetic late interest update.', interests: [], nextReviewAt: later(context.at, 6) }); });
  };
  const runtime = new CompanionRuntime({ directory, clock: () => T, host, config: { modules: { interests: true } } }).initialize();
  EVENTS.forEach(event => runtime.recordEvent(event));
  const store = new FileScheduleStore(path.join(directory, 'scheduler')); store.initialize();
  const scheduler = new CompanionScheduler(store, runtime, { jobTimeoutMs: 20, leaseMs: 1000,
    lanes: { extract: { enabled: false }, archive: { enabled: false }, proactive: { enabled: false } } });
  assert.equal(lane(await scheduler.runDue(T), 'reflect').status, 'timed_out');
  assert.equal(receivedSignal.aborted, true);
  finish(); await new Promise(resolve => setTimeout(resolve, 25));
  assert.equal(runtime.interestStore.load().evaluatedAt, null);
  assert.equal(runtime.interestStore.load().audit.filter(row => row.type === 'development_committed').length, 0);
  assert.equal(runtime.mindStore.load().mind.revision, 0); assert.equal(reflections, 0);
});

test('scheduler cancellation during actual transport preserves unknown and never resends its late receipt', async t => {
  const directory = fs.mkdtempSync(path.join(os.tmpdir(), 'schedule-abort-transport-'));
  t.after(() => {
    const resolved = path.resolve(directory), root = path.resolve(os.tmpdir());
    assert.ok(resolved.startsWith(root + path.sep) && path.basename(resolved).startsWith('schedule-abort-transport-'));
    fs.rmSync(resolved, { recursive: true, force: true });
  });
  let finish, receivedSignal, sends = 0;
  const host = syntheticHost(); host.lookupDelivery = undefined;
  host.deliver = (request, signal) => {
    sends++; receivedSignal = signal;
    return new Promise(resolve => { finish = () => resolve({ status: 'sent', deliveryId: 'synthetic-late-receipt', idempotencyKey: request.idempotencyKey }); });
  };
  const runtime = new CompanionRuntime({ directory, clock: () => T, host }).initialize();
  EVENTS.forEach(event => runtime.recordEvent(event)); await runtime.reflect(T);
  const store = new FileScheduleStore(path.join(directory, 'scheduler')); store.initialize();
  const scheduler = new CompanionScheduler(store, runtime, { jobTimeoutMs: 20, leaseMs: 1000,
    lanes: { extract: { enabled: false }, archive: { enabled: false }, reflect: { enabled: false } } });
  assert.equal(lane(await scheduler.runDue(T), 'proactive').status, 'timed_out');
  assert.equal(receivedSignal.aborted, true);
  finish(); await new Promise(resolve => setTimeout(resolve, 25));
  assert.equal(runtime.proactiveStore.load().outbox[0].status, 'unknown');
  assert.equal((await runtime.proactiveTick(later(T, 1))).status, 'unknown'); assert.equal(sends, 1);
});
