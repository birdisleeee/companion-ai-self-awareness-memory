import fs from 'node:fs';
import os from 'node:os';
import path from 'node:path';
import assert from 'node:assert/strict';
import { attachMemory } from './existing-agent.mjs';
import { AT, FIRST_EVENTS, CORRECTION_EVENT, memoryId, syntheticMemoryTask } from './memory-host.mjs';

const directory = fs.mkdtempSync(path.join(os.tmpdir(), 'memory-only-example-'));
try {
  const requests = [];
  const runTask = (request, options) => {
    assert.ok(options.signal instanceof AbortSignal); requests.push(request.task); return syntheticMemoryTask(request);
  };
  let bridge = attachMemory({ directory, runTask, clock: () => AT });
  let runtime = bridge.runtime;
  FIRST_EVENTS.forEach(event => runtime.recordEvent(event));
  const first = await runtime.maintain(AT);
  assert.equal(first.archive.status, 'complete'); assert.equal(first.integration.status, 'complete');
  const stableMind = fs.readFileSync(path.join(directory, 'profiles/mind.md'), 'utf8');
  runtime.recordEvent(CORRECTION_EVENT);
  const corrected = await runtime.maintain(CORRECTION_EVENT.at);
  assert.equal(corrected.integration.links, 1);
  bridge = attachMemory({ directory, runTask, clock: () => AT }); runtime = bridge.runtime;
  const view = runtime.context('标本盒');
  assert.ok(view.memories.some(item => item.id === memoryId(CORRECTION_EVENT)));
  assert.equal(view.relations[0].kind, 'corrects');
  assert.ok(view.memories.some(item => item.epistemicStatus === 'subjective'));
  assert.equal(runtime.readSource(FIRST_EVENTS[0].id).text, FIRST_EVENTS[0].text);
  const request = runtime.requestParts('蓝色');
  assert.equal(request.instructions.MIND, stableMind);
  assert.equal(request.memoryData.relations.length, 1);
  // This fake existing Agent consumes the assembled data; no provider is called.
  const reply = request.memoryData.relations.some(item => item.kind === 'corrects')
    ? '合成回执：先前蓝色的报告已被绿色订正，旧原话仍可回读。' : '合成回执：未读取到订正。';
  assert.match(reply, /绿色订正/);
  const tick = await bridge.runDue(CORRECTION_EVENT.at);
  assert.deepEqual(tick.results.map(item => item.lane), ['extract', 'archive', 'integrate']);
  const repeated = await bridge.runDue(CORRECTION_EVENT.at);
  assert.ok(repeated.results.every(item => item.status === 'quiet'));
  for (const optional of ['mind', 'proactive', 'interests']) assert.equal(fs.existsSync(path.join(directory, optional)), false);
  assert.equal(fs.readFileSync(path.join(directory, 'profiles/mind.md'), 'utf8'), stableMind);
  console.log(JSON.stringify({ memoryOnly: true, tasks: [...new Set(requests)], memories: runtime.memoryStore.load().memories.length,
    ownExperience: view.memories.some(item => item.epistemicStatus === 'subjective'), originalSourceReadable: true,
    correctionLoadedAfterRestart: true, requestConsumedBy: 'synthetic existing-Agent double',
    lanes: tick.results.map(item => item.lane), repeatedSlotQuiet: true,
    reflectionStateCreated: false, outboundStateCreated: false, networkOrMessages: 0 }, null, 2));
} finally {
  const resolved = path.resolve(directory), base = path.resolve(os.tmpdir());
  assert.ok(resolved.startsWith(base + path.sep) && path.basename(resolved).startsWith('memory-only-example-'));
  fs.rmSync(resolved, { recursive: true, force: true });
}
