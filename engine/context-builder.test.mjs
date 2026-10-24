import test from 'node:test';
import assert from 'node:assert/strict';
import { buildReflectionContext, validateReflectionSources } from './context-builder.mjs';

const evidence = (id, kind = 'event', sourceRefs = [], text = id, day = 1) => ({
  id, kind, sourceRefs, text, active: true, at: `2026-01-${String(day).padStart(2, '0')}T00:00:00.000Z`
});
function context(items, focuses = []) {
  return { baseRevision: 7, evidenceRevision: 9, cause: 'self_review_due',
    currentMind: { focuses, selfUnderstanding: [], openQuestions: [], summary: '' },
    evidence: items, closedThreads: [], evidenceSources: items.map(item => ({ id: item.id, kind: item.kind, role: 'user' })) };
}
const focus = (sourceRefs, status = 'active') => ({ id: 'synthetic-focus', text: 'A synthetic question.', sourceRefs, status });

test('optional module requirements preserve their original source chain within the shared evidence budget', () => {
  const input = context([evidence('origin'), evidence('interest-memory', 'memory', ['origin']), evidence('recent')]);
  const result = buildReflectionContext(input, { maxEvidenceItems: 2, requiredSourceRefs: ['interest-memory'] });
  assert.deepEqual(result.allowedSourceIds, ['origin', 'interest-memory']);
  assert.throws(() => buildReflectionContext(input, { maxEvidenceItems: 1, requiredSourceRefs: ['interest-memory'] }), /CONTEXT_BUDGET_EXCEEDED/);
});

test('preserves mandatory active MIND evidence with complete transitive memory lineage', () => {
  const input = context([evidence('origin'), evidence('memory-one', 'memory', ['origin']),
    evidence('memory-two', 'memory', ['memory-one']), evidence('recent', 'event', [], 'recent', 20)], [focus(['memory-two'])]);
  const result = buildReflectionContext(input, { maxEvidenceItems: 3 });
  assert.deepEqual(result.allowedSourceIds, ['origin', 'memory-one', 'memory-two']);
  assert.deepEqual(result.context.currentMind.focuses, input.currentMind.focuses);
});

test('mandatory evidence from all three active lists is retained, resolved entries are not mandatory', () => {
  const input = context([evidence('focus'), evidence('understanding'), evidence('question'), evidence('closed')], [focus(['focus'])]);
  input.currentMind.selfUnderstanding = [{ ...focus(['understanding'], 'waiting'), id: 'understanding' }];
  input.currentMind.openQuestions = [{ ...focus(['question']), id: 'question' }, { ...focus(['closed'], 'resolved'), id: 'resolved' }];
  assert.deepEqual(buildReflectionContext(input, { maxEvidenceItems: 3 }).allowedSourceIds, ['focus', 'understanding', 'question']);
});

test('refuses item or text budgets too small for mandatory evidence instead of trimming its sources', () => {
  const input = context([evidence('origin', 'event', [], '12345'), evidence('memory', 'memory', ['origin'], '67890')], [focus(['memory'])]);
  assert.throws(() => buildReflectionContext(input, { maxEvidenceItems: 1 }), /CONTEXT_BUDGET_EXCEEDED/);
  assert.throws(() => buildReflectionContext(input, { maxEvidenceChars: 9 }), /CONTEXT_BUDGET_EXCEEDED/);
  assert.equal(buildReflectionContext(input, { maxEvidenceItems: 2, maxEvidenceChars: 10 }).allowedSourceIds.length, 2);
});

test('optional evidence prioritizes most recent memories before most recent events within both budgets', () => {
  const input = context([evidence('older-memory', 'memory', [], 'old', 1), evidence('newer-event', 'event', [], 'latest', 22),
    evidence('newer-memory', 'memory', [], 'new', 10), evidence('older-event', 'event', [], 'older', 2)]);
  assert.deepEqual(buildReflectionContext(input, { maxEvidenceItems: 2 }).allowedSourceIds, ['older-memory', 'newer-memory']);
  assert.deepEqual(buildReflectionContext(input, { maxEvidenceItems: 3 }).allowedSourceIds, ['older-memory', 'newer-event', 'newer-memory']);
  assert.deepEqual(buildReflectionContext(input, { maxEvidenceChars: 3 }).allowedSourceIds, ['newer-memory']);
});

test('optional memory and its sources are selected as a complete group or skipped', () => {
  const input = context([evidence('origin'), evidence('older-small-memory', 'memory', [], 'small', 2),
    evidence('newer-memory', 'memory', ['origin'], 'newest', 20), evidence('recent-event', 'event', [], 'event', 22)]);
  assert.deepEqual(buildReflectionContext(input, { maxEvidenceItems: 1 }).allowedSourceIds, ['older-small-memory']);
  assert.deepEqual(buildReflectionContext(input, { maxEvidenceItems: 2 }).allowedSourceIds, ['origin', 'newer-memory']);
});

test('closed-thread ledger and role metadata retain only delivered sources', () => {
  const input = context([evidence('old'), evidence('new', 'event', [], 'new', 20)]);
  input.closedThreads = [{ id: 'old-thread', sourceRefs: ['old'] }, { id: 'new-thread', sourceRefs: ['new'] },
    { id: 'mixed-thread', sourceRefs: ['old', 'new'] }];
  const result = buildReflectionContext(input, { maxEvidenceItems: 1 });
  assert.deepEqual(result.context.closedThreads.map(item => item.id), ['new-thread']);
  assert.deepEqual(result.context.evidenceSources.map(item => item.id), ['new']);
});

test('does not mutate the original context or share mutable nested evidence with it', () => {
  const input = context([evidence('event')], [focus(['event'])]); const original = structuredClone(input);
  const result = buildReflectionContext(input);
  assert.deepEqual(input, original);
  result.context.evidence[0].sourceRefs.push('changed'); result.context.currentMind.focuses[0].text = 'changed';
  assert.deepEqual(input, original);
});

test('source allowlist rejects undelivered references in each reflection list', () => {
  const draft = { focuses: [focus(['allowed'])], selfUnderstanding: [], openQuestions: [] };
  assert.equal(validateReflectionSources(draft, ['allowed']), true);
  for (const name of ['focuses', 'selfUnderstanding', 'openQuestions']) {
    const bad = { focuses: [], selfUnderstanding: [], openQuestions: [], [name]: [focus(['not-delivered'])] };
    assert.throws(() => validateReflectionSources(bad, new Set(['allowed'])), /REFLECTION_SOURCE_NOT_DELIVERED/);
  }
  assert.throws(() => validateReflectionSources({ ...draft, focuses: [{ sourceRefs: [] }] }, ['allowed']), /INVALID_REFLECTION_DRAFT/);
});

test('missing or cyclic lineage fails explicitly; inactive evidence is unavailable', () => {
  assert.throws(() => buildReflectionContext(context([evidence('memory', 'memory', ['missing'])], [focus(['memory'])])), /CONTEXT_SOURCE_MISSING/);
  assert.throws(() => buildReflectionContext(context([evidence('a', 'memory', ['b']), evidence('b', 'memory', ['a'])], [focus(['a'])])), /CONTEXT_LINEAGE_CYCLE/);
  const inactive = evidence('withdrawn'); inactive.active = false;
  assert.throws(() => buildReflectionContext(context([inactive], [focus(['withdrawn'])])), /CONTEXT_SOURCE_MISSING/);
});
