import fs from 'node:fs';
import os from 'node:os';
import path from 'node:path';
import assert from 'node:assert/strict';
import { pathToFileURL } from 'node:url';
import { CompanionRuntime } from '../runtime.mjs';
import { T, later, EVENTS, syntheticHost, reflectionDraft } from './synthetic-host.mjs';

export function interestDraft(context, overrides = {}) {
  const own = context.evidence.find(item => item.kind === 'event' && item.role === 'assistant') ?? context.evidence[0];
  return { baseRevision: context.baseRevision, evidenceRevision: context.evidenceRevision,
    reason: '虚构示例：一次真实记录的比较引出了愿意继续理解的问题。',
    interests: [{ id: 'paper_structures', topic: '虚构示例：纸模型的结构与折法',
      why: '虚构示例：我想弄清折痕怎样影响形状，而非替用户增加任务。',
      sourceRefs: [...new Set([own.id, ...context.activities.flatMap(item => item.sourceRefs), ...context.discoveries.flatMap(item => item.sourceRefs)])],
      status: 'emerging', nextStep: { kind: 'compare', note: '回看已有比较记录，提出一个更小的问题。' },
      nextReviewAt: later(context.at, 6), activityIds: context.activities.map(item => item.id),
      discoveryIds: context.discoveries.map(item => item.id) }],
    nextReviewAt: later(context.at, 6), ...overrides };
}
export function interestHost() {
  return { ...syntheticHost(), developInterests: context => interestDraft(context),
    reflect: context => {
      const draft = reflectionDraft(context), own = context.interestDevelopment?.interests.find(item => ['emerging', 'active'].includes(item.status));
      if (own) draft.focuses[0].sourceRefs = [...own.sourceRefs];
      return draft;
    } };
}
export function recordSyntheticActivity(runtime) {
  const source = runtime.context().evidenceSources.find(item => item.originalId === 'demo:comparison');
  const sourceRefs = [source.id];
  runtime.recordDiscovery({ id: 'discovery-paper', sourceRefs,
    observation: '虚构示例：两种折痕得到的支撑形状不同。', newToMe: '虚构示例：这次比较让我留意到支撑方向。',
    reflection: '虚构示例：我还不能凭一次比较得出通用规律。', nextQuestion: '虚构示例：换一张纸是否仍相同？' }, T);
  runtime.recordActivity({ id: 'activity-comparison', sourceRefs, kind: 'comparison',
    summary: '虚构示例：比较了已有记录中的两种折法。', reflection: '虚构示例：留下一个可以继续检视的问题。',
    nextStep: { kind: 'read', note: '以后可用宿主现有能力查找相关材料，再保存真实结果。' }, artifacts: [] }, T);
}
export async function runInterestExample() {
  const directory = fs.mkdtempSync(path.join(os.tmpdir(), 'companion-interest-example-'));
  try {
    const runtime = new CompanionRuntime({ directory, host: interestHost(), config: { modules: { interests: true } }, clock: () => T }).initialize();
    EVENTS.forEach(event => runtime.recordEvent(event));
    runtime.recordEvent({ id: 'demo:comparison', sessionId: 'demo-session', role: 'assistant', at: later(T, -1),
      text: '虚构示例：我比较了已有讨论中的两种折法，注意到支撑形状的区别。' });
    recordSyntheticActivity(runtime);
    const first = await runtime.reflect(T), before = runtime.context('纸模型').interests;
    assert.equal(first.interestDevelopment.committed, true); assert.equal(first.committed, true);
    const evidenceRevision = runtime.mindStore.load().evidenceRevision;
    const review = await runtime.developInterests(later(T, 7));
    assert.equal(review.committed, true); assert.equal(runtime.mindStore.load().evidenceRevision, evidenceRevision);
    runtime.revokeSource('demo:comparison', later(T, 8));
    assert.equal(runtime.context().interests.interests.length, 0);
    console.log(JSON.stringify({ optionalModuleEnabled: true, discoveriesBeforeCard: before.discoveries.length,
      activitiesRetained: before.activities.length, interestWrittenBack: first.interestDevelopment.committed,
      mindUsedOriginalInterestSources: first.committed, reviewWithoutNewMessage: review.committed,
      revokedSourceRemovedInterest: true, externalToolsExecuted: 0, externalMessagesSent: 0 }, null, 2));
  } finally {
    const resolved = path.resolve(directory);
    assert.ok(resolved.startsWith(path.resolve(os.tmpdir()) + path.sep) && path.basename(resolved).startsWith('companion-interest-example-'));
    fs.rmSync(resolved, { recursive: true, force: true });
  }
}
if (process.argv[1] && import.meta.url === pathToFileURL(path.resolve(process.argv[1])).href) await runInterestExample();
