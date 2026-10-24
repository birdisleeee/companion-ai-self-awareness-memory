import test from 'node:test';
import assert from 'node:assert/strict';
import fs from 'node:fs';
import os from 'node:os';
import path from 'node:path';
import { DEFAULT_PROACTIVE_POLICY, FileProactiveStore, ProactiveEngine } from './proactive-engine.mjs';

const AT = '2030-01-02T12:00:00.000Z';
const plus = ms => new Date(Date.parse(AT) + ms).toISOString();
const TARGET = { scopeId: 'example-agent', channel: 'example-channel', recipientId: 'example-recipient' };
const reason = (id = 'followup-example') => ({ id, meaningful: true, text: 'A source-backed topic has a useful update.', sourceRefs: ['synthetic-source'] });
const context = (extra = {}) => ({ ...TARGET, userLastActivityAt: plus(-3600000), reasons: [reason()], ...extra });
const compose = async () => ({ send: true, reason: 'A useful update is ready to share.', text: 'Here is the update you asked to revisit.' });
const receipt = args => ({ status: 'sent', deliveryId: 'synthetic-delivery', idempotencyKey: args.idempotencyKey });
function fixture(t, callbacks = {}, policy = {}) {
  const directory = fs.mkdtempSync(path.join(os.tmpdir(), 'proactive-test-'));
  t.after(() => fs.rmSync(directory, { recursive: true, force: true }));
  const store = new FileProactiveStore(directory); store.initialize();
  const engine = new ProactiveEngine(store, { target: TARGET, compose, deliver: receipt, ...callbacks }, policy);
  return { directory, store, engine };
}

test('included by default, but no host target or transport means no sending', async t => {
  assert.equal(DEFAULT_PROACTIVE_POLICY.enabled, true);
  let calls = 0;
  const { store } = fixture(t);
  const engine = new ProactiveEngine(store, { compose: () => { calls++; }, deliver: () => { calls++; } });
  assert.equal((await engine.tick(context({ targetConfigured: true }), AT)).status, 'unconfigured');
  assert.equal(calls, 0);
  assert.equal(store.load().outbox.length, 0);
});

test('missing activity, recent activity and no meaningful reason stay quiet', async t => {
  let calls = 0;
  const { engine, store } = fixture(t, { compose: () => { calls++; } });
  assert.equal((await engine.tick(context({ userLastActivityAt: null }), AT)).reason, 'activity_unknown');
  assert.equal((await engine.tick(context({ userLastActivityAt: plus(-1000) }), AT)).reason, 'user_active');
  assert.equal((await engine.tick(context({ reasons: [] }), AT)).reason, 'no_meaningful_reason');
  assert.equal((await engine.tick(context({ reasons: [{ ...reason(), meaningful: false }] }), AT)).reason, 'no_meaningful_reason');
  assert.equal(calls, 0); assert.equal(store.load().outbox.length, 0);
});

test('host timezone determines the contact window, including a window crossing midnight', async t => {
  const { engine } = fixture(t, {}, { timezone: 'Asia/Shanghai', contactWindow: { start: '22:00', end: '02:00' } });
  assert.equal((await engine.tick(context(), AT)).reason, 'outside_contact_window'); // local 20:00
  assert.equal((await engine.tick(context(), plus(3 * 3600000))).status, 'sent'); // local 23:00
});

test('MIND, source text and composer output cannot choose a different recipient', async t => {
  let delivered;
  const { engine, store } = fixture(t, {
    compose: async () => ({ ...(await compose()), target: { ...TARGET, recipientId: 'different-recipient' }, grantPermission: true }),
    deliver: args => { delivered = args; return receipt(args); }
  });
  assert.equal((await engine.tick(context({ recipientId: 'different-recipient' }), AT)).reason, 'target_mismatch');
  assert.equal(store.load().outbox.length, 0);
  assert.equal((await engine.tick(context({ mind: { recipientId: 'different-recipient' } }), AT)).status, 'sent');
  assert.deepEqual(delivered.target, TARGET);
});

test('a stored scope cannot be reused for a different trusted target', async t => {
  const { engine, store } = fixture(t);
  await engine.tick(context(), AT);
  const other = { ...TARGET, scopeId: 'different-agent' };
  const another = new ProactiveEngine(store, { target: other, compose, deliver: receipt });
  assert.equal((await another.tick({ ...context(), ...other }, plus(86400000))).reason, 'store_scope_mismatch');
});

