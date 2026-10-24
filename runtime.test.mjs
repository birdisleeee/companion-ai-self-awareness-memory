import test from 'node:test';
import assert from 'node:assert/strict';
import fs from 'node:fs';
import os from 'node:os';
import path from 'node:path';
import { fileURLToPath } from 'node:url';
import { CompanionRuntime } from './runtime.mjs';
import { EVENTS, T, later, syntheticHost, reflectionDraft } from './example/synthetic-host.mjs';

function fixture(t, host = syntheticHost(), config = {}) {
  const directory = fs.mkdtempSync(path.join(os.tmpdir(), 'companion-runtime-test-'));
  t.after(() => {
    const resolved = path.resolve(directory);
    assert.ok(resolved.startsWith(path.resolve(os.tmpdir()) + path.sep) && path.basename(resolved).startsWith('companion-runtime-test-'));
    fs.rmSync(resolved, { recursive: true, force: true });
  });
  const runtime = new CompanionRuntime({ directory, host, config, clock: () => T }).initialize();
  return { runtime, directory, host };
}
async function populated(t, host = syntheticHost()) {
  const found = fixture(t, host);
  EVENTS.forEach(event => found.runtime.recordEvent(event));
  assert.equal((await found.runtime.extractOnce(T)).status, 'complete');
  assert.equal((await found.runtime.archiveOnce(T)).status, 'complete');
  return found;
}

test('blank runtime initializes four empty profiles and no fabricated mind', async t => {
  const { runtime } = fixture(t, {});
  const context = runtime.context();
  assert.deepEqual(Object.keys(context.profile), ['SOUL', 'USER', 'MEMORY', 'MIND']);
  assert.deepEqual(context.memories, []); assert.deepEqual(context.mind.focuses, []);
  assert.equal(runtime.config.proactive.enabled, true);
  assert.equal((await runtime.proactiveTick(T)).status, 'unconfigured');
});

test('events -> extraction -> full replay -> own memory -> MIND writeback -> context -> proactive companion loop', async t => {
  const delivered = [];
  const { runtime } = await populated(t, syntheticHost({ onDeliver: request => delivered.push(request) }));
  const result = await runtime.reflect(T); assert.equal(result.committed, true);
  const context = runtime.context('纸模型');
  assert.equal(context.memories.length, 2);
  assert.ok(context.memories.some(item => item.epistemicStatus === 'subjective'));
  assert.equal(context.mind.focuses[0].epistemicStatus, 'intention');
  assert.ok(context.evidenceSources.some(item => item.role === 'assistant'));
  assert.ok(context.evidenceSources.some(item => item.epistemicStatus === 'subjective'));
  assert.equal((await runtime.proactiveTick(T)).status, 'sent');
  assert.equal(delivered.length, 1);
  assert.equal((await runtime.proactiveTick(later(T, 1))).status, 'quiet');
});

test('restart preserves mind, sync cursor and stable working profiles', async t => {
  const { runtime, directory, host } = await populated(t);
  const file = path.join(directory, 'profiles/mind.md');
  fs.appendFileSync(file, '\n虚构自定义工作规则\n'); const stable = fs.readFileSync(file, 'utf8');
  await runtime.reflect(T);
  const revision = runtime.mindStore.load().evidenceRevision;
  const restarted = new CompanionRuntime({ directory, host, clock: () => T }).initialize();
  assert.equal(restarted.mindStore.load().evidenceRevision, revision);
  assert.equal(restarted.context('纸模型').mind.focuses.length, 1);
  assert.equal(fs.readFileSync(file, 'utf8'), stable);
  assert.match(fs.readFileSync(path.join(directory, 'mind/mind-state.md'), 'utf8'), /纸模型/);
});

test('scheduled self-review needs no new message and no new evidence', async t => {
  const causes = [];
  const { runtime } = await populated(t, syntheticHost({ onReflect: context => causes.push(context.cause) }));
  await runtime.reflect(T); const revision = runtime.mindStore.load().evidenceRevision;
  assert.equal((await runtime.reflect(later(T, 2))).committed, true);
  assert.deepEqual(causes, ['evidence_changed', 'self_review_due']);
  assert.equal(runtime.mindStore.load().evidenceRevision, revision);
});

test('source revocation crosses stores, removes recall and stops unsupported contact', async t => {
  const delivered = [];
  const { runtime } = await populated(t, syntheticHost({ onDeliver: request => delivered.push(request) }));
  await runtime.reflect(T); runtime.revokeSource(EVENTS[0].id, later(T, 0.1));
  const context = runtime.context('纸模型');
  assert.equal(context.memories.filter(item => item.epistemicStatus === 'reported').length, 0);
  assert.equal(context.mind.focuses.length, 0);
  assert.equal((await runtime.proactiveTick(later(T, 1))).status, 'quiet');
  assert.equal(delivered.length, 0);
});

test('record identity and callback scope cannot cross runtimes', t => {
  const { runtime } = fixture(t);
  assert.throws(() => runtime.recordEvent({ ...EVENTS[0], scope: 'another' }), /SCOPE_MISMATCH/);
  runtime.recordEvent(EVENTS[0]);
  assert.equal(runtime.recordEvent(EVENTS[0]).recorded, false);
  assert.throws(() => runtime.recordEvent({ ...EVENTS[0], text: 'conflicting text' }), /EVENT_ID_CONFLICT/);
});

