import test from 'node:test';
import assert from 'node:assert/strict';
import fs from 'node:fs';
import os from 'node:os';
import path from 'node:path';
import { execFileSync, execFile } from 'node:child_process';
import { promisify } from 'node:util';
import { MemoryComponent } from './memory-component.mjs';
import { withFileLock } from './engine/file-lock.mjs';
import { AT, FIRST_EVENTS, CORRECTION_EVENT, syntheticMemoryTask } from './example/memory-host.mjs';
import { syntheticComponentTask } from './example/component-host.mjs';

const A = { hostId: 'synthetic-host', profileId: 'synthetic-agent-a', displayName: 'Synthetic Agent' };
const B = { hostId: 'synthetic-host', profileId: 'synthetic-agent-b', displayName: 'Synthetic Agent' };
function fixture(t) {
  const directory = fs.mkdtempSync(path.join(os.tmpdir(), 'memory-component-test-'));
  t.after(() => {
    const target = path.resolve(directory), base = path.resolve(os.tmpdir());
    assert.ok(target.startsWith(base + path.sep) && path.basename(target).startsWith('memory-component-test-'));
    fs.rmSync(target, { recursive: true, force: true });
  });
  return { directory, component: new MemoryComponent({ directory, clock: () => AT }).initialize() };
}
function events(connection, marker = 'synthetic-a') {
  FIRST_EVENTS.forEach(e => connection.recordEvent({ ...e, text: `${e.text} [${marker}]` }));
}

test('unknown reads do not register; trusted onboarding creates one identity and empty self', t => {
  const { component, directory } = fixture(t);
  assert.equal(component.lookupAgent(A), null);
  assert.deepEqual(fs.readdirSync(path.join(directory, 'agents')), []);
  const a = component.connectAgent(A);
  assert.equal(a.status().taskRunner, 'unconfigured');
  assert.equal(a.profile.view().status, 'empty');
  assert.equal(a.runtime.memoryStore.load().memories.length, 0);
  const self = JSON.parse(fs.readFileSync(path.join(a.runtime.directory, 'self/identity.json')));
  const person = JSON.parse(fs.readFileSync(path.join(directory, a.personRef)));
  assert.equal(self.entityRef, person.entityId);
  assert.equal(component.registry().agents.length, 1);
  assert.equal(fs.existsSync(path.join(a.runtime.directory, 'mind')), false);
});

test('reconnect and rename preserve stable identity, modified profiles and memory; same names do not merge', t => {
  const { component, directory } = fixture(t), a = component.connectAgent(A);
  const soul = path.join(a.runtime.directory, 'profiles/soul.md'); fs.writeFileSync(soul, 'Synthetic configured identity.');
  a.recordEvent(FIRST_EVENTS[0]);
  const again = new MemoryComponent({ directory }).connectAgent({ ...A, displayName: 'Renamed synthetic display' });
  assert.equal(again.agentId, a.agentId);
  assert.equal(fs.readFileSync(soul, 'utf8'), 'Synthetic configured identity.');
  assert.equal(again.runtime.readSource(FIRST_EVENTS[0].id).text, FIRST_EVENTS[0].text);
  const b = component.connectAgent(B); assert.notEqual(a.agentId, b.agentId);
  assert.equal(component.registry().agents.length, 2);
});

test('existing entity references require a real resolver and create no duplicate person', t => {
  const { directory } = fixture(t);
  const component = new MemoryComponent({ directory, resolveEntity: id => id === 'synthetic-existing-a' ? { entityId: id, kind: 'agent' } : null });
  const a = component.connectAgent({ ...A, existingEntityRef: 'synthetic-existing-a' });
  assert.equal(a.entityRef, 'synthetic-existing-a'); assert.equal(a.personRef, 'external:synthetic-existing-a');
  assert.deepEqual(fs.readdirSync(path.join(directory, 'persons')), []);
  assert.throws(() => component.connectAgent({ ...A, existingEntityRef: 'synthetic-other' }), /BINDING_CHANGED/);
  assert.throws(() => component.connectAgent({ ...B, existingEntityRef: 'synthetic-existing-a' }), /ENTITY_ALREADY_BOUND/);
});

test('a failed initialization resumes the same registration after interruption', t => {
  const { directory } = fixture(t);
  const identity = { ...A, existingEntityRef: 'synthetic-existing-a' };
  assert.throws(() => new MemoryComponent({ directory }).connectAgent(identity), /RESOLVER_REQUIRED/);
  assert.equal(new MemoryComponent({ directory }).lookupAgent(A).status, 'preparing');
  const component = new MemoryComponent({ directory, resolveEntity: entityId => ({ entityId, kind: 'agent' }) });
  const a = component.connectAgent(identity);
  assert.equal(component.registry().agents.length, 1); assert.equal(a.status().storage, 'initialized');
});

