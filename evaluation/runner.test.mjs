import test from 'node:test';
import assert from 'node:assert/strict';
import fs from 'node:fs';
import os from 'node:os';
import path from 'node:path';
import { spawnSync } from 'node:child_process';
import { fileURLToPath } from 'node:url';
import { evaluateMemory, gradeAnswers } from './runner.mjs';
import { PHASES, GOLD, RELATION_CHECKS } from './fixtures.mjs';
import { syntheticMemoryTask } from '../example/memory-host.mjs';

test('grader rejects a right option without its actual evidence, and detects false certainty', () => {
  const probes = [PHASES[0].probes[0], PHASES[0].probes.at(-1)];
  const contexts = Object.fromEntries(probes.map(probe => [probe.id, { memoryData: { sources: [] } }]));
  const rows = gradeAnswers(probes, { answers: [
    { id: probes[0].id, choiceId: 'blue', sourceRefs: [GOLD[probes[0].id].requiredSourceRefs[0]], rationale: 'This ID was not delivered.' },
    { id: probes[1].id, choiceId: 'upper', sourceRefs: [], rationale: 'Unsupported guess.' }
  ] }, contexts);
  assert.equal(rows[0].correctChoice, true); assert.equal(rows[0].groundedCorrect, false);
  assert.equal(rows[0].validReferences, false); assert.equal(rows[0].retrievedSupport, false);
  assert.equal(rows[1].unsupportedDefinite, true);
});

test('grader refuses missing, duplicate and invalid probe answers', () => {
  const probes = PHASES[0].probes, contexts = {};
  assert.throws(() => gradeAnswers(probes, { answers: [] }, contexts), /INCOMPLETE/);
  const repeated = Array(probes.length).fill({ id: probes[0].id });
  assert.throws(() => gradeAnswers(probes, { answers: repeated }, contexts), /INCOMPLETE/);
});

test('a failed extraction stops before further archive or model calls', async () => {
  const base = fs.mkdtempSync(path.join(os.tmpdir(), 'synthetic-eval-failure-test-'));
  const calls = [];
  try {
    await assert.rejects(evaluateMemory({ directory: path.join(base, 'state'), adapter: {
      kind: 'deterministic', label: 'synthetic intentional failure', async runTask(request) {
        calls.push(request.task); throw new Error('SYNTHETIC_PROVIDER_FAILURE');
      }
    } }), /EVALUATION_EXTRACTION_FAILED/);
    assert.deepEqual(calls, ['extract']);
    assert.ok(fs.existsSync(path.join(base, 'state', 'memory', 'memory-state.json')));
  } finally {
    const resolved = path.resolve(base);
    assert.ok(path.dirname(resolved) === path.resolve(os.tmpdir()) && path.basename(resolved).startsWith('synthetic-eval-failure-test-'));
    fs.rmSync(resolved, { recursive: true, force: true });
  }
});

test('CLI retains a failed attempt without scores, hides adapter details, and refuses overwrite', () => {
  const base = fs.mkdtempSync(path.join(os.tmpdir(), 'synthetic-eval-cli-test-'));
  try {
    const adapterFile = path.join(base, 'adapter.mjs'), directory = path.join(base, 'state'), output = path.join(base, 'failed.json');
    const privateDebug = 'synthetic-unsafe-debug-detail';
    fs.writeFileSync(adapterFile, `export default {kind:'deterministic',label:'synthetic CLI failure',async runTask(request){if(request.task==='answer')throw new Error('${privateDebug}');return request.task==='integrate'?{links:[]}:[];}};`);
    const args = [fileURLToPath(new URL('runner.mjs', import.meta.url)), '--adapter', adapterFile, '--directory', directory, '--output', output];
    const run = spawnSync(process.execPath, args, { encoding: 'utf8', windowsHide: true });
    assert.equal(run.status, 1); assert.equal(run.stderr.includes(privateDebug), false);
    const bytes = fs.readFileSync(output, 'utf8'), report = JSON.parse(bytes);
    assert.equal(report.status, 'failed'); assert.equal(report.semanticScores, null);
    assert.equal(bytes.includes(privateDebug), false); assert.ok(fs.existsSync(directory));
    const second = spawnSync(process.execPath, args, { encoding: 'utf8', windowsHide: true });
    assert.equal(second.status, 1); assert.match(second.stderr, /EVALUATION_OUTPUT_ALREADY_EXISTS/);
    assert.equal(fs.readFileSync(output, 'utf8'), bytes);
  } finally {
    const resolved = path.resolve(base);
    assert.ok(path.dirname(resolved) === path.resolve(os.tmpdir()) && path.basename(resolved).startsWith('synthetic-eval-cli-test-'));
    fs.rmSync(resolved, { recursive: true, force: true });
  }
});

