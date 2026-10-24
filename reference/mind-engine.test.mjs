// Entirely synthetic mechanism tests. No persona, private memory, model or service is read.
import test from 'node:test';
import assert from 'node:assert/strict';
import fs from 'node:fs';
import path from 'node:path';
import os from 'node:os';
import {
  createState, addEvidence, invalidateEvidence, prepareReflection, applyReflection,
  mindContext, renderMind, FileMindStore, reflectOnce
} from './mind-engine.mjs';

const T = '2030-01-01T00:00:00.000Z';
const later = (at, hours) => new Date(Date.parse(at) + hours * 3600000).toISOString();
function seed(at = T) {
  return addEvidence(createState(at), { id: 'event_A', kind: 'event', text: '虚构：一起讨论了一个尚未想明白的问题。', sourceRefs: [] }, at);
}
function item(at, patch = {}) {
  return { id: 'interest_A', text: '虚构：我想比较这个问题的两种解释。', sourceRefs: ['event_A'],
    epistemicStatus: 'intention', status: 'active',
    nextStep: { kind: 'compare', note: '先回看已有材料，不发送消息。' }, nextReviewAt: later(at, 1), ...patch };
}
function draft(context, patch = {}) {
  return { baseRevision: context.baseRevision, evidenceRevision: context.evidenceRevision,
    reason: '虚构：继续理解一个有依据的问题。', focuses: [item(context.at)],
    selfUnderstanding: [], openQuestions: [], summary: '虚构：保留一个可修订的关注。',
    nextReviewAt: later(context.at, 1), ...patch };
}
function pure(state, at, patch = {}) {
  const ready = prepareReflection(state, at); assert.equal(ready.ready, true);
  return { ready, output: applyReflection(state, ready.ticket, draft(ready.context, patch), at) };
}
function fixture(t, initial = seed()) {
  const directory = fs.mkdtempSync(path.join(os.tmpdir(), 'mind-mechanism-synthetic-'));
  t.after(() => {
    const absolute = path.resolve(directory), base = path.resolve(os.tmpdir()) + path.sep;
    assert.ok(absolute.startsWith(base) && path.basename(absolute).startsWith('mind-mechanism-synthetic-'));
    fs.rmSync(absolute, { recursive: true, force: true });
  });
  const store = new FileMindStore(directory); store.initialize(initial);
  return { store, directory };
}

test('空白架构不虚构经历、不调用反思、不启动主动陪伴', async t => {
  const { store } = fixture(t, createState(T));
  let calls = 0;
  const result = await reflectOnce(store, () => { calls++; }, () => T);
  assert.equal(result.reason, 'empty'); assert.equal(calls, 0);
  assert.deepEqual(store.context().focuses, []);
});

test('自动反思直接写回并在重载后影响下一轮上下文，无人工批准', async t => {
  const { store, directory } = fixture(t);
  fs.writeFileSync(path.join(directory, 'soul.md'), '虚构固定人格，禁止改动');
  fs.writeFileSync(path.join(directory, 'user.md'), '虚构用户模板');
  fs.writeFileSync(path.join(directory, 'memory.md'), '虚构索引模板');
  fs.writeFileSync(path.join(directory, 'mind.md'), '虚构稳定心智工作规则，动态状态不得覆盖');
  const result = await reflectOnce(store, context => draft(context), () => T);
  assert.equal(result.committed, true);
  const reload = new FileMindStore(directory);
  assert.equal(reload.context().focuses[0].nextStep.kind, 'compare');
  assert.match(fs.readFileSync(path.join(directory, 'mind-state.md'), 'utf8'), /比较这个问题/);
  assert.equal(fs.readFileSync(path.join(directory, 'soul.md'), 'utf8'), '虚构固定人格，禁止改动');
  assert.equal(fs.readFileSync(path.join(directory, 'user.md'), 'utf8'), '虚构用户模板');
  assert.equal(fs.readFileSync(path.join(directory, 'memory.md'), 'utf8'), '虚构索引模板');
  assert.equal(fs.readFileSync(path.join(directory, 'mind.md'), 'utf8'), '虚构稳定心智工作规则，动态状态不得覆盖');
  assert.equal(reload.load().evidence.length, 1);
});

