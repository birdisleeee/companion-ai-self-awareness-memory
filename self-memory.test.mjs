import test from 'node:test';
import assert from 'node:assert/strict';
import fs from 'node:fs';
import os from 'node:os';
import path from 'node:path';
import { MemoryService } from './memory-service.mjs';
import { MemoryRuntime } from './memory-runtime.mjs';
import { selfMemoryView } from './engine/self-memory.mjs';
import { openService } from './example/service-host.mjs';
import { syntheticSelfTask, OWN_NOTE, OWN_UPDATE, SELF_AT, SELF_LATER } from './example/self-memory-host.mjs';

const IDENTITY = { hostId: 'synthetic-host', profileId: 'synthetic-primary' };
function fixture(t) {
  const dir = fs.mkdtempSync(path.join(os.tmpdir(), 'self-memory-test-'));
  t.after(() => { assert.ok(dir.startsWith(path.resolve(os.tmpdir()) + path.sep) && path.basename(dir).startsWith('self-memory-test-')); fs.rmSync(dir, { recursive: true, force: true }); });
  return dir;
}
function own(t, runTask = syntheticSelfTask) {
  const directory = fixture(t), service = new MemoryService({ directory });
  return { directory, service, agent: service.connectAgent('primary', IDENTITY, { runTask }) };
}

test('own diary alone enters the existing extraction/consolidation chain and loads with its real origin', async t => {
  const calls = [], { agent } = own(t, r => { calls.push(r.task); return syntheticSelfTask(r); });
  agent.recordOwnEvent(OWN_NOTE);
  const result = await agent.maintain(SELF_AT);
  assert.equal(result.extraction.candidates, 1); assert.equal(result.archive.memoryIds.length, 1);
  assert.deepEqual(calls, ['extract', 'archive', 'integrate', 'self_profile']);
  const data = agent.requestParts('unrelated synthetic query').memoryData;
  assert.equal(data.selfMemory.records.length, 1);
  assert.equal(data.selfMemory.records[0].self.subjectRef, agent.entityRef);
  assert.equal(data.selfMemory.records[0].self.authorRef, agent.entityRef);
  assert.equal(data.selfMemory.sources[0].origin.kind, 'diary');
  assert.equal(data.selfMemory.sources[0].speakerRef, agent.entityRef);
  assert.equal(agent.connection.runtime.memoryStore.load().archive.cursor, 1);
  assert.match(fs.readFileSync(path.join(agent.connection.runtime.directory, 'self/memories.md'), 'utf8'), /不足|尚不能/);
});

test('user-only statements cannot become self records and ownership is assigned by the host', async t => {
  const bad = ({ task, data }) => task === 'extract' ? [] : task === 'archive' ? [{ id: 'synthetic-forged-self', category: 'profile',
    text: 'Synthetic claimed preference', sourceRefs: [data.events[0].id], epistemicStatus: 'inference', selfKind: 'preference', candidateIds: [] }] : { links: [] };
  const { agent } = own(t, bad);
  agent.recordEvent({ id: 'synthetic-user-only', sessionId: 'synthetic-user-session', role: 'user', at: SELF_AT, text: 'Synthetic user preference only.' });
  assert.equal((await agent.runStage('episodic_consolidation', SELF_AT)).error, 'SELF_REQUIRES_OWN_SOURCE');
  assert.equal(agent.selfMemory().records.length, 0);
  assert.throws(() => agent.recordEvent({ id: 'synthetic-foreign', sessionId: 'synthetic-other', role: 'assistant', at: SELF_AT,
    text: 'Synthetic other speaker', speakerRef: 'synthetic-other-owner' }), /FOREIGN_SELF_SPEAKER/);
});

test('self metadata rejects a model-assigned foreign owner and observed-fact status', async t => {
  for (const variant of ['owner', 'nature']) {
    const directory = path.join(fixture(t), variant), service = new MemoryService({ directory });
    const agent = service.connectAgent('primary', IDENTITY, { runTask: r => {
      const result = syntheticSelfTask(r);
      if (r.task === 'archive') {
        if (variant === 'owner') result[0].authorRef = 'synthetic-foreign';
        else result[0].epistemicStatus = 'observed';
      }
      return result;
    } });
    agent.recordOwnEvent(OWN_NOTE);
    const result = await agent.runStage('episodic_consolidation', SELF_AT);
    assert.equal(result.error, variant === 'owner' ? 'SELF_OWNER_HOST_ASSIGNED' : 'INVALID_SELF_MEMORY_NATURE');
    assert.equal(agent.selfMemory().records.length, 0);
  }
});