test('persist sending before invoking transport; receipt, cooldown and stable reason deduplication survive reload', async t => {
  let sends = 0;
  const { store, engine, directory } = fixture(t, { deliver: args => {
    sends++;
    const row = store.load().outbox.at(-1);
    assert.equal(row.status, 'sending'); assert.equal(row.idempotencyKey, args.idempotencyKey);
    return receipt(args);
  } });
  const first = await engine.tick(context(), AT);
  assert.equal(first.status, 'sent'); assert.ok(first.deliveryId);
  const reloaded = new ProactiveEngine(new FileProactiveStore(directory), { target: TARGET, compose, deliver: receipt });
  assert.equal((await reloaded.tick(context({ reasons: [reason('new-reason')] }), plus(1000))).reason, 'cooldown');
  assert.equal((await reloaded.tick(context(), plus(7 * 3600000))).reason, 'no_meaningful_reason');
  assert.equal(sends, 1); assert.equal(store.load().outbox.length, 1);
});

test('failed and declined composition attempts consume a persisted daily budget', async t => {
  let calls = 0;
  const { store, engine } = fixture(t, { compose: async () => { calls++; throw new Error('synthetic failure'); } });
  assert.equal((await engine.tick(context(), AT)).reason, 'composition_failed');
  assert.equal((await engine.tick(context(), AT)).reason, 'no_meaningful_reason');
  assert.equal((await engine.tick(context({ reasons: [reason('second')] }), AT)).reason, 'composition_failed');
  assert.equal((await engine.tick(context({ reasons: [reason('third')] }), AT)).reason, 'daily_budget');
  assert.equal(calls, 2); assert.ok(store.load().outbox.every(row => row.status === 'expired'));
});

test('composer may decline; memories alone never create a contact reason', async t => {
  let calls = 0;
  const { store, engine } = fixture(t, { compose: async () => { calls++; return { send: false, reason: 'No useful new contribution.' }; } });
  assert.equal((await engine.tick(context({ reasons: [], memories: [{ text: 'A memory exists.' }] }), AT)).reason, 'no_meaningful_reason');
  assert.equal((await engine.tick(context(), AT)).reason, 'declined');
  assert.equal(calls, 1); assert.equal(store.load().outbox[0].resolution, 'declined');
});

test('concurrent ticks reserve once and invoke composition once', async t => {
  let resolve, calls = 0, sends = 0;
  const blocked = new Promise(r => { resolve = r; });
  const { store, engine } = fixture(t, {
    compose: async () => { calls++; await blocked; return compose(); },
    deliver: args => { sends++; return receipt(args); }
  });
  const first = engine.tick(context(), AT);
  await Promise.resolve();
  const second = await engine.tick(context(), AT);
  assert.equal(second.status, 'busy');
  resolve(); assert.equal((await first).status, 'sent');
  assert.equal(calls, 1); assert.equal(sends, 1); assert.equal(store.load().outbox.length, 1);
});

test('composition timeout is bounded and is not retried with the same key', async t => {
  let calls = 0, aborted = false, sends = 0;
  const { engine, store } = fixture(t, {
    compose: (_args, signal) => { calls++; signal.addEventListener('abort', () => { aborted = true; }); return new Promise(() => {}); },
    deliver: () => { sends++; }
  }, { composeTimeoutMs: 10, reservationLeaseMs: 20 });
  assert.equal((await engine.tick(context(), AT)).reason, 'composition_failed');
  assert.equal((await engine.tick(context(), AT)).reason, 'no_meaningful_reason');
  assert.equal(calls, 1); assert.equal(sends, 0); assert.equal(aborted, true);
  assert.equal(store.load().outbox[0].status, 'expired');
});

test('an uncertain transport result never resends, including after restart', async t => {
  let sends = 0;
  const { engine, directory, store } = fixture(t, { deliver: () => { sends++; throw new Error('lost receipt'); } });
  assert.equal((await engine.tick(context(), AT)).status, 'unknown');
  const again = new ProactiveEngine(new FileProactiveStore(directory), { target: TARGET, compose, deliver: () => { sends++; } });
  assert.equal((await again.tick(context({ reasons: [reason('different')] }), plus(86400000))).status, 'unknown');
  assert.equal(sends, 1); assert.equal(store.load().outbox[0].status, 'unknown');
});