test('没有新输入也能自驱到期复思，改理解或主动放下，而不是发消息', async t => {
  const { store } = fixture(t);
  await reflectOnce(store, c => draft(c), () => T);
  const evidenceRevision = store.load().evidenceRevision;
  await reflectOnce(store, c => {
    assert.equal(c.cause, 'self_review_due');
    return draft(c, { focuses: [item(c.at, { status: 'dropped' })], summary: '虚构：这条线索暂时放下。' });
  }, () => later(T, 1));
  assert.equal(store.load().evidenceRevision, evidenceRevision);
  assert.equal(store.context().focuses.length, 0);
  assert.equal(store.load().mind.closedThreads[0].status, 'dropped');
  assert.equal(prepareReflection(store.load(), later(T, 10)).reason, 'quiet');
});

test('相同理解没有变化会退避，条目时刻不能绕过全局退避', () => {
  const first = pure(seed(), T).output.state;
  const second = pure(first, later(T, 1)).output.state;
  assert.equal(second.mind.unchangedCycles, 1);
  assert.equal(second.mind.nextReviewAt, later(T, 3));
  assert.equal(second.mind.focuses[0].nextReviewAt, later(T, 3));
  assert.equal(prepareReflection(second, later(T, 2)).ready, false);
});

test('旧MIND不能作为事实来源，伪造来源/事实标签/外部动作整批拒绝', () => {
  const state = seed(), before = JSON.stringify(state), ready = prepareReflection(state, T);
  for (const bad of [
    item(T, { sourceRefs: ['mind_previous'] }),
    item(T, { epistemicStatus: 'fact' }),
    item(T, { nextStep: { kind: 'send_message', note: '越权动作' } }),
    item(T, { hiddenPermission: true }),
    item(T, { text: 'x'.repeat(1201) })
  ]) assert.throws(() => applyReflection(state, ready.ticket, draft(ready.context, { focuses: [item(T), bad] }), T));
  assert.equal(JSON.stringify(state), before);
});

test('撤回来源穿透派生记忆与MIND，摘要撤回且下一次不能复活旧来源', () => {
  let state = addEvidence(seed(), { id: 'memory_A', kind: 'memory', text: '虚构已确认记忆。', sourceRefs: ['event_A'] }, T);
  state = pure(state, T, { focuses: [item(T, { sourceRefs: ['memory_A'] })] }).output.state;
  state = invalidateEvidence(state, 'event_A', later(T, 0.1));
  assert.equal(state.evidence.filter(e => e.active).length, 0);
  assert.equal(mindContext(state).focuses.length, 0); assert.equal(state.mind.summary, '');
  assert.doesNotMatch(renderMind(state), /我想比较/);
  const ready = prepareReflection(state, later(T, 1));
  assert.equal(ready.context.evidence.length, 0);
  assert.throws(() => applyReflection(state, ready.ticket, draft(ready.context), later(T, 1)), /INVALID_SOURCE/);
});

test('迟到反思不能覆盖纠正后的证据或MIND', async t => {
  const { store } = fixture(t);
  await assert.rejects(reflectOnce(store, c => {
    const state = store.load(); store.commit(state.revision, invalidateEvidence(state, 'event_A', T));
    return draft(c);
  }, () => T), /STORE_CONFLICT/);
  assert.equal(store.context().focuses.length, 0);
  assert.equal(store.load().evidence[0].active, false);
});

test('纯状态机重复提交同批次幂等；证据版本变化拒绝旧草稿', () => {
  const state = seed(), { ready, output } = pure(state, T);
  const duplicate = applyReflection(output.state, ready.ticket, draft(ready.context), T);
  assert.equal(duplicate.committed, false); assert.equal(duplicate.state.revision, output.state.revision);
  const changed = addEvidence(state, { id: 'event_B', kind: 'event', text: '虚构新证据', sourceRefs: [] }, T);
  assert.throws(() => applyReflection(changed, ready.ticket, draft(ready.context), T), /STALE_REFLECTION/);
});

test('坏草稿不能部分写回MIND，失败尝试仍占冷却和预算', async t => {
  const { store } = fixture(t), before = store.load().mind;
  let calls = 0;
  await assert.rejects(reflectOnce(store, c => { calls++; return draft(c, { focuses: [item(T, { sourceRefs: ['fake'] })] }); }, () => T));
  assert.deepEqual(store.load().mind, before);
  const result = await reflectOnce(store, () => { calls++; }, () => later(T, 0.1));
  assert.equal(result.reason, 'cooldown'); assert.equal(calls, 1);
  assert.equal(store.load().audit.filter(a => a.type === 'reflection_started').length, 1);
});

