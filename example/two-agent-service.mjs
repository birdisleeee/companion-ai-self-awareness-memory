import fs from 'node:fs';
import os from 'node:os';
import path from 'node:path';
import assert from 'node:assert/strict';
import { openService } from './service-host.mjs';
import { AT, FIRST_EVENTS, CORRECTION_EVENT } from './memory-host.mjs';
import { MEMORY_STAGES } from '../memory-service.mjs';

const directory = fs.mkdtempSync(path.join(os.tmpdir(), 'memory-service-demo-'));
let host;
try {
  const configFile = path.join(directory, 'service.json');
  fs.writeFileSync(configFile, JSON.stringify({ directory: path.join(directory, 'data'),
    agents: ['alpha', 'beta'].map(key => ({ key, identity: { hostId: 'synthetic-host', profileId: `synthetic-${key}` }, timezone: 'UTC' })) }));
  host = openService(configFile); await host.call('initialize');
  for (const key of ['alpha', 'beta']) {
    await host.call('record', { events: FIRST_EVENTS.map(e => ({ ...e, text: `${e.text} [synthetic-private-${key}]` })) }, key);
    const result = await host.call('maintain', { at: AT }, key);
    assert.equal(result.selfProfile.status, 'complete');
    assert.deepEqual(Object.keys(result.stages), MEMORY_STAGES.map(s => s.id));
  }
  await host.call('record', { events: [CORRECTION_EVENT] }, 'alpha');
  await host.call('maintain', { at: CORRECTION_EVENT.at }, 'alpha');
  const expected = await host.call('context', { query: '标本盒' }, 'alpha');
  const firstTasks = host.tasks.length;
  assert.equal((await host.close()).code, 0);
  host = openService(configFile); await host.call('initialize');
  const parts = await host.call('context', { query: '标本盒' }, 'alpha');
  assert.deepEqual(parts, expected);
  // Actual request consumer receives guide + source-backed data after restart.
  const consume = ({ instructions, memoryData }) => {
    assert.ok(instructions.MIND); assert.equal(memoryData.selfProfile.version, 2);
    assert.match(JSON.stringify(memoryData), /绿色/);
    assert.doesNotMatch(JSON.stringify(memoryData), /synthetic-private-beta/);
    assert.ok(memoryData.sources.every(s => s.id && s.sessionId && s.at && s.text));
  };
  consume(parts); assert.equal(host.tasks.length, 0);
  const slots = await host.call('due', { at: CORRECTION_EVENT.at }, 'alpha');
  await host.call('due', { at: CORRECTION_EVENT.at }, 'alpha');
  assert.equal(host.tasks.length, 0);
  console.log(JSON.stringify({ service: 'private-stdio', stages: MEMORY_STAGES.map(s => s.name), syntheticAgents: 2,
    judgments: firstTasks, actualProcessRestart: true, requestConsumed: true, originalSourcesPreserved: true,
    isolatedSelfProfiles: true, repeatedSlot: 'no_new_judgments', scheduledLanes: slots.results.length,
    networkOrRealModelCalls: 0, productionChanges: 0 }, null, 2));
} finally {
  if (host && host.child.exitCode === null) await host.close();
  assert.ok(path.resolve(directory).startsWith(path.resolve(os.tmpdir()) + path.sep) && path.basename(directory).startsWith('memory-service-demo-'));
  fs.rmSync(directory, { recursive: true, force: true });
}