test('later self understanding keeps both originals and uses the same knowledge-integration revision links', async t => {
  const { agent } = own(t); agent.recordOwnEvent(OWN_NOTE); await agent.maintain(SELF_AT);
  const first = agent.selfMemory().records[0];
  agent.recordOwnEvent(OWN_UPDATE); await agent.maintain(SELF_LATER);
  const view = agent.selfMemory();
  assert.equal(view.records.length, 2); assert.equal(view.relations[0].kind, 'updates');
  assert.equal(view.records[0].text, first.text);
  assert.equal(agent.readSource(OWN_NOTE.id).text, OWN_NOTE.text);
  assert.equal(agent.requestParts().memoryData.selfProfile.version, 2);
});

test('withdrawing an own source removes derived self use while preserving its historical text', async t => {
  const { agent } = own(t); agent.recordOwnEvent(OWN_NOTE); await agent.maintain(SELF_AT);
  agent.revokeSource(OWN_NOTE.id, SELF_LATER);
  assert.equal(agent.selfMemory().records.length, 0);
  assert.equal(agent.requestParts().memoryData.selfProfile.status, 'stale');
  const history = agent.connection.runtime.memoryStore.load().memories[0];
  assert.equal(history.active, false); assert.equal(history.text, OWN_NOTE.text);
  assert.doesNotMatch(fs.readFileSync(path.join(agent.connection.runtime.directory, 'self/memories.md'), 'utf8'), /这次折纸试验/);
});

test('interrupted self projection rebuild does not lose a committed record or repeat the judgment', async t => {
  const calls = [], { agent } = own(t, r => { calls.push(r.task); return syntheticSelfTask(r); });
  agent.recordOwnEvent(OWN_NOTE);
  const rebuild = agent.connection.rebuildSelfMemory.bind(agent.connection);
  agent.connection.rebuildSelfMemory = () => { throw new Error('SYNTHETIC_VIEW_FAILURE'); };
  await assert.rejects(agent.runStage('episodic_consolidation', SELF_AT), /SYNTHETIC_VIEW_FAILURE/);
  assert.equal(agent.selfMemory().records.length, 1);
  agent.connection.rebuildSelfMemory = rebuild;
  assert.equal((await agent.runStage('episodic_consolidation', SELF_LATER)).status, 'idle');
  assert.deepEqual(calls, ['archive']);
  assert.match(fs.readFileSync(path.join(agent.connection.runtime.directory, 'self/memories.md'), 'utf8'), /这次折纸试验/);
});

test('legacy assistant events are not silently reattributed when the host redelivers them', t => {
  const { agent } = own(t);
  const legacy = { id: 'synthetic-legacy', sessionId: 'synthetic-legacy-session', at: SELF_AT, role: 'assistant', text: 'Synthetic historical statement with no recorded author.' };
  agent.connection.runtime.recordEvent(legacy);
  assert.equal(agent.recordEvent(legacy).recorded, false);
  assert.equal(agent.readSource(legacy.id).speakerRef, undefined);
  assert.throws(() => agent.recordEvent({ ...legacy, speakerRef: 'synthetic-foreign' }), /FOREIGN_SELF_SPEAKER/);
});

test('own-source retry deduplicates; source conflict and invalid origin never create another entry', t => {
  const { agent } = own(t); agent.recordOwnEvent(OWN_NOTE);
  assert.equal(agent.recordOwnEvent(OWN_NOTE).recorded, false);
  assert.throws(() => agent.recordOwnEvent({ ...OWN_NOTE, text: 'Synthetic conflicting replacement.' }), /EVENT_ID_CONFLICT/);
  assert.throws(() => agent.recordOwnEvent({ ...OWN_NOTE, id: 'synthetic-wrong-kind', kind: 'user' }), /INVALID_OWN_SOURCE_KIND/);
  assert.throws(() => agent.recordOwnEvent({ ...OWN_NOTE, id: 'synthetic-wrong-owner', authorRef: 'synthetic-foreign' }), /UNKNOWN_OWN_SOURCE_FIELD/);
  assert.equal(agent.connection.runtime.memoryStore.load().events.length, 1);
});

test('self view limits declare partial coverage and default memory runtime remains opt-in', async t => {
  const { agent } = own(t); agent.recordOwnEvent(OWN_NOTE); await agent.maintain(SELF_AT);
  agent.recordOwnEvent(OWN_UPDATE); await agent.maintain(SELF_LATER);
  const view = selfMemoryView(agent.connection.runtime.memoryStore.load(), agent.entityRef, 1);
  assert.equal(view.coverage, 'latest_records'); assert.equal(view.totalRecords, 2); assert.equal(view.records.length, 1);
  const directory = fixture(t), runtime = new MemoryRuntime({ directory }).initialize();
  assert.deepEqual(runtime.pipeline.policy.extractionRoles, ['user']);
  assert.equal(fs.existsSync(path.join(directory, 'self')), false);
});

