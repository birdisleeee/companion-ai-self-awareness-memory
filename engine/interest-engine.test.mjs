import test from 'node:test';
import assert from 'node:assert/strict';
import fs from 'node:fs';
import os from 'node:os';
import path from 'node:path';
import { DEFAULT_INTEREST_POLICY, FileInterestStore, InterestEngine } from './interest-engine.mjs';

const T = '2030-01-02T12:00:00.000Z', scope = 'synthetic-agent';
const later = (hours, at = T) => new Date(Date.parse(at) + hours * 3600000).toISOString();
const event = (id = 'event-1') => ({ id, scope, kind: 'event', text: 'Fictional comparison of two paper-folding methods.', at: T, sourceRefs: [], active: true, role: 'assistant' });
const context = (rows = [event()], revision = 1) => ({ scope, evidenceRevision: revision, evidence: rows, evidenceSources: rows.map(row => ({ id: row.id, role: row.role ?? 'assistant' })) });
const draft = (input, patch = {}) => ({ baseRevision: input.baseRevision, evidenceRevision: input.evidenceRevision,
  reason: 'A voluntary, source-supported direction is worth revisiting.', interests: [{
    id: 'paper-folding', topic: 'Comparing paper-folding methods', why: 'I would like to understand their different results.',
    sourceRefs: [input.evidence[0].id], activityIds: [], discoveryIds: [], status: 'emerging',
    nextStep: { kind: 'compare', note: 'Compare the existing observations.' }, nextReviewAt: later(6, input.at)
  }], nextReviewAt: later(6, input.at), ...patch });
const discovery = (id = 'discovery-1') => ({ id, scope, sourceRefs: ['event-1'], observation: 'Two outcomes differ.',
  newToMe: 'The second fold leaves a different edge.', reflection: 'That difference is worth understanding.', nextQuestion: 'Which fold caused it?' });
const activity = (id = 'activity-1', patch = {}) => ({ id, scope, sourceRefs: ['event-1'], kind: 'comparison',
  summary: 'The host reported comparing two fictional examples.', reflection: 'The original observations can be revisited.',
  nextStep: { kind: 'read', note: 'Intend to read related material through the existing host.' }, artifacts: [], ...patch });
function fixture(t, callback = draft, policy = {}) {
  const directory = fs.mkdtempSync(path.join(os.tmpdir(), 'interest-test-'));
  t.after(() => {
    const resolved = path.resolve(directory), root = path.resolve(os.tmpdir());
    assert.ok(resolved.startsWith(root + path.sep) && path.basename(resolved).startsWith('interest-test-'));
    fs.rmSync(resolved, { recursive: true, force: true });
  });
  const store = new FileInterestStore(directory, { scope }); store.initialize(T);
  return { directory, store, engine: new InterestEngine(store, { developInterests: callback }, { enabled: true, ...policy }) };
}

test('interest development is disabled by default and initial state is empty', async t => {
  const { store } = fixture(t);
  let calls = 0;
  const engine = new InterestEngine(store, { developInterests: () => { calls++; } });
  assert.equal(DEFAULT_INTEREST_POLICY.enabled, false);
  assert.deepEqual(await engine.develop(context(), T), { committed: false, reason: 'disabled' });
  assert.equal(calls, 0); assert.equal(store.load().evidenceRevision, -1); assert.deepEqual(engine.context().interests, []);
});

test('discoveries and real host activity receipts can precede any interest card or project', t => {
  const { engine, store } = fixture(t);
  assert.equal(engine.recordDiscovery(discovery(), context(), T).recorded, true);
  const output = engine.recordActivity(activity('activity-1', { artifacts: [{ id: 'fictional-artifact', sha256: 'a'.repeat(64) }] }), context(), T);
  assert.equal(output.verification, 'sources_reported');
  assert.equal(engine.context().interests.length, 0);
  assert.equal(store.load().discoveries[0].newToMe, discovery().newToMe);
  assert.equal(store.load().activities[0].verification, 'sources_reported');
  assert.equal(engine.recordDiscovery(discovery(), context(), T).reason, 'duplicate');
  assert.throws(() => engine.recordDiscovery({ ...discovery(), observation: 'Different content.' }, context(), T), /RECORD_ID_CONFLICT/);
});

