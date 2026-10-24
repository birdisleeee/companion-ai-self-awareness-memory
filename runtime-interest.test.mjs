import test from 'node:test';
import assert from 'node:assert/strict';
import fs from 'node:fs';
import os from 'node:os';
import path from 'node:path';
import { CompanionRuntime } from './runtime.mjs';
import { T, later, EVENTS } from './example/synthetic-host.mjs';
import { interestDraft, interestHost, recordSyntheticActivity } from './example/interest-cycle.mjs';

function fixture(t, { enabled = true, host = interestHost() } = {}) {
  const directory = fs.mkdtempSync(path.join(os.tmpdir(), 'companion-interest-runtime-'));
  t.after(() => {
    const resolved = path.resolve(directory);
    assert.ok(resolved.startsWith(path.resolve(os.tmpdir()) + path.sep) && path.basename(resolved).startsWith('companion-interest-runtime-'));
    fs.rmSync(resolved, { recursive: true, force: true });
  });
  const runtime = new CompanionRuntime({ directory, host, config: { modules: { interests: enabled } }, clock: () => T }).initialize();
  return { runtime, directory, host };
}
function seed(runtime) {
  EVENTS.forEach(event => runtime.recordEvent(event));
  runtime.recordEvent({ id: 'demo:comparison', sessionId: 'demo-session', role: 'assistant', at: later(T, -1),
    text: '虚构示例：我比较了已有讨论中的两种折法，注意到支撑形状的区别。' });
  recordSyntheticActivity(runtime);
}

test('optional interests remain off without state, callbacks or effects on MIND', async t => {
  let calls = 0; const host = interestHost(); host.developInterests = () => { calls++; throw new Error('SHOULD_NOT_RUN'); };
  const { runtime, directory } = fixture(t, { enabled: false, host });
  EVENTS.forEach(event => runtime.recordEvent(event));
  assert.equal((await runtime.reflect(T)).committed, true);
  assert.equal(runtime.context().interests, null); assert.equal(calls, 0);
  assert.equal(fs.existsSync(path.join(directory, 'interests')), false);
  assert.equal((await runtime.developInterests(T)).reason, 'disabled');
  assert.throws(() => runtime.recordDiscovery({}), /INTEREST_DISABLED/);
});

test('blank enabled module starts empty; discoveries and activities can precede interest cards', async t => {
  const { runtime } = fixture(t);
  assert.equal((await runtime.developInterests(T)).reason, 'empty');
  seed(runtime); const view = runtime.context().interests;
  assert.deepEqual(view.interests, []); assert.equal(view.discoveries.length, 1); assert.equal(view.activities.length, 1);
  assert.equal(view.activities[0].verification, 'sources_reported');
});

test('existing reflection schedule develops interest, feeds MIND and keeps original source references', async t => {
  const { runtime } = fixture(t); seed(runtime);
  const result = await runtime.reflect(T);
  assert.equal(result.interestDevelopment.committed, true); assert.equal(result.committed, true);
  const view = runtime.context();
  assert.equal(view.interests.interests.length, 1);
  assert.deepEqual(view.mind.focuses[0].sourceRefs, view.interests.interests[0].sourceRefs);
  assert.ok(view.mind.focuses[0].sourceRefs.every(id => view.evidenceSources.some(item => item.id === id)));
});

test('interest review continues without new messages and observes its own cooldown', async t => {
  const { runtime } = fixture(t); seed(runtime);
  await runtime.developInterests(T); const revision = runtime.mindStore.load().evidenceRevision;
  assert.equal((await runtime.developInterests(later(T, 1))).reason, 'not_due');
  assert.equal((await runtime.developInterests(later(T, 7))).committed, true);
  assert.equal(runtime.mindStore.load().evidenceRevision, revision);
});

test('source revocation removes interest, discovery, activity and associated MIND understanding', async t => {
  const { runtime } = fixture(t); seed(runtime); await runtime.reflect(T);
  runtime.revokeSource('demo:comparison', later(T, 1));
  const view = runtime.context();
  assert.deepEqual(view.interests.interests, []); assert.deepEqual(view.interests.discoveries, []);
  assert.deepEqual(view.interests.activities, []); assert.deepEqual(view.mind.focuses, []);
});

test('a source change during interest development rejects outdated writeback', async t => {
  let runtime; const host = interestHost();
  host.developInterests = context => { runtime.revokeSource('demo:comparison', T); return interestDraft(context); };
  ({ runtime } = fixture(t, { host })); seed(runtime);
  const result = await runtime.developInterests(T);
  assert.equal(result.committed, false);
  assert.equal(runtime.context().interests.interests.length, 0);
});

test('a discovery recorded during MIND generation invalidates its captured interest version', async t => {
  let runtime; const host = interestHost(), reflect = host.reflect;
  host.reflect = context => {
    const ref = context.interestDevelopment.interests[0].sourceRefs;
    runtime.recordDiscovery({ id: 'new-discovery', sourceRefs: ref, observation: '虚构：进一步注意到细节。',
      newToMe: '虚构：多一个角度。', reflection: '虚构：仍须比较。', nextQuestion: '' }, T);
    return reflect(context);
  };
  ({ runtime } = fixture(t, { host })); seed(runtime);
  await assert.rejects(runtime.reflect(T), /INTEREST_CHANGED/);
  assert.equal(runtime.mindStore.load().mind.revision, 0);
});

test('restart retains exploration continuity while disabling it preserves the core', async t => {
  const { runtime, directory, host } = fixture(t); seed(runtime); await runtime.reflect(T);
  const restarted = new CompanionRuntime({ directory, host, config: { modules: { interests: true } }, clock: () => T }).initialize();
  assert.equal(restarted.context().interests.activities[0].id, 'activity-comparison');
  const disabled = new CompanionRuntime({ directory, host, clock: () => T }).initialize();
  assert.equal(disabled.context().interests, null); assert.equal(disabled.context().mind.focuses.length, 1);
});

test('an interest alone never bypasses the MIND contact reason decision', async t => {
  const { runtime } = fixture(t); seed(runtime); await runtime.developInterests(T);
  assert.equal((await runtime.proactiveTick(T)).reason, 'no_meaningful_reason');
});

test('a source epoch gap between synchronization and snapshot cannot expose withdrawn interests', async t => {
  const { runtime } = fixture(t); seed(runtime); await runtime.reflect(T);
  // Simulate another writer between its memory/MIND commit and interest sync.
  runtime.pipeline.revokeSource('demo:comparison', T); runtime._syncMind();
  const synchronize = runtime._syncInterests.bind(runtime); runtime._syncInterests = () => null;
  assert.throws(() => runtime.context(), /INTEREST_EVIDENCE_CHANGED/);
  runtime._syncInterests = synchronize;
  assert.deepEqual(runtime.context().interests.interests, []);
});