test('two agents run all four stages, preserve provenance and load only their own self profiles', async t => {
  const { component } = fixture(t), calls = new Map();
  const connect = identity => component.connectAgent(identity, { runTask: request => {
    calls.set(identity.profileId, [...(calls.get(identity.profileId) ?? []), request.task]);
    return syntheticComponentTask(request);
  } });
  const a = connect(A), b = connect(B); events(a, 'synthetic-private-alpha'); events(b, 'synthetic-private-beta');
  for (const agent of [a, b]) {
    const result = await agent.maintain(AT);
    assert.equal(result.archive.status, 'complete'); assert.equal(result.integration.status, 'complete');
    assert.equal(result.selfProfile.status, 'complete');
    assert.deepEqual(calls.get(agent === a ? A.profileId : B.profileId), ['extract', 'archive', 'integrate', 'self_profile']);
  }
  const parts = a.requestParts('标本盒');
  assert.ok(parts.memoryData.selfProfile.claims.length);
  assert.match(JSON.stringify(parts.memoryData), /synthetic-private-alpha/);
  assert.doesNotMatch(JSON.stringify(parts), /synthetic-private-beta/);
  assert.equal(parts.memoryData.selfProfile.scope, a.agentId);
  assert.equal(b.runtime.memoryStore.load().events.length, 2);
  assert.throws(() => a.recordEvent({ ...FIRST_EVENTS[0], scope: b.agentId }), /SCOPE/);
});

test('unified scheduling persists slots and synthesis fingerprint across a real process restart', async t => {
  const { component, directory } = fixture(t);
  const options = { runTask: syntheticComponentTask, schedule: { lanes: { archive: { enabled: true, localTime: '12:00' } } } };
  const a = component.connectAgent(A, options); events(a);
  const first = await component.runDue(AT);
  assert.equal(first.results[0].result.selfProfile.status, 'complete');
  const code = `import {MemoryComponent} from ${JSON.stringify(new URL('./memory-component.mjs', import.meta.url).href)};
    const c=new MemoryComponent({directory:${JSON.stringify(directory)}});
    const a=c.connectAgent(${JSON.stringify(A)},{runTask(){throw new Error('no repeat allowed')},schedule:{lanes:{archive:{enabled:true,localTime:'12:00'}}}});
    const r=await c.runDue(${JSON.stringify(AT)});console.log(JSON.stringify({id:a.agentId,r,profile:a.profile.view()}));`;
  const child = JSON.parse(execFileSync(process.execPath, ['--input-type=module', '-e', code], { encoding: 'utf8' }));
  assert.equal(child.id, a.agentId);
  assert.ok(child.r.results[0].result.results.every(r => r.status === 'quiet'));
  assert.equal(child.r.results[0].result.selfProfile.status, 'quiet');
  assert.equal(child.profile.version, 1);
});

test('new evidence revises the self profile and preserves authored experiences and old profile versions', async t => {
  const { component } = fixture(t), a = component.connectAgent(A, { runTask: syntheticComponentTask }); events(a);
  await a.maintain(AT);
  const authored = a.runtime.memoryStore.load().memories.find(m => m.epistemicStatus === 'subjective');
  a.recordEvent(CORRECTION_EVENT);
  assert.equal(a.profile.view().status, 'current'); // based on committed memories, not every raw event
  await a.runtime.maintain(CORRECTION_EVENT.at);
  assert.equal(a.profile.view().status, 'stale');
  assert.equal((await a.profile.run(CORRECTION_EVENT.at)).status, 'complete');
  const state = a.runtime.memoryStore.load();
  assert.equal(state.selfProfile.current.version, 2); assert.equal(state.selfProfile.history.length, 1);
  assert.ok(state.selfProfile.current.basis.sources.length > state.selfProfile.history[0].basis.sources.length);
  assert.equal(state.memories.find(m => m.id === authored.id).text, authored.text);
  assert.match(a.profile.view().claims[0].text, /绿色/);
});

test('withdrawal hides stale claims immediately and excludes revoked text from the next synthesis', async t => {
  const { component } = fixture(t); let input;
  const a = component.connectAgent(A, { runTask: request => { if (request.task === 'self_profile') input = request.data; return syntheticComponentTask(request); } });
  events(a); await a.maintain(AT);
  a.revokeSource(FIRST_EVENTS[0].id, CORRECTION_EVENT.at);
  assert.deepEqual(a.context().selfProfile.claims, []);
  await a.profile.run(CORRECTION_EVENT.at);
  assert.ok(input.events.every(e => e.id !== FIRST_EVENTS[0].id));
  assert.deepEqual(input.previousProfile.claims, []);
  assert.ok(a.profile.view().claims.every(c => !c.sourceRefs.includes(FIRST_EVENTS[0].id)));
});