test('memory mutation during reflection rejects stale writeback', async t => {
  let runtime;
  const host = syntheticHost();
  host.reflect = context => { runtime.revokeSource(EVENTS[0].id, T); return reflectionDraft(context); };
  ({ runtime } = await populated(t, host));
  await assert.rejects(runtime.reflect(T), /MEMORY_CHANGED|STORE_CONFLICT/);
  assert.equal(runtime.context('纸模型').mind.focuses.length, 0);
});

test('revocation during composition cannot send ready content', async t => {
  let runtime; const delivered = [];
  const host = syntheticHost({ onDeliver: request => delivered.push(request) });
  host.compose = () => {
    runtime.revokeSource(EVENTS[0].id, T);
    return { send: true, reason: '虚构发送决定', text: '虚构内容' };
  };
  ({ runtime } = await populated(t, host)); await runtime.reflect(T);
  const result = await runtime.proactiveTick(T);
  assert.equal(result.status, 'quiet'); assert.equal(delivered.length, 0);
});

test('finite scheduler pass works without any configured cognitive callback', async t => {
  const { runtime } = fixture(t, {}); const result = await runtime.tick(T);
  assert.equal(result.extraction.status, 'unconfigured'); assert.equal(result.archive.status, 'unconfigured');
  assert.equal(result.reflection.reason, 'reflect_callback_required'); assert.equal(result.proactive.status, 'unconfigured');
});

test('new user activity during composition cancels contact before transport', async t => {
  let runtime; const delivered = [];
  const host = syntheticHost({ onDeliver: request => delivered.push(request) });
  host.compose = () => {
    runtime.recordEvent({ id: 'new-user', role: 'user', sessionId: 'new-session', at: T, text: '虚构：现在正在交谈。' });
    return { send: true, reason: '虚构发送决定', text: '虚构内容' };
  };
  ({ runtime } = await populated(t, host)); await runtime.reflect(T);
  const result = await runtime.proactiveTick(T);
  assert.equal(result.status, 'quiet'); assert.equal(delivered.length, 0);
});

test('runtime data cannot equal, contain or sit inside the package source directory', () => {
  const source = path.dirname(fileURLToPath(import.meta.url));
  const missingChild = path.join(source, `synthetic-forbidden-data-${process.pid}-${Date.now()}`);
  assert.equal(fs.existsSync(missingChild), false);
  for (const directory of [source, path.dirname(source), missingChild]) {
    assert.throws(() => new CompanionRuntime({ directory, host: {} }), /SOURCE_DATA_DIRECTORY_OVERLAP/);
  }
  assert.equal(fs.existsSync(missingChild), false, 'overlap must be rejected before creating data');
});

test('source/data overlap through a directory alias or Windows junction is rejected before writing', t => {
  const source = path.dirname(fileURLToPath(import.meta.url));
  const directory = fs.mkdtempSync(path.join(os.tmpdir(), 'companion-boundary-test-'));
  t.after(() => {
    const resolved = path.resolve(directory), root = path.resolve(os.tmpdir());
    assert.ok(resolved.startsWith(root + path.sep) && path.basename(resolved).startsWith('companion-boundary-test-'));
    fs.rmSync(resolved, { recursive: true, force: true });
  });
  const alias = path.join(directory, 'source-alias');
  fs.symlinkSync(source, alias, process.platform === 'win32' ? 'junction' : 'dir');
  const name = `synthetic-forbidden-data-${process.pid}-${Date.now()}`;
  assert.throws(() => new CompanionRuntime({ directory: path.join(alias, 'missing-parent', name), host: {} }), /SOURCE_DATA_DIRECTORY_OVERLAP/);
  assert.equal(fs.existsSync(path.join(source, 'missing-parent', name)), false);
  const parentAlias = path.join(directory, 'source-parent-alias');
  fs.symlinkSync(path.dirname(source), parentAlias, process.platform === 'win32' ? 'junction' : 'dir');
  assert.throws(() => new CompanionRuntime({ directory: parentAlias, host: {} }), /SOURCE_DATA_DIRECTORY_OVERLAP/);
});

test('initialization rechecks an ancestor alias changed after construction', t => {
  const source = path.dirname(fileURLToPath(import.meta.url));
  const directory = fs.mkdtempSync(path.join(os.tmpdir(), 'companion-boundary-test-'));
  t.after(() => {
    const resolved = path.resolve(directory), root = path.resolve(os.tmpdir());
    assert.ok(resolved.startsWith(root + path.sep) && path.basename(resolved).startsWith('companion-boundary-test-'));
    fs.rmSync(resolved, { recursive: true, force: true });
  });
  const holder = path.join(directory, 'holder'); fs.mkdirSync(holder);
  const name = `synthetic-forbidden-data-${process.pid}-${Date.now()}`;
  const runtime = new CompanionRuntime({ directory: path.join(holder, name), host: {} });
  fs.rmdirSync(holder);
  fs.symlinkSync(source, holder, process.platform === 'win32' ? 'junction' : 'dir');
  assert.throws(() => runtime.initialize(), /SOURCE_DATA_DIRECTORY_OVERLAP/);
  assert.equal(fs.existsSync(path.join(source, name)), false);
});

test('Windows case and extended-length variants identify the same protected source directory', { skip: process.platform !== 'win32' }, () => {
  const source = path.dirname(fileURLToPath(import.meta.url));
  const mixedCase = [...source].map((char, index) => index % 2 ? char.toUpperCase() : char.toLowerCase()).join('');
  assert.throws(() => new CompanionRuntime({ directory: mixedCase, host: {} }), /SOURCE_DATA_DIRECTORY_OVERLAP/);
  assert.throws(() => new CompanionRuntime({ directory: path.toNamespacedPath(source), host: {} }), /SOURCE_DATA_DIRECTORY_OVERLAP/);
});