test('失败请求也受滚动24h最多4次限制，不因cron反复触发无限重试', async t => {
  const { store } = fixture(t);
  for (let n = 0; n < 4; n++) await assert.rejects(reflectOnce(store, () => { throw new Error('虚构失败'); }, () => later(T, n)));
  const result = await reflectOnce(store, () => { throw new Error('预算外不得调用'); }, () => later(T, 4));
  assert.equal(result.reason, 'budget');
});

test('并行tick先占用再调用，第二个不会重复反思', async t => {
  const { store } = fixture(t);
  let release, calls = 0;
  const gate = new Promise(resolve => { release = resolve; });
  const first = reflectOnce(store, async c => { calls++; await gate; return draft(c); }, () => T);
  const second = await reflectOnce(store, () => { calls++; }, () => T);
  assert.equal(second.reason, 'cooldown'); release();
  assert.equal((await first).committed, true); assert.equal(calls, 1);
});

test('回调超时取消且晚回结果不写入；完成时钟也参与过期核验', async t => {
  const { store } = fixture(t);
  let receivedSignal;
  await assert.rejects(reflectOnce(store, (c, signal) => {
    receivedSignal = signal; return new Promise(resolve => setTimeout(() => resolve(draft(c)), 30));
  }, () => T, { reflectionTimeoutMs: 10 }), /REFLECTION_TIMEOUT/);
  assert.equal(receivedSignal.aborted, true);
  await new Promise(resolve => setTimeout(resolve, 40));
  assert.equal(store.context().focuses.length, 0);
  let ticks = 0;
  await assert.rejects(reflectOnce(store, c => draft(c), () => {
    ticks++; return ticks === 1 ? later(T, 1) : later(T, 1.1);
  }), /EXPIRED_REFLECTION/);
});

test('失落或被篡改的动态投影能从canonical状态重建', async t => {
  const { store, directory } = fixture(t);
  await reflectOnce(store, c => draft(c), () => T);
  const file = path.join(directory, 'mind-state.md');
  fs.writeFileSync(file, '虚构错误投影');
  const expected = renderMind(store.load()); assert.equal(fs.readFileSync(file, 'utf8'), expected);
  fs.unlinkSync(file); store.context(); assert.equal(fs.readFileSync(file, 'utf8'), expected);
});

test('状态提交后投影写失败不丢MIND；下次load修复', t => {
  const { store, directory } = fixture(t);
  const next = pure(store.load(), T).output.state;
  const file = path.join(directory, 'mind-state.md'); fs.unlinkSync(file); fs.mkdirSync(file);
  assert.throws(() => store.commit(next.revision - 1, next));
  assert.equal(store.read().mind.revision, next.mind.revision);
  fs.rmdirSync(file); assert.equal(store.load().mind.revision, next.mind.revision);
  assert.match(fs.readFileSync(file, 'utf8'), /比较这个问题/);
});

test('已放下的议题留给反思查看，无新来源不得重开同ID', () => {
  const state = pure(seed(), T, { focuses: [item(T, { status: 'dropped' })] }).output.state;
  const fresh = addEvidence(state, { id: 'event_B', kind: 'event', text: '虚构另一个事件。', sourceRefs: [] }, later(T, 1));
  const ready = prepareReflection(fresh, later(T, 1));
  assert.equal(ready.context.closedThreads[0].id, 'interest_A');
  assert.throws(() => applyReflection(fresh, ready.ticket, draft(ready.context), later(T, 1)), /CLOSED_THREAD_NEEDS_NEW_SOURCE/);
  const reopened = draft(ready.context, { focuses: [item(later(T, 1), { sourceRefs: ['event_A', 'event_B'] })] });
  assert.equal(applyReflection(fresh, ready.ticket, reopened, later(T, 1)).committed, true);
});

test('复查期限和每轮关注数量由机制限制而非模型自行扩大', () => {
  const state = seed(), ready = prepareReflection(state, T);
  assert.throws(() => prepareReflection(state, T, { reflectionTimeoutMs: 3600001 }), /INVALID_POLICY/);
  assert.throws(() => applyReflection(state, ready.ticket, draft(ready.context, { nextReviewAt: T }), T), /INVALID_REVIEW_TIME/);
  assert.throws(() => applyReflection(state, ready.ticket, draft(ready.context, { focuses: [1, 2, 3, 4].map(n => item(T, { id: `focus_${n}` })) }), T), /ITEM_LIMIT/);
});