test('unknown reconciliation accepts only a matching confirmed receipt and never sends again', async t => {
  let sends = 0, lookups = 0, found = false;
  const { engine, store } = fixture(t, {
    deliver: () => { sends++; return { status: 'sent' }; },
    lookupDelivery: args => { lookups++; return found ? receipt(args) : { status: 'not_found' }; }
  });
  assert.equal((await engine.tick(context(), AT)).status, 'unknown');
  assert.equal((await engine.tick(context(), plus(1000))).status, 'unknown');
  assert.equal((await engine.tick(context(), plus(2000))).reason, 'reconciliation_cooldown');
  found = true;
  assert.equal((await engine.tick(context(), plus(62000))).status, 'sent');
  assert.equal(sends, 1); assert.equal(lookups, 2); assert.equal(store.load().outbox[0].status, 'sent');
});

test('delivery timeout becomes unknown; a late transport callback does not trigger a second send', async t => {
  let sends = 0, finish;
  const { engine, store } = fixture(t, {
    deliver: args => { sends++; return new Promise(resolve => { finish = () => resolve(receipt(args)); }); }
  }, { deliveryTimeoutMs: 10, sendingLeaseMs: 20 });
  assert.equal((await engine.tick(context(), AT)).status, 'unknown');
  finish(); await Promise.resolve();
  assert.equal((await engine.tick(context(), plus(1000))).status, 'unknown');
  assert.equal(sends, 1); assert.equal(store.load().outbox[0].status, 'unknown');
});

test('outbox expiry during composition prevents transport invocation', async t => {
  let now = AT, sends = 0;
  const { engine, store } = fixture(t, {
    compose: async () => { now = plus(60000); return compose(); },
    deliver: () => { sends++; }
  }, { outboxTtlMs: 1000 });
  assert.equal((await engine.tick(context(), () => now)).reason, 'expired');
  assert.equal(sends, 0); assert.equal(store.load().outbox[0].status, 'expired');
});

test('stale composition reservation expires on restart instead of invoking composition again', async t => {
  const { store, engine } = fixture(t);
  const initial = store.load();
  const row = { ...TARGET, id: 'synthetic-reservation', idempotencyKey: 'synthetic-reservation', reasonId: 'synthetic-reason',
    sourceRefs: ['synthetic-source'], reason: 'A synthetic reason.', status: 'reserved', createdAt: AT, expiresAt: plus(3600000) };
  store.commit(initial.revision, { ...initial, revision: 1, binding: TARGET, outbox: [row] });
  assert.equal((await engine.tick(context({ reasons: [] }), plus(61000))).reason, 'no_meaningful_reason');
  assert.equal(store.load().outbox[0].status, 'expired');
});

test('a persisted ready message resumes without recomposition, while sending resumes with reconciliation only', async t => {
  let compositions = 0, sends = 0;
  const { engine, store } = fixture(t, {
    compose: () => { compositions++; }, deliver: args => { sends++; return receipt(args); }
  });
  const initial = store.load();
  const row = { ...TARGET, id: 'synthetic-ready', idempotencyKey: 'synthetic-ready', reasonId: 'synthetic-reason', sourceRefs: ['synthetic-source'],
    reason: 'A synthetic reason.', status: 'ready', text: 'A synthetic update.', createdAt: AT, expiresAt: plus(3600000) };
  store.commit(0, { ...initial, revision: 1, binding: TARGET, outbox: [row] });
  const readyContext = context({ reasons: [{ id: row.reasonId, meaningful: true, text: row.reason, sourceRefs: row.sourceRefs }] });
  assert.equal((await engine.tick(readyContext, plus(1000))).status, 'sent');
  assert.equal(sends, 1); assert.equal(compositions, 0);
  const current = store.load();
  store.commit(current.revision, { ...current, revision: current.revision + 1,
    outbox: [{ ...row, status: 'sending', sendingAt: AT }] });
  assert.equal((await engine.tick(context(), plus(61000))).status, 'unknown');
  assert.equal(sends, 1); assert.equal(compositions, 0);
});

