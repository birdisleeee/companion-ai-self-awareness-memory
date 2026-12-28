import fs from 'node:fs';
import path from 'node:path';
import crypto from 'node:crypto';
import { atomicWrite, check, digest } from './memory-store.mjs';
import { privateDirectory, ordinaryFile } from './private-paths.mjs';
import { withFileLock } from './file-lock.mjs';

/** Delivery receipts, not another memory database. No source input is copied here. */
export class HostTaskStore {
  constructor(directory, owner, { maxTasks = 1000, maxOutputChars = 1000000 } = {}) {
    check(Number.isSafeInteger(maxTasks) && maxTasks > 0 && Number.isSafeInteger(maxOutputChars) && maxOutputChars > 0, 'INVALID_RECEIPT_POLICY');
    Object.assign(this, { directory, owner, maxTasks, maxOutputChars });
    this.filename = path.join(directory, 'task-receipts.json'); this.lock = path.join(directory, '.task-receipts.lock');
    privateDirectory(directory);
    this.change(() => null);
  }
  load() {
    ordinaryFile(this.filename);
    if (!fs.existsSync(this.filename)) return { schemaVersion: 1, owner: this.owner, tasks: [] };
    const state = JSON.parse(fs.readFileSync(this.filename, 'utf8'));
    check(state.schemaVersion === 1 && state.owner === this.owner && Array.isArray(state.tasks), 'INVALID_TASK_RECEIPTS');
    return state;
  }
  change(action) {
    return withFileLock(this.lock, () => {
      const state = this.load(), result = action(state);
      ordinaryFile(this.filename); atomicWrite(this.filename, `${JSON.stringify(state, null, 2)}\n`);
      return structuredClone(result);
    });
  }
  entries() { return this.load().tasks.map(({ output, ...row }) => structuredClone(row)); }
  pending(task) { return this.entries().filter(row => (!task || row.task === task) && ['inflight', 'unknown'].includes(row.status)); }
  output(value) {
    const raw = JSON.stringify(value);
    check(typeof raw === 'string' && raw.length <= this.maxOutputChars, 'TASK_OUTPUT_BUDGET');
    return JSON.parse(raw);
  }
  async run(request, options, callback) {
    const { at, ...data } = request.data;
    const jobRef = data.jobId ?? (data.batchId + ':' + (data.pageIndex ?? 0) + (data.repair ? ':' + data.repair.ticket : ''));
    check(typeof jobRef === 'string' && jobRef.length <= 320 && !jobRef.startsWith('undefined:'), 'TASK_CHECKPOINT_REQUIRED');
    const id = `task-${digest({ owner: this.owner, task: request.task, jobRef }).slice(0, 40)}`;
    const fingerprint = digest({ ...request, data }), token = crypto.randomUUID();
    const reserved = this.change(state => {
      let row = state.tasks.find(item => item.id === id);
      if (row) {
        check(row.fingerprint === fingerprint, 'TASK_INPUT_CHANGED');
        if (row.status === 'answered') return { output: row.output, cached: true };
        check(row.status === 'abandoned', 'TASK_OUTCOME_UNKNOWN');
      } else {
        check(state.tasks.length < this.maxTasks, 'TASK_RECEIPT_CAPACITY');
        row = { id, task: request.task, jobRef, fingerprint, receipts: [] }; state.tasks.push(row);
      }
      Object.assign(row, { status: 'inflight', token }); return { cached: false };
    });
    if (reserved.cached) return reserved.output;
    const unknown = () => this.change(state => {
      const row = state.tasks.find(item => item.id === id);
      if (row?.token === token && row.status === 'inflight') row.status = 'unknown';
      return null;
    });
    let abort;
    try {
      if (options?.signal?.aborted) throw new Error('HOST_TASK_ABORTED');
      const output = this.output(await Promise.race([
        Promise.resolve().then(() => callback(request, { ...options, deliveryTaskId: id })),
        new Promise((_, reject) => {
          abort = () => reject(new Error('HOST_TASK_ABORTED'));
          options?.signal?.addEventListener('abort', abort, { once: true });
        })
      ]));
      this.change(state => {
        const row = state.tasks.find(item => item.id === id);
        check(row?.token === token && row.status === 'inflight' && !options?.signal?.aborted, 'TASK_ATTEMPT_FENCED');
        row.output = output; row.status = 'answered'; return null;
      });
      return output;
    } catch (error) { unknown(); throw error; }
    finally { if (abort) options?.signal?.removeEventListener('abort', abort); }
  }
  reconcile({ taskId, status, output, receipt }) {
    check(['completed', 'not_completed'].includes(status) && typeof receipt === 'string' && receipt.trim() && receipt.length <= 1000, 'INVALID_TASK_RECONCILIATION');
    const answer = status === 'completed' ? this.output(output) : undefined;
    return this.change(state => {
      const row = state.tasks.find(item => item.id === taskId);
      check(row && ['inflight', 'unknown'].includes(row.status), 'TASK_RECONCILIATION_MISMATCH');
      row.receipts.push({ status, receipt }); row.token = crypto.randomUUID();
      row.status = status === 'completed' ? 'answered' : 'abandoned';
      if (status === 'completed') row.output = answer;
      return { taskId, task: row.task, jobRef: row.jobRef, status: row.status };
    });
  }
  answer(id) { const row = this.load().tasks.find(item => item.id === id); return row?.status === 'answered' ? structuredClone(row.output) : undefined; }
}
