// Trusted private host pipe: no network listener, provider or message sender.
import fs from 'node:fs';
import path from 'node:path';
import crypto from 'node:crypto';
import readline from 'node:readline';
import { fileURLToPath, pathToFileURL } from 'node:url';
import { MemoryService } from '../memory-service.mjs';
import { check, identifier } from '../engine/memory-store.mjs';
import { ordinaryFile } from '../engine/private-paths.mjs';
import { assertSeparateDataDirectory } from '../engine/runtime-directory.mjs';

/** Admission comes from trusted configuration, never generated arguments. */
export function startStdio({ admitInitialization, legacySingleAgent = false }) {
  let service, initialization = Promise.resolve(), closed = false;
  const pending = new Map(), queues = new Map(), leases = new Map();
  const send = row => { if (!closed) process.stdout.write(`${JSON.stringify(row)}\n`); };
  const code = error => /^[A-Z][A-Z0-9_]{0,90}$/.test(error?.message) ? error.message : 'BRIDGE_OPERATION_FAILED';
  function task(key, request, { signal, deliveryTaskId } = {}) {
    const id = crypto.randomUUID();
    return new Promise((resolve, reject) => {
      const cleanup = () => signal?.removeEventListener('abort', abort);
      const abort = () => { pending.delete(id); cleanup(); reject(new Error('HOST_TASK_ABORTED')); };
      if (signal?.aborted || closed) return abort();
      pending.set(id, { key, resolve, reject, cleanup });
      signal?.addEventListener('abort', abort, { once: true });
      send({ type: 'task', id, agentKey: key, deliveryTaskId, expiresAt: Date.now() + leases.get(key), request });
    });
  }
  async function dispatch(method, p = {}, key) {
    if (method === 'initialize') {
      check(!service, 'BRIDGE_ALREADY_INITIALIZED');
      const config = await admitInitialization(p);
      check(config && Array.isArray(config.agents) && config.agents.length > 0 && config.agents.length <= 100, 'INVALID_SERVICE_AGENTS');
      const entities = config.entities ?? [];
      check(Array.isArray(entities) && entities.every(e => identifier(e?.entityId) && e.kind === 'agent') && new Set(entities.map(e => e.entityId)).size === entities.length, 'INVALID_ENTITY_ATTESTATIONS');
      const candidate = new MemoryService({ directory: config.directory, resolveEntity: id => entities.find(e => e.entityId === id) });
      for (const entry of config.agents) {
        check(identifier(entry.key) && !leases.has(entry.key), 'INVALID_AGENT_KEY');
        const timeout = entry.taskTimeoutMs ?? 60000;
        check(Number.isSafeInteger(timeout) && timeout >= 1 && timeout <= 300000, 'INVALID_TASK_TIMEOUT');
        leases.set(entry.key, timeout);
        candidate.connectAgent(entry.key, entry.identity, { runTask: (r, opts) => task(entry.key, r, opts),
          receipts: entry.receipts ?? 'service', monthlyReview: entry.monthlyReview ?? false, schedule: { timezone: entry.timezone ?? 'UTC' },
          config: { memory: { callbackTimeoutMs: timeout }, integration: { callbackTimeoutMs: timeout } }, selfProfile: { timeoutMs: timeout } });
      }
      check(!legacySingleAgent || config.agents.length === 1, 'SINGLE_AGENT_REQUIRED');
      service = candidate;
      return legacySingleAgent ? service.agent(config.agents[0].key).status() : service.status();
    }
    check(service, 'BRIDGE_NOT_INITIALIZED');
    if (method === 'service_status') return service.status();
    if (legacySingleAgent && key === undefined) key = service.agents.keys().next().value;
    const agent = service.agent(key);
    if (method === 'record') {
      check(Array.isArray(p.events) && p.events.length <= 100, 'INVALID_EVENT_BATCH');
      const ids = [];
      for (const event of p.events) {
        for (let n = 0; ; n++) {
          try { agent.recordEvent(event); ids.push(event.id); break; }
          catch (error) {
            if (!['STORE_LOCKED', 'REVISION_CONFLICT'].includes(error.message) || n >= 12) throw error;
            await new Promise(resolve => setTimeout(resolve, 20));
          }
        }
      }
      return { ids };
    }
    if (method === 'context') return agent.requestParts(p.query ?? '', { limit: p.limit ?? 8, semantic: p.semantic });
    if (method === 'embedding_input') return agent.embeddingInput();
    if (method === 'search') return agent.search(p.query, p.limit, p.semantic);
    if (method === 'browse') return agent.browse(p);
    if (method === 'self_memory') return agent.selfMemory(p.limit);
    if (method === 'record_own') {
      check(Array.isArray(p.events) && p.events.length <= 100, 'INVALID_EVENT_BATCH');
      return { ids: p.events.map(event => { agent.recordOwnEvent(event); return event.id; }) };
    }
    if (method === 'rules') return agent.rules();
    if (method === 'source') return agent.readSource(p.id);
    if (method === 'revoke') return agent.revokeSource(p.id, p.at);
    if (method === 'status') return agent.status();
    if (method === 'retry_invalid') return agent.retryInvalid(p.ticket, p.at);
    if (method === 'checkpoints') return agent.checkpoints();
    if (method === 'stage') return agent.runStage(p.stage, p.at);
    if (method === 'maintain') return agent.maintain(p.at);
    if (method === 'due') return agent.runDue(p.at);
    if (method === 'reconcile') return agent.reconcileSelfProfile(p.result, p.at);
    if (method === 'reconcile_task') return agent.reconcileTask(p.result, p.at);
    throw new Error('UNKNOWN_BRIDGE_METHOD');
  }
  const lines = readline.createInterface({ input: process.stdin, crlfDelay: Infinity });
  lines.on('line', line => {
    if (line.length > 4000000) { send({ type: 'error', code: 'BRIDGE_INPUT_BUDGET' }); return; }
    let row;
    try { row = JSON.parse(line); } catch { send({ type: 'error', code: 'INVALID_BRIDGE_JSON' }); return; }
    if (!row || !identifier(row.id)) { send({ type: 'error', code: 'INVALID_COMMAND_ID' }); return; }
    if (row.type === 'task_result') {
      const wait = pending.get(row.id);
      if (!wait) return;
      if (row.agentKey !== wait.key && !(legacySingleAgent && row.agentKey === undefined)) {
        send({ type: 'error', code: 'TASK_OWNER_MISMATCH' }); return;
      }
      pending.delete(row.id); wait.cleanup();
      if (row.error) wait.reject(new Error('HOST_TASK_FAILED')); else wait.resolve(row.result);
      return;
    }
    const execute = async () => {
      try { send({ type: 'result', id: row.id, result: await dispatch(row.method, row.params, row.agentKey) }); }
      catch (error) { send({ type: 'result', id: row.id, error: code(error) }); }
    };
    if (row.method === 'initialize') initialization = initialization.then(execute);
    else {
      const key = row.agentKey ?? 'single-agent';
      const next = Promise.all([initialization, queues.get(key)]).then(execute);
      queues.set(key, next);
    }
  });
  lines.on('close', () => {
    closed = true;
    for (const wait of pending.values()) { wait.cleanup(); wait.reject(new Error('HOST_DISCONNECTED')); }
    pending.clear();
  });
  return { close: () => lines.close() };
}

if (process.argv[1] && pathToFileURL(path.resolve(process.argv[1])).href === import.meta.url) {
  check(process.argv.length === 4 && process.argv[2] === '--config', 'SERVICE_CONFIG_REQUIRED');
  const filename = path.resolve(process.argv[3]);
  assertSeparateDataDirectory(path.resolve(path.dirname(fileURLToPath(import.meta.url)), '..'), path.dirname(filename));
  ordinaryFile(filename);
  const config = JSON.parse(fs.readFileSync(filename, 'utf8'));
  startStdio({ admitInitialization: () => config });
}