test('one primary stdio service imports own records, consumes self data and recovers it in a new process', async t => {
  const dir = fixture(t), config = path.join(dir, 'service.json');
  fs.writeFileSync(config, JSON.stringify({ directory: path.join(dir, 'data'), agents: [{ key: 'primary', identity: IDENTITY }] }));
  let host = openService(config, r => syntheticSelfTask(r.request));
  try {
    await host.call('initialize');
    await host.call('record_own', { events: [OWN_NOTE] }, 'primary');
    assert.equal((await host.call('maintain', { at: SELF_AT }, 'primary')).selfProfile.status, 'complete');
    const expected = await host.call('self_memory', {}, 'primary');
    assert.equal(expected.records.length, 1);
    assert.equal((await host.close()).code, 0);
    host = openService(config); await host.call('initialize');
    assert.deepEqual(await host.call('self_memory', {}, 'primary'), expected);
    const consumed = await host.call('context', { query: 'unrelated synthetic input' }, 'primary');
    assert.equal(consumed.memoryData.selfMemory.sources[0].origin.reference, OWN_NOTE.reference);
    assert.equal(consumed.memoryData.selfMemory.ownerRef, consumed.memoryData.entityRef);
    assert.equal(host.tasks.length, 0);
  } finally { if (host.child.exitCode === null) await host.close(); }
});

// All material below is generated for isolated acceptance.
function selectiveTask(action, log = []) {
  return request => {
    log.push(request.task);
    const result = syntheticSelfTask(request);
    if (request.task === 'archive') for (const row of result) {
      delete row.profile_review;
      Object.assign(row, action(request.data, row));
    }
    return result;
  };
}
test('consolidation can keep an experience without commissioning a profile', async t => {
  const log = [], { agent } = own(t, selectiveTask(() => ({}), log));
  agent.recordOwnEvent(OWN_NOTE);
  assert.equal((await agent.maintain(SELF_AT)).selfProfile.status, 'quiet');
  assert.equal(agent.browse({ collection: 'self' }).total, 1);
  assert.equal(agent.requestParts().memoryData.selfProfile.version, 0);
  assert.ok(!log.includes('self_profile'));
});
test('authored text survives restart, uses only its own source, and revisions retain history', async t => {
  const log = [], task = selectiveTask(({ profileBrief: p }) => ({
    profile_write: p.version ? { text: 'Synthetic revised note', revise: p.claims[0].id, version: p.version }
      : { text: 'Synthetic first note' }
  }), log);
  const { directory, agent } = own(t, task);
  agent.recordOwnEvent(OWN_NOTE);
  await agent.runStage('episodic_consolidation', SELF_AT);
  const next = new MemoryService({ directory }).connectAgent('primary', IDENTITY, { runTask: task });
  assert.equal((await next.runStage('self_profile_synthesis', SELF_AT)).version, 1);
  const old = next.requestParts().memoryData.selfProfile.claims[0];
  assert.equal(old.text, 'Synthetic first note');
  assert.deepEqual(old.sourceRefs, [OWN_NOTE.id]);
  assert.equal((await next.runStage('self_profile_synthesis', SELF_AT)).status, 'quiet');
  next.recordOwnEvent(OWN_UPDATE);
  await next.runStage('episodic_consolidation', SELF_LATER);
  assert.equal((await next.runStage('self_profile_synthesis', SELF_LATER)).version, 2);
  const now = next.browse({ collection: 'profile', id: old.id }).record;
  assert.equal(now.text, 'Synthetic revised note');
  assert.deepEqual(now.sourceRefs, [OWN_UPDATE.id]);
  assert.deepEqual(next.connection.runtime.memoryStore.load().selfProfile.history[0].claims, [old]);
  assert.ok(!log.includes('self_profile'));
});
test('revocation hides only the affected claim and browse excludes withdrawn records', async t => {
  const { agent } = own(t, selectiveTask((_, row) => ({ profile_write: { text: 'Synthetic stance ' + row.id } })));
  for (const note of [OWN_NOTE, OWN_UPDATE]) {
    agent.recordOwnEvent(note);
    await agent.runStage('episodic_consolidation', note.at);
    await agent.runStage('self_profile_synthesis', note.at);
  }
  const page = agent.browse({ collection: 'self', limit: 1 });
  assert.equal(page.next, 1);
  const older = agent.browse({ collection: 'self', limit: 1, offset: page.next }).items[0];
  agent.revokeSource(OWN_NOTE.id, SELF_LATER);
  assert.throws(() => agent.browse({ collection: 'self', id: older.id }), /UNAVAILABLE/);
  const view = agent.requestParts().memoryData.selfProfile;
  assert.equal(view.claims.length, 1);
  assert.deepEqual(view.claims[0].sourceRefs, [OWN_UPDATE.id]);
  assert.equal(agent.browse({ collection: 'profile', query: 'stance' }).total, 1);
});
test('manual changes under a generated header survive restart and block generation', async t => {
  const log = [], task = selectiveTask(() => ({ profile_review: true }), log);
  const { agent, directory } = own(t, task);
  const file = path.join(agent.connection.runtime.directory, 'self', 'profile.md');
  fs.appendFileSync(file, 'Synthetic manual edit');
  const again = new MemoryService({ directory }).connectAgent('primary', IDENTITY, { runTask: task });
  again.recordOwnEvent(OWN_NOTE);
  assert.equal((await again.maintain(SELF_AT)).selfProfile.reason, 'profile_view_conflict');
  assert.match(fs.readFileSync(file, 'utf8'), /Synthetic manual edit/);
  assert.ok(!log.includes('self_profile'));
});
test('conflicting requests and made-up revision targets cannot publish a self profile', async t => {
  for (const fields of [{ profile_write: { text: 'Synthetic draft' }, profile_review: true },
    { profile_write: { text: 'Synthetic draft', revise: 'synthetic-missing', version: 0 } }]) {
    const { agent } = own(t, selectiveTask(() => fields));
    agent.recordOwnEvent(OWN_NOTE);
    const result = await agent.maintain(SELF_AT);
    assert.equal(result.archive.status, 'failed');
    assert.equal(agent.requestParts().memoryData.selfProfile.version, 0);
  }
});
test('optional monthly review uses completed local consolidation and fresh material once', async t => {
  const directory = fixture(t), log = [], runTask = selectiveTask(() => ({}), log);
  const connect = () => new MemoryService({ directory }).connectAgent('primary', IDENTITY, { runTask, monthlyReview: true });
  const agent = connect();
  agent.recordOwnEvent(OWN_NOTE);
  const early = await agent.runDue('2032-04-05T01:30:00Z');
  assert.equal(early.monthlyReview, undefined);
  const first = await agent.runDue(SELF_AT);
  assert.equal(first.monthlyReview, 'invited');
  assert.equal(first.selfProfile.status, 'complete');
  const again = connect();
  assert.equal((await again.runDue(SELF_LATER)).monthlyReview, 'already_invited');
  assert.equal((await again.runDue('2032-05-01T11:00:00Z')).monthlyReview, 'no_material');
  assert.equal(log.filter(x => x === 'self_profile').length, 1);
});

