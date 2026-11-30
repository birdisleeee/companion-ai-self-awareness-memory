import fs from 'node:fs';
import path from 'node:path';
import { MemoryRuntime, MemoryScheduler, FileScheduleStore, createMemoryHost } from '../memory-runtime.mjs';

/** Reusable bridge to an existing Agent. runTask is its structured judgment
 * entrypoint, not a new provider. Importing starts no timer or network request. */
export function attachMemory({ directory, scope = 'companion', runTask, clock = () => new Date().toISOString(), config = {}, schedulePolicy = {} }) {
  const host = createMemoryHost({ directory, runTask });
  const runtime = new MemoryRuntime({ directory, scope, host, clock, config }).initialize();
  const store = new FileScheduleStore(path.join(directory, 'scheduler'));
  if (!fs.existsSync(store.filename())) store.initialize();
  const scheduler = new MemoryScheduler(store, runtime, schedulePolicy);
  return {
    runtime,
    recordEvent: event => runtime.recordEvent(event),
    requestParts: (query, options) => runtime.requestParts(query, options),
    maintain: (at, options) => runtime.maintain(at, options),
    runDue: at => scheduler.runDue(at)
  };
}