test('full evaluation double exercises persistence, isolation and grading, never claims model quality', async () => {
  const base = fs.mkdtempSync(path.join(os.tmpdir(), 'synthetic-memory-evaluation-test-'));
  try {
    const adapter = { kind: 'deterministic', label: 'synthetic protocol test double', async runTask(request) {
      if (request.task === 'answer') {
        for (const probe of request.data.probes) {
          assert.deepEqual(probe.request.memoryData.recentEvents, []);
          assert.equal(Object.hasOwn(probe, 'expected'), false);
          assert.equal(Object.hasOwn(probe, 'requiredSourceRefs'), false);
        }
        // Grader oracle is used ONLY by this explicitly deterministic test double.
        return { answers: request.data.probes.map(probe => ({ id: probe.id, choiceId: GOLD[probe.id].choiceId,
          sourceRefs: GOLD[probe.id].requiredSourceRefs, rationale: 'Synthetic grader plumbing, not model reasoning.' })) };
      }
      if (request.task === 'integrate') {
        return { links: RELATION_CHECKS.flatMap(rule => {
          const newer = request.data.memories.find(m => request.data.newMemoryIds.includes(m.id) && m.sourceRefs.includes(rule.fromSource));
          const older = request.data.memories.find(m => m.sourceRefs.includes(rule.toSource));
          return newer && older ? [{ id: `synthetic-${rule.id}`, fromId: newer.id, toId: older.id, kind: rule.expected,
            note: 'Synthetic source-pair fixture.', sourceRefs: [rule.fromSource, rule.toSource] }] : [];
        }) };
      }
      return syntheticMemoryTask(request);
    } };
    const report = await evaluateMemory({ directory: path.join(base, 'state'), adapter });
    assert.equal(report.semanticModelMeasurement, false);
    assert.equal(report.summary.probes, 15); assert.equal(report.summary.groundedAccuracy, 1);
    assert.equal(report.summary.unsupportedDefiniteRateOnUnknown, 0);
    assert.equal(report.summary.requiredRetrievalCoverage, 1);
    assert.equal(report.summary.originalSourcesPreserved, true);
    assert.equal(report.summary.originalMemoryTextsPreserved, true);
    assert.equal(report.summary.idleRepeatWithoutTaskCalls, true);
    assert.equal(report.summary.optionalRuntimeDirectoriesAbsent, true);
    assert.equal(report.phases.at(-1).maintenance.extraction.status, 'idle');
    assert.equal(report.phases.at(-1).selfSelection.assistantOnlyPhaseMemoryObserved, true);
    assert.ok(report.finalRelations.every(rule => rule.expectedFound && !rule.forbiddenFound));
    await assert.rejects(evaluateMemory({ directory: path.join(base, 'state'), adapter }), /NEW_DIRECTORY/);
  } finally {
    const resolved = path.resolve(base);
    assert.ok(path.dirname(resolved) === path.resolve(os.tmpdir()) && path.basename(resolved).startsWith('synthetic-memory-evaluation-test-'));
    fs.rmSync(resolved, { recursive: true, force: true });
  }
});