test('a withdrawn profile source also invalidates a frozen brief in an unrelated session', async t => {
  const { agent } = own(t, selectiveTask(() => ({ profile_write: { text: 'Synthetic private brief' } })));
  agent.recordOwnEvent(OWN_NOTE);
  await agent.maintain(SELF_AT);
  agent.recordOwnEvent(OWN_UPDATE);
  const pipeline = agent.connection.runtime.pipeline;
  const briefs = [];
  const callback = pipeline.host.archive;
  pipeline.host.archive = async input => {
    briefs.push(input.profileBrief.claims.length);
    if (briefs.length === 1) { agent.revokeSource(OWN_NOTE.id, SELF_LATER); throw new Error('interrupted'); }
    return callback(input);
  };
  assert.equal((await pipeline.archiveOnce(SELF_LATER)).status, 'failed');
  assert.equal((await pipeline.archiveOnce(SELF_LATER)).status, 'complete');
  assert.deepEqual(briefs, [1, 0]);
});

test('an independent authored entry preserves pending review of changed evidence', async t => {
  const task = selectiveTask((_, row) => ({ profile_write: { text: 'Synthetic ' + row.id } }));
  const { agent } = own(t, task);
  for (const note of [OWN_NOTE, OWN_UPDATE]) {
    agent.recordOwnEvent(note);
    await agent.maintain(note.at);
  }
  const pending = agent.requestParts().memoryData.selfProfile;
  assert.equal(pending.needsRefresh, true);
  assert.equal(pending.claims.length, 1);
  assert.equal((await agent.runStage('self_profile_synthesis', SELF_LATER)).status, 'complete');
  assert.equal(agent.requestParts().memoryData.selfProfile.needsRefresh, false);
});