test('scope, source lineage and allowed internal intentions are checked', async t => {
  const { engine } = fixture(t);
  assert.throws(() => engine.recordDiscovery({ ...discovery(), scope: 'other-agent' }, context(), T), /INVALID_RECORD_SCOPE/);
  assert.throws(() => engine.recordActivity(activity('bad', { sourceRefs: ['nonexistent'] }), context(), T), /INVALID_SOURCE/);
  assert.throws(() => engine.recordActivity(activity('bad', { nextStep: { kind: 'execute', note: 'Run external work.' } }), context(), T), /INVALID_INTERNAL_NEXT_STEP/);
  await assert.rejects(engine.develop(context([{ ...event(), scope: 'other-agent' }]), T), /INVALID_EVIDENCE/);
});

test('a valid source-supported full state writes back with before/after rationale', async t => {
  const { engine, store, directory } = fixture(t);
  assert.equal((await engine.develop(context(), T)).committed, true);
  const state = store.load(), audit = state.audit.find(row => row.type === 'development_committed');
  assert.equal(state.interests.length, 1); assert.equal(audit.before.length, 0); assert.equal(audit.after.length, 1);
  assert.ok(audit.reason); assert.match(fs.readFileSync(path.join(directory, 'interest-state.md'), 'utf8'), /paper-folding/);
  assert.equal(engine.context().summary, 'Comparing paper-folding methods');
});

test('no new message is needed for due voluntary review, dormancy or unchanged backoff', async t => {
  let calls = 0;
  const { engine, store } = fixture(t, input => { calls++; return draft(input); });
  await engine.develop(context(), T);
  const evidenceRevision = store.load().evidenceRevision;
  assert.equal((await engine.develop(context(), later(7))).committed, true);
  assert.equal(store.load().evidenceRevision, evidenceRevision); assert.equal(calls, 2);
  assert.equal(store.load().unchangedCycles, 1);
  assert.ok(Date.parse(store.load().nextReviewAt) >= Date.parse(later(19)));
  assert.equal((await engine.develop(context(), later(14))).reason, 'not_due');
});

test('a subject may voluntarily park an interest without any score or user-activity inference', async t => {
  const { engine, store } = fixture(t, input => {
    const result = draft(input); result.interests[0].status = 'dormant'; result.interests[0].nextStep = { kind: 'wait', note: 'Wait for material I genuinely want to revisit.' }; return result;
  });
  await engine.develop(context(), T);
  assert.equal(store.load().interests[0].status, 'dormant');
  assert.equal(JSON.stringify(store.load()).includes('score'), false);
});

test('rolling attempt budget and cooldown include invalid and failed development', async t => {
  let calls = 0;
  const { engine } = fixture(t, () => { calls++; throw new Error('Synthetic callback failure.'); });
  assert.equal((await engine.develop(context(), T)).reason, 'DEVELOPMENT_FAILED');
  assert.equal((await engine.develop(context(), later(1))).reason, 'cooldown');
  assert.equal((await engine.develop(context(), later(7))).reason, 'DEVELOPMENT_FAILED');
  assert.equal((await engine.develop(context(), later(14))).reason, 'budget'); assert.equal(calls, 2);
});

test('concurrent development ticks reserve only one callback', async t => {
  let release, calls = 0;
  const waiting = new Promise(resolve => { release = resolve; });
  const { engine } = fixture(t, async input => { calls++; await waiting; return draft(input); });
  const first = engine.develop(context(), T); await Promise.resolve();
  assert.equal((await engine.develop(context(), T)).reason, 'cooldown');
  release(); assert.equal((await first).committed, true); assert.equal(calls, 1);
});

test('source changes during generation reject the stale draft', async t => {
  let engine;
  const result = fixture(t, input => { engine.syncEvidence(context([event(), event('event-2')], 2), T); return draft(input); });
  engine = result.engine;
  assert.equal((await engine.develop(context(), T)).reason, 'STALE_DEVELOPMENT');
  assert.equal(result.store.load().interests.length, 0);
});

