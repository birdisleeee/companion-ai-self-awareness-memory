import fs from 'node:fs';
import os from 'node:os';
import path from 'node:path';
import assert from 'node:assert/strict';
import { CompanionRuntime } from '../runtime.mjs';
import { T, later, EVENTS, syntheticHost } from './synthetic-host.mjs';

const directory = fs.mkdtempSync(path.join(os.tmpdir(), 'companion-example-'));
const deliveries = [];
try {
  const runtime = new CompanionRuntime({ directory, host: syntheticHost({ onDeliver: request => deliveries.push(request) }), clock: () => T }).initialize();
  for (const event of EVENTS) runtime.recordEvent(event);
  const extraction = await runtime.extractOnce(T);
  const archive = await runtime.archiveOnce(T);
  const reflection = await runtime.reflect(T);
  const context = runtime.context('纸模型');
  const proactive = await runtime.proactiveTick(T);
  // Due self-review can proceed with the same evidence and no new incoming message.
  const evidenceRevision = runtime.mindStore.load().evidenceRevision;
  const selfReview = await runtime.reflect(later(T, 2));
  assert.equal(runtime.mindStore.load().evidenceRevision, evidenceRevision);
  assert.equal(reflection.committed, true); assert.equal(selfReview.committed, true);
  assert.equal(context.memories.length, 2); assert.equal(proactive.status, 'sent');
  assert.equal(deliveries.length, 1);
  console.log(JSON.stringify({ extraction: extraction.status, archive: archive.status,
    recalledMemories: context.memories.length, mindWrittenBack: reflection.committed,
    selfReviewWithoutNewMessage: selfReview.committed, proactive: proactive.status,
    transport: 'synthetic callback; no external message', persistentLayout: ['profiles/', 'memory/', 'mind/', 'proactive/'] }, null, 2));
} finally {
  const resolved = path.resolve(directory);
  assert.ok(resolved.startsWith(path.resolve(os.tmpdir()) + path.sep) && path.basename(resolved).startsWith('companion-example-'));
  fs.rmSync(resolved, { recursive: true, force: true });
}
