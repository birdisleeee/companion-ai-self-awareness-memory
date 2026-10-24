// Exercise the actual runtime and scheduler using fictional, deterministic host
// callbacks. This example creates no service and sends no external message.
import fs from 'node:fs';
import os from 'node:os';
import path from 'node:path';
import assert from 'node:assert/strict';
import { CompanionRuntime } from '../runtime.mjs';
import { FileScheduleStore, CompanionScheduler } from '../engine/scheduler.mjs';
import { T, later, EVENTS, syntheticHost } from './synthetic-host.mjs';

const directory = fs.mkdtempSync(path.join(os.tmpdir(), 'companion-scheduled-example-'));
const deliveries = [];
try {
  const runtime = new CompanionRuntime({ directory, clock: () => T,
    host: syntheticHost({ onDeliver: request => deliveries.push(request) }) }).initialize();
  for (const event of EVENTS) runtime.recordEvent(event);
  // Seed one completed memory cycle. Subsequent scheduled lanes work from a
  // stable source revision; no new incoming message is needed for self-review.
  await runtime.extractOnce(T);
  await runtime.archiveOnce(T);
  assert.equal((await runtime.reflect(T)).committed, true);
  const evidenceRevision = runtime.mindStore.load().evidenceRevision;
  const store = new FileScheduleStore(path.join(directory, 'scheduler')); store.initialize();
  const scheduler = new CompanionScheduler(store, runtime);
  const result = await scheduler.runDue(later(T, 2));
  const reflection = result.results.find(row => row.lane === 'reflect');
  const proactive = result.results.find(row => row.lane === 'proactive');
  assert.equal(reflection.outcomeCode, 'COMMITTED');
  assert.equal(proactive.outcomeCode, 'sent');
  assert.equal(runtime.mindStore.load().evidenceRevision, evidenceRevision);
  assert.equal(deliveries.length, 1);
  const repeated = await scheduler.runDue(later(T, 2));
  assert.ok(repeated.results.every(row => row.status === 'quiet'));
  assert.equal(deliveries.length, 1);
  console.log(JSON.stringify({ lanes: result.results.map(({ lane, status, outcomeCode }) => ({ lane, status, outcomeCode })),
    selfReviewWithoutNewMessage: true, sameSlotRepeated: false, persistedReceipts: store.load().attempts.length,
    transport: 'synthetic callback; no external message', persistentLayout: ['profiles/', 'memory/', 'mind/', 'proactive/', 'scheduler/'] }, null, 2));
} finally {
  const resolved = path.resolve(directory), root = path.resolve(os.tmpdir());
  assert.ok(resolved.startsWith(root + path.sep) && path.basename(resolved).startsWith('companion-scheduled-example-'));
  fs.rmSync(resolved, { recursive: true, force: true });
}