test('source withdrawal invalidates derived memories, activity continuations and interest views', async t => {
  const memory = { ...event('memory-1'), kind: 'memory', sourceRefs: ['event-1'], text: 'A derived fictional memory.' };
  const evidence = context([event(), memory]);
  const { engine, directory } = fixture(t, input => {
    const result = draft(input); result.interests[0].sourceRefs = ['event-1', 'memory-1']; result.interests[0].activityIds = ['activity-2']; result.interests[0].discoveryIds = ['discovery-1']; return result;
  });
  engine.recordDiscovery(discovery(), evidence, T);
  engine.recordActivity(activity(), evidence, T);
  engine.recordActivity(activity('activity-2', { previousActivityId: 'activity-1', sourceRefs: ['memory-1'] }), evidence, T);
  assert.equal((await engine.develop(evidence, T)).committed, true);
  engine.syncEvidence(context([{ ...event(), active: false }, memory], 2), later(1));
  assert.equal(engine.context().interests.length, 0); assert.equal(engine.context().activities.length, 0);
  assert.equal(engine.context().discoveries.length, 0); assert.equal(engine.context().summary, '');
  assert.equal(fs.readFileSync(path.join(directory, 'interest-state.md'), 'utf8').includes('Comparing paper-folding'), false);
});

test('closed interests cannot reopen under the same ID without new source evidence', async t => {
  let close = true;
  const { store, engine } = fixture(t, input => { const result = draft(input); result.interests[0].status = close ? 'closed' : 'active'; return result; });
  await engine.develop(context(), T); close = false;
  // An unrelated added event makes the snapshot dirty, but the draft still cites the old source.
  assert.equal((await engine.develop(context([event(), event('event-2')], 2), later(7))).reason, 'CLOSED_INTEREST_NEEDS_NEW_SOURCE');
  assert.equal(store.load().interests[0].status, 'closed');
});

test('context selection preserves required interest/record ancestry and rejects undisclosed sources', async t => {
  const memory = { ...event('memory-1'), kind: 'memory', sourceRefs: ['event-1'] };
  const { engine, store } = fixture(t, input => draft(input), { maxEvidenceItems: 1 });
  // A memory cannot fit without its ancestor, so only the event is delivered.
  const valid = await engine.develop(context([event(), memory]), T);
  assert.equal(valid.committed, true); assert.deepEqual(store.load().interests[0].sourceRefs, ['event-1']);
  const other = new InterestEngine(store, { developInterests: input => { const result = draft(input); result.interests[0].sourceRefs = ['memory-1']; return result; } }, { enabled: true, maxEvidenceItems: 1 });
  assert.equal((await other.develop(context([event(), memory]), later(7))).reason, 'INVALID_SOURCE');
});

test('records are bounded in delivered context and cannot cite activities they were not given', async t => {
  let delivered;
  const { engine } = fixture(t, input => { delivered = input; const result = draft(input); result.interests[0].activityIds = ['activity-1']; return result; }, { maxContextActivities: 1 });
  engine.recordActivity(activity('activity-1'), context(), T);
  engine.recordActivity(activity('activity-2'), context(), later(1));
  assert.equal((await engine.develop(context(), later(2))).reason, 'INVALID_ACTIVITY_REFERENCE');
  assert.equal(delivered.activities.length, 1); assert.equal(delivered.activities[0].id, 'activity-2');
});

test('callback timeout aborts and never commits a late draft', async t => {
  let finish, aborted = false;
  const { engine, store } = fixture(t, (input, signal) => {
    signal.addEventListener('abort', () => { aborted = true; }); return new Promise(resolve => { finish = () => resolve(draft(input)); });
  }, { developmentTimeoutMs: 10 });
  assert.equal((await engine.develop(context(), T)).reason, 'DEVELOPMENT_TIMEOUT');
  finish(); await Promise.resolve(); assert.equal(store.load().interests.length, 0); assert.equal(aborted, true);
});

test('restart preserves state and projection rebuild; CAS rejects stale commits', async t => {
  const { engine, store, directory } = fixture(t); await engine.develop(context(), T);
  fs.writeFileSync(path.join(directory, 'interest-state.md'), 'stale projection');
  const reopened = new FileInterestStore(directory, { scope }); assert.equal(reopened.load().interests.length, 1);
  assert.notEqual(fs.readFileSync(path.join(directory, 'interest-state.md'), 'utf8'), 'stale projection');
  const old = store.load(), next = { ...old, revision: old.revision + 1 }; store.commit(old.revision, next);
  assert.throws(() => store.commit(old.revision, next), /STORE_CONFLICT/);
  assert.throws(() => new FileInterestStore(directory, { scope: 'other-agent' }).load(), /INVALID_INTEREST_STORE/);
});

