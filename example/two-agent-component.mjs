import fs from 'node:fs';
import os from 'node:os';
import path from 'node:path';
import assert from 'node:assert/strict';
import { execFileSync } from 'node:child_process';
import { MemoryComponent } from '../memory-component.mjs';
import { syntheticComponentTask } from './component-host.mjs';
import { AT, FIRST_EVENTS, CORRECTION_EVENT } from './memory-host.mjs';

// All bindings, records and existing entity references here are newly synthetic.
const directory = fs.mkdtempSync(path.join(os.tmpdir(), 'memory-component-demo-'));
try {
  const resolveEntity = entityId => ({ entityId, kind: 'agent' });
  const component = new MemoryComponent({ directory, resolveEntity, clock: () => AT }).initialize();
  const identities = ['a', 'b'].map(key => ({ hostId: 'synthetic-host', profileId: `synthetic-agent-${key}`,
    existingEntityRef: `synthetic-existing-${key}` }));
  const [a, b] = identities.map(identity => component.connectAgent(identity, { runTask: syntheticComponentTask }));
  for (const [agent, marker] of [[a, 'synthetic-private-alpha'], [b, 'synthetic-private-beta']]) {
    FIRST_EVENTS.forEach(event => agent.recordEvent({ ...event, text: `${event.text} [${marker}]` }));
    const result = await agent.maintain(AT);
    assert.equal(result.selfProfile.status, 'complete');
  }
  a.recordEvent(CORRECTION_EVENT); await a.maintain(CORRECTION_EVENT.at);
  const thirdIdentity = { hostId: 'synthetic-host', profileId: 'synthetic-agent-c' };
  assert.equal(component.lookupAgent(thirdIdentity), null);
  const c = component.connectAgent(thirdIdentity);
  assert.equal(c.runtime.memoryStore.load().memories.length, 0);
  assert.equal(fs.readdirSync(path.join(directory, 'persons')).length, 1); // only C creates a new entity
  const parts = a.requestParts('标本盒');
  const receiveRequest = request => {
    assert.ok(request.instructions.MIND);
    assert.match(JSON.stringify(request.memoryData), /绿色/);
    assert.doesNotMatch(JSON.stringify(request), /synthetic-private-beta/);
    assert.ok(request.memoryData.selfProfile.claims.length > 0);
    return 'synthetic existing-Agent request consumer';
  };
  const consumer = receiveRequest(parts);
  const code = `import {MemoryComponent} from ${JSON.stringify(new URL('../memory-component.mjs', import.meta.url).href)};
    const x=new MemoryComponent({directory:${JSON.stringify(directory)},resolveEntity:entityId=>({entityId,kind:'agent'})});
    const a=x.connectAgent(${JSON.stringify(identities[0])});console.log(JSON.stringify({id:a.agentId,profile:a.profile.view(),events:a.runtime.memoryStore.load().events.length}));`;
  const restarted = JSON.parse(execFileSync(process.execPath, ['--input-type=module', '-e', code], { encoding: 'utf8' }));
  assert.equal(restarted.id, a.agentId); assert.equal(restarted.profile.version, 2);
  console.log(JSON.stringify({ unifiedComponent: true, syntheticSubjects: 3,
    stages: ['extract', 'archive', 'integrate', 'self_profile'], existingEntitiesReused: true,
    newcomerStartsEmpty: true, privateHistoriesSeparated: true,
    profileVersionAfterCorrection: restarted.profile.version, actualProcessRestart: true,
    requestConsumedBy: consumer, networkOrMessages: 0 }, null, 2));
} finally {
  const target = path.resolve(directory);
  assert.ok(target.startsWith(path.resolve(os.tmpdir()) + path.sep) && path.basename(target).startsWith('memory-component-demo-'));
  fs.rmSync(target, { recursive: true, force: true });
}
