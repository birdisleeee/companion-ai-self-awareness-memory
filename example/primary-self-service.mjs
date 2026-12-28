import fs from 'node:fs';
import os from 'node:os';
import path from 'node:path';
import assert from 'node:assert/strict';
import { openService } from './service-host.mjs';
import { syntheticSelfTask, OWN_NOTE, OWN_UPDATE, SELF_AT, SELF_LATER } from './self-memory-host.mjs';

const directory = fs.mkdtempSync(path.join(os.tmpdir(), 'primary-self-demo-'));
let host;
try {
  const config = path.join(directory, 'service.json');
  fs.writeFileSync(config, JSON.stringify({ directory: path.join(directory, 'data'),
    agents: [{ key: 'primary', identity: { hostId: 'synthetic-host', profileId: 'synthetic-primary' }, timezone: 'UTC' }] }));
  host = openService(config, r => syntheticSelfTask(r.request)); await host.call('initialize');
  await host.call('record_own', { events: [OWN_NOTE] }, 'primary');
  const first = await host.call('maintain', { at: SELF_AT }, 'primary');
  assert.equal(first.archive.memoryIds.length, 1);
  await host.call('record_own', { events: [OWN_UPDATE] }, 'primary');
  const later = await host.call('maintain', { at: SELF_LATER }, 'primary');
  assert.equal(Object.keys(later.stages).length, 4);
  const expected = await host.call('context', {}, 'primary');
  assert.equal(expected.memoryData.selfMemory.records.length, 2);
  assert.equal(expected.memoryData.selfMemory.relations[0].kind, 'updates');
  assert.equal(expected.memoryData.selfProfile.version, 2);
  const judgments = host.tasks.length;
  assert.equal((await host.close()).code, 0);
  host = openService(config); await host.call('initialize');
  const actual = await host.call('context', { query: 'unrelated synthetic input' }, 'primary');
  assert.equal(actual.memoryData.selfMemory.ownerRef, actual.memoryData.entityRef);
  assert.deepEqual(actual.memoryData.selfMemory, expected.memoryData.selfMemory);
  assert.ok(actual.instructions.MIND);
  assert.equal(actual.memoryData.selfMemory.sources[0].origin.kind, 'diary');
  assert.equal(actual.memoryData.selfMemory.sources[1].origin.kind, 'activity');
  assert.equal(host.tasks.length, 0);
  await host.call('revoke', { id: OWN_NOTE.id, at: SELF_LATER }, 'primary');
  const withdrawn = await host.call('context', {}, 'primary');
  assert.equal(withdrawn.memoryData.selfMemory.records.length, 1);
  assert.equal(withdrawn.memoryData.selfProfile.status, 'stale');
  console.log(JSON.stringify({ syntheticPrimary: 1, stages: 4, ownSources: ['diary', 'activity'],
    selfRecords: 2, revisionLink: 'updates', selfProfileVersion: 2, originalExpressionPreserved: true,
    requestConsumedAfterRealRestart: true, sourceWithdrawalSuppressesDerivedUse: true,
    judgments, restartJudgments: 0, realModelsOrMessages: 0 }, null, 2));
} finally {
  if (host && host.child.exitCode === null) await host.close();
  assert.ok(path.resolve(directory).startsWith(path.resolve(os.tmpdir()) + path.sep) && path.basename(directory).startsWith('primary-self-demo-'));
  fs.rmSync(directory, { recursive: true, force: true });
}
