import { spawn } from 'node:child_process';
import readline from 'node:readline';
import { fileURLToPath } from 'node:url';
import { syntheticComponentTask } from './component-host.mjs';

/** Synthetic private-pipe host. Replace only task execution for an actual host. */
export function openService(configFile, judge = row => syntheticComponentTask(row.request)) {
  const child = spawn(process.execPath, [fileURLToPath(new URL('../service/stdio.mjs', import.meta.url)), '--config', configFile],
    { stdio: ['pipe', 'pipe', 'pipe'], windowsHide: true });
  let serial = 0, stderr = '';
  const pending = new Map(), tasks = [], errors = [];
  const send = row => child.stdin.write(`${JSON.stringify(row)}\n`);
  const lines = readline.createInterface({ input: child.stdout });
  child.stderr.on('data', bytes => { stderr += bytes; });
  lines.on('line', async line => {
    const row = JSON.parse(line);
    if (row.type === 'task') {
      tasks.push(row);
      try {
        const result = await judge(row, send);
        if (result !== undefined && !child.killed) send({ type: 'task_result', id: row.id, agentKey: row.agentKey, result });
      } catch { if (!child.killed) send({ type: 'task_result', id: row.id, agentKey: row.agentKey, error: 'SYNTHETIC_HOST_FAILURE' }); }
    } else if (row.type === 'error') errors.push(row.code);
    else if (row.type === 'result') {
      const wait = pending.get(row.id); if (!wait) return;
      clearTimeout(wait.timer); pending.delete(row.id);
      if (row.error) wait.reject(new Error(row.error)); else wait.resolve(row.result);
    }
  });
  const exited = new Promise(resolve => child.on('close', code => {
    for (const wait of pending.values()) { clearTimeout(wait.timer); wait.reject(new Error('SERVICE_CLOSED')); }
    pending.clear(); resolve({ code, stderr });
  }));
  return { child, tasks, errors, exited, send,
    call(method, params = {}, agentKey) {
      return new Promise((resolve, reject) => {
        const id = `command-${++serial}`;
        const timer = setTimeout(() => { pending.delete(id); reject(new Error('SYNTHETIC_SERVICE_TIMEOUT')); }, 15000);
        pending.set(id, { resolve, reject, timer }); send({ type: 'command', id, method, params, agentKey });
      });
    },
    async close() { child.stdin.end(); const result = await exited; lines.close(); return result; }
  };
}