test('interest state itself cannot become evidence and cyclic source graphs are rejected', async t => {
  const { engine } = fixture(t);
  await assert.rejects(engine.develop(context([{ ...event(), kind: 'interest' }]), T), /INVALID_EVIDENCE/);
  await assert.rejects(engine.develop(context([{ ...event('a'), sourceRefs: ['b'] }, { ...event('b'), sourceRefs: ['a'] }]), T), /EVIDENCE_LINEAGE_CYCLE/);
});

test('discovery can be revisited on schedule without creating an interest card', async t => {
  let calls = 0;
  const { engine, store } = fixture(t, input => { calls++; return draft(input, { interests: [] }); });
  engine.recordDiscovery(discovery(), context(), T);
  assert.equal((await engine.develop(context(), T)).committed, true);
  assert.equal((await engine.develop(context(), later(13))).committed, true);
  assert.equal(calls, 2); assert.equal(store.load().interests.length, 0);
  assert.equal(store.load().discoveries.length, 1);
});

test('a larger configured prompt budget never makes canonical projections or reload unusable', async t => {
  const policy = { enabled: true, maxContextRecordChars: 100000 };
  const { engine, store, directory } = fixture(t, input => {
    const result = draft(input); result.interests[0].activityIds = input.activities.map(row => row.id); return result;
  }, policy);
  for (let i = 0; i < 5; i++) engine.recordActivity(activity(`activity-${i}`, {
    summary: 'x'.repeat(4000), reflection: 'y'.repeat(4000)
  }), context(), T);
  assert.equal((await engine.develop(context(), T)).committed, true);
  assert.ok(JSON.stringify(engine.context().activities).length > DEFAULT_INTEREST_POLICY.maxContextRecordChars);
  const reopened = new FileInterestStore(directory, { scope });
  assert.equal(reopened.load().activities.length, 5);
  fs.writeFileSync(path.join(directory, 'interest-state.md'), 'needs rebuild');
  assert.equal(reopened.load().interests.length, 1);
  const resumed = new InterestEngine(reopened, { developInterests: draft }, policy);
  assert.equal(resumed.context().activities.length, 5);
  assert.equal(store.load().activities.length, 5);
});

test('interest provenance must cover discoveries and every real source in its activity continuation chain', async t => {
  const evidence = context([event(), event('event-2')]);
  let complete = false;
  const { engine, store } = fixture(t, input => {
    const result = draft(input);
    result.interests[0].activityIds = ['activity-2']; result.interests[0].discoveryIds = ['discovery-2'];
    result.interests[0].sourceRefs = complete ? ['event-1', 'event-2'] : ['event-1'];
    return result;
  });
  engine.recordDiscovery({ ...discovery('discovery-2'), sourceRefs: ['event-2'] }, evidence, T);
  engine.recordActivity(activity(), evidence, T);
  engine.recordActivity(activity('activity-2', { sourceRefs: ['event-2'], previousActivityId: 'activity-1' }), evidence, later(1));
  assert.equal((await engine.develop(evidence, later(2))).reason, 'INTEREST_RECORD_SOURCE_MISSING');
  assert.equal(store.load().interests.length, 0);
  complete = true;
  assert.equal((await engine.develop(evidence, later(9))).committed, true);
  assert.deepEqual(store.load().interests[0].sourceRefs, ['event-1', 'event-2']);
  engine.syncEvidence(context([event(), { ...event('event-2'), active: false }], 2), later(10));
  assert.equal(engine.context().interests.length, 0); assert.equal(engine.context().summary, '');
});

test('an optional continuation is delivered with its entire predecessor chain or omitted', async t => {
  let delivered;
  const { engine } = fixture(t, input => { delivered = input; return draft(input); }, { maxContextActivities: 1 });
  engine.recordActivity(activity(), context(), T);
  engine.recordActivity(activity('activity-2', { previousActivityId: 'activity-1' }), context(), later(1));
  assert.equal((await engine.develop(context(), later(2))).committed, true);
  assert.deepEqual(delivered.activities.map(row => row.id), ['activity-1']);
  assert.equal(delivered.activities.some(row => row.previousActivityId && !delivered.activities.some(old => old.id === row.previousActivityId)), false);
});