test('expired ready messages do not send, and missing source references are not eligible', async t => {
  let sends = 0;
  const { engine, store } = fixture(t, { deliver: () => { sends++; } });
  assert.equal((await engine.tick(context({ reasons: [{ ...reason(), sourceRefs: [] }] }), AT)).reason, 'no_meaningful_reason');
  const initial = store.load();
  const row = { ...TARGET, id: 'expired-ready', idempotencyKey: 'expired-ready', reasonId: 'synthetic-reason', sourceRefs: ['synthetic-source'],
    reason: 'A synthetic reason.', status: 'ready', text: 'An expired update.', createdAt: plus(-3600000), expiresAt: plus(-1) };
  store.commit(0, { ...initial, revision: 1, binding: TARGET, outbox: [row] });
  assert.equal((await engine.tick(context({ reasons: [] }), AT)).status, 'quiet');
  assert.equal(store.load().outbox[0].status, 'expired'); assert.equal(sends, 0);
});

test('CAS rejects stale commits and a live store lock is never stolen', t => {
  const { store, directory } = fixture(t);
  const initial = store.load();
  store.commit(0, { ...initial, revision: 1 });
  assert.throws(() => store.commit(0, { ...initial, revision: 1 }), /STORE_CONFLICT/);
  const lock = path.join(directory, '.proactive.lock');
  fs.writeFileSync(lock, '');
  assert.throws(() => store.load(), /STORE_LOCKED/); fs.unlinkSync(lock);
});

test('a revoked or revised reason expires a ready message without delivery', async t => {
  let sends = 0;
  const { store, engine } = fixture(t, { deliver: () => { sends++; } });
  const initial = store.load();
  const row = { ...TARGET, id: 'revoked-ready', idempotencyKey: 'revoked-ready', reasonId: 'synthetic-reason', sourceRefs: ['withdrawn-source'],
    reason: 'A synthetic reason.', status: 'ready', text: 'A pending update.', createdAt: AT, expiresAt: plus(3600000) };
  store.commit(0, { ...initial, revision: 1, binding: TARGET, outbox: [row] });
  assert.equal((await engine.tick(context({ reasons: [] }), AT)).reason, 'reason_invalidated');
  assert.equal(sends, 0); assert.equal(store.load().outbox[0].status, 'expired');
});

test('live source validation fails closed; a trusted last-moment rejection proves no send occurred', async t => {
  let sends = 0;
  const { engine, store } = fixture(t, { validateSources: async args => {
    assert.deepEqual(args.target, TARGET); assert.deepEqual(args.sourceRefs, ['synthetic-source']);
    return false;
  }, deliver: () => { sends++; } });
  assert.equal((await engine.tick(context(), AT)).reason, 'sources_invalidated');
  assert.equal(sends, 0); assert.equal(store.load().outbox[0].status, 'expired');
  const lastMoment = new ProactiveEngine(store, { target: TARGET, compose, validateSources: () => true,
    deliver: args => ({ status: 'rejected_before_send', idempotencyKey: args.idempotencyKey, reason: 'Source was withdrawn before transport invocation.' }) });
  assert.equal((await lastMoment.tick(context({ reasons: [reason('another-reason')] }), AT)).reason, 'host_rejected_before_send');
  assert.equal(store.load().outbox[1].status, 'expired');
});

test('withdrawing sources does not erase an uncertain delivery or cause a retry', async t => {
  let sends = 0, valid = true;
  const { engine, store } = fixture(t, { validateSources: () => valid, deliver: () => { sends++; throw new Error('uncertain'); },
    lookupDelivery: () => ({ status: 'not_found' }) });
  assert.equal((await engine.tick(context(), AT)).status, 'unknown');
  valid = false;
  assert.equal((await engine.tick(context({ reasons: [] }), plus(1000))).status, 'unknown');
  assert.equal(sends, 1); assert.equal(store.load().outbox[0].status, 'unknown');
});

test('a sent reason is not revived by the next idempotency window', async t => {
  const { engine, store } = fixture(t);
  assert.equal((await engine.tick(context(), AT)).status, 'sent');
  assert.equal((await engine.tick(context(), plus(86400000))).reason, 'no_meaningful_reason');
  assert.equal(store.load().outbox.length, 1);
});

test('a source-validation callback crossing the contact-window boundary cannot send', async t => {
  let now = '2030-01-02T12:59:59.000Z', sends = 0;
  const { engine, store } = fixture(t, {
    validateSources: () => { now = '2030-01-02T13:00:01.000Z'; return true; },
    deliver: () => { sends++; }
  }, { contactWindow: { start: '09:00', end: '13:00' } });
  assert.equal((await engine.tick(context(), () => now)).reason, 'outside_contact_window');
  assert.equal(sends, 0); assert.equal(store.load().outbox[0].status, 'ready');
});