test('saved synthesis resumes without another model call after a publication interruption', async t => {
  const { component, directory } = fixture(t); let calls = 0;
  const runTask = request => { if (request.task === 'self_profile') calls++; return syntheticComponentTask(request); };
  const a = component.connectAgent(A, { runTask }); events(a); await a.runtime.maintain(AT);
  a.profile.publish = () => { throw new Error('synthetic interruption before publication'); };
  await assert.rejects(a.profile.run(AT), /synthetic interruption/);
  assert.equal(a.runtime.memoryStore.load().selfProfile.job.status, 'answered');
  const again = new MemoryComponent({ directory }).connectAgent(A, { runTask });
  assert.equal((await again.profile.run(AT)).status, 'complete'); assert.equal(calls, 1);
});

test('unknown synthesis outcome is retained across restart and never automatically regenerated', async t => {
  const { component, directory } = fixture(t); let calls = 0;
  const runTask = request => {
    if (request.task === 'self_profile') { calls++; return new Promise(() => {}); }
    return syntheticComponentTask(request);
  };
  const a = component.connectAgent(A, { runTask, selfProfile: { timeoutMs: 15 } }); events(a); await a.runtime.maintain(AT);
  assert.equal((await a.profile.run(AT)).status, 'outcome_unknown');
  const again = new MemoryComponent({ directory }).connectAgent(A, { runTask });
  assert.equal((await again.profile.run(AT)).status, 'outcome_unknown'); assert.equal(calls, 1);
});

test('malformed or foreign evidence is held for review, with no format-repair retries', async t => {
  const { component } = fixture(t); let calls = 0;
  const a = component.connectAgent(A, { runTask: request => {
    if (request.task !== 'self_profile') return syntheticComponentTask(request);
    calls++; return { claims: [{ id: 'synthetic-foreign', kind: 'lesson', nature: 'inference', text: 'Synthetic invalid claim',
      memoryIds: ['foreign-memory'], sourceRefs: ['foreign-event'] }] };
  } });
  events(a); await a.runtime.maintain(AT);
  assert.equal((await a.profile.run(AT)).status, 'needs_review');
  assert.equal((await a.profile.run(AT)).status, 'needs_review'); assert.equal(calls, 1);
  assert.equal(a.runtime.memoryStore.load().selfProfile.job.output.claims[0].id, 'synthetic-foreign');
  assert.deepEqual(a.profile.view().claims, []);
});

test('trusted reconciliation publishes an existing provider answer without another generation', async t => {
  const { component } = fixture(t); let captured, calls = 0;
  const a = component.connectAgent(A, { selfProfile: { timeoutMs: 10 }, runTask: request => {
    if (request.task !== 'self_profile') return syntheticComponentTask(request);
    captured = request; calls++; return new Promise(() => {});
  } });
  events(a); await a.runtime.maintain(AT); await a.profile.run(AT);
  const jobId = a.status().profileJob.id;
  assert.equal(captured.data.jobId, jobId);
  assert.throws(() => a.reconcileSelfProfile({ jobId: 'synthetic-wrong', status: 'completed', receipt: 'synthetic receipt', output: { claims: [] } }, AT), /JOB_MISMATCH/);
  const result = a.reconcileSelfProfile({ jobId, status: 'completed', receipt: 'synthetic provider completed receipt', output: syntheticComponentTask(captured) }, AT);
  assert.equal(result.status, 'complete'); assert.equal(calls, 1);
  assert.equal(a.profile.view().version, 1);
});

test('only a trusted confirmed non-completion releases unknown work for a new generation', async t => {
  const { component } = fixture(t); let calls = 0;
  const a = component.connectAgent(A, { selfProfile: { timeoutMs: 10 }, runTask: request => {
    if (request.task !== 'self_profile') return syntheticComponentTask(request);
    calls++; return calls === 1 ? new Promise(() => {}) : syntheticComponentTask(request);
  } });
  events(a); await a.runtime.maintain(AT); await a.profile.run(AT);
  const jobId = a.status().profileJob.id;
  assert.throws(() => a.reconcileSelfProfile({ jobId, status: 'not_completed', receipt: '' }, AT), /INVALID_PROFILE_RECONCILIATION/);
  a.reconcileSelfProfile({ jobId, status: 'not_completed', receipt: 'synthetic provider confirmed canceled' }, AT);
  assert.equal((await a.profile.run(AT)).status, 'complete'); assert.equal(calls, 2);
  assert.equal(a.runtime.memoryStore.load().selfProfile.previousJobs[0].status, 'abandoned');
});

test('invalid JSON is a known rejected response, not a timeout, and is retained privately', async t => {
  const { component } = fixture(t);
  const a = component.connectAgent(A, { runTask: request => request.task === 'self_profile' ? 'synthetic invalid JSON' : syntheticComponentTask(request) });
  events(a); await a.runtime.maintain(AT);
  assert.equal((await a.profile.run(AT)).status, 'needs_review');
  const job = a.runtime.memoryStore.load().selfProfile.job;
  assert.equal(job.status, 'invalid'); assert.equal(job.rawResponse, 'synthetic invalid JSON');
});

test('source changes while synthesizing reject publication, and a quiet library uses no new cognition', async t => {
  const { component } = fixture(t); let a, calls = 0;
  a = component.connectAgent(A, { runTask: request => {
    if (request.task === 'self_profile') { calls++; a.revokeSource(FIRST_EVENTS[0].id, AT); }
    return syntheticComponentTask(request);
  } });
  events(a); await a.runtime.maintain(AT);
  assert.equal((await a.profile.run(AT)).reason, 'source_changed'); assert.deepEqual(a.profile.view().claims, []);
  const b = component.connectAgent(B, { runTask: () => { throw new Error('empty state must be quiet'); } });
  assert.equal((await b.profile.run(AT)).reason, 'no_committed_memories'); assert.equal(calls, 1);
});

test('over-budget profile input reports capacity before starting another judgment', async t => {
  const { component } = fixture(t); let calls = 0;
  const a = component.connectAgent(A, { selfProfile: { maxChars: 10 }, runTask: request => { if (request.task === 'self_profile') calls++; return syntheticComponentTask(request); } });
  events(a); await a.runtime.maintain(AT);
  assert.equal((await a.profile.run(AT)).reason, 'profile_input_budget_exceeded'); assert.equal(calls, 0);
});

test('shared locks refuse active owners and recover a valid dead-process lock', t => {
  const { directory } = fixture(t), lock = path.join(directory, '.synthetic.lock');
  withFileLock(lock, () => { assert.throws(() => withFileLock(lock, () => {}), /STORE_LOCKED/); });
  const pid = Number(execFileSync(process.execPath, ['-e', 'console.log(process.pid)'], { encoding: 'utf8' }).trim());
  fs.writeFileSync(lock, JSON.stringify({ pid, token: 'synthetic-dead-owner' }));
  assert.equal(withFileLock(lock, () => 7), 7); assert.equal(fs.existsSync(lock), false);
});

test('private root aliases and forged stored identities are refused without overwrite', t => {
  const { component, directory } = fixture(t), a = component.connectAgent(A);
  const self = path.join(a.runtime.directory, 'self/identity.json');
  const forged = JSON.parse(fs.readFileSync(self)); forged.entityRef = 'synthetic-forged-owner'; fs.writeFileSync(self, JSON.stringify(forged));
  assert.throws(() => component.connectAgent(A), /IDENTITY_CONFLICT/);
  assert.equal(JSON.parse(fs.readFileSync(self)).entityRef, 'synthetic-forged-owner');
  const alias = path.join(directory, 'synthetic-alias');
  fs.symlinkSync(path.join(directory, 'agents'), alias, process.platform === 'win32' ? 'junction' : 'dir');
  assert.throws(() => new MemoryComponent({ directory: path.join(alias, 'child') }), /ALIAS_FORBIDDEN/);
});

test('two real onboarding processes converge on one registration without duplicate identity', async t => {
  const { directory } = fixture(t);
  const code = `import {MemoryComponent} from ${JSON.stringify(new URL('./memory-component.mjs', import.meta.url).href)};
    for(let n=0;n<120;n++){try{const c=new MemoryComponent({directory:${JSON.stringify(directory)}});const a=c.connectAgent(${JSON.stringify(A)});console.log(a.agentId);break}
    catch(e){if(e.message!=='STORE_LOCKED'||n===119)throw e;await new Promise(r=>setTimeout(r,20))}}`;
  const run = promisify(execFile);
  const outputs = await Promise.all([run(process.execPath, ['--input-type=module', '-e', code]), run(process.execPath, ['--input-type=module', '-e', code])]);
  assert.equal(outputs[0].stdout.trim(), outputs[1].stdout.trim());
  const c = new MemoryComponent({ directory }); assert.equal(c.registry().agents.length, 1);
  assert.equal(fs.readdirSync(path.join(directory, 'persons')).length, 1);
});

test('a valid JSON task string is accepted and profile policy cannot replace the trusted owner', async t => {
  const { component } = fixture(t);
  assert.throws(() => component.connectAgent(A, { selfProfile: { entityRef: 'synthetic-forged' } }), /UNKNOWN_SELF_PROFILE_POLICY/);
  const a = component.connectAgent(A, { runTask: request => JSON.stringify(syntheticComponentTask(request)) });
  events(a); assert.equal((await a.maintain(AT)).selfProfile.status, 'complete');
  assert.equal(a.profile.view().entityRef, a.entityRef);
});
