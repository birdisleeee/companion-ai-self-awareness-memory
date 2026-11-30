import fs from 'node:fs';
import path from 'node:path';
import { fileURLToPath } from 'node:url';
import { check } from './memory-store.mjs';
import { assertSeparateDataDirectory } from './runtime-directory.mjs';

const packageDirectory = path.resolve(path.dirname(fileURLToPath(import.meta.url)), '..');
const presets = { extract: 'memory-extraction.md', archive: 'memory-consolidation.md', integrate: 'memory-integration.md' };

/** Map one existing Agent task runner to the three memory judgments. No model
 * provider, message transport, reflection callback or timer is installed. */
export function createMemoryHost({ directory, runTask }) {
  check(typeof directory === 'string' && typeof runTask === 'function', 'MEMORY_TASK_RUNNER_REQUIRED');
  assertSeparateDataDirectory(packageDirectory, directory);
  return Object.fromEntries(Object.entries(presets).map(([task, filename]) => [task, async input => {
    const profile = Object.fromEntries(['soul', 'user', 'memory', 'mind'].map(name => [name.toUpperCase(),
      fs.readFileSync(path.join(directory, 'profiles', `${name}.md`), 'utf8')]));
    const { signal, ...data } = input;
    const response = await runTask({ task,
      instructions: { SOUL: profile.SOUL, MIND: profile.MIND,
        task: fs.readFileSync(path.join(packageDirectory, 'templates', filename), 'utf8') },
      background: { USER: profile.USER, MEMORY: profile.MEMORY }, data }, { signal });
    // Hosts may return parsed structured output or a plain JSON string. Markdown
    // fences and arbitrary text are rejected rather than executed or repaired.
    const result = typeof response === 'string' ? JSON.parse(response) : response;
    check(task === 'integrate' ? result && !Array.isArray(result) && Array.isArray(result.links) : Array.isArray(result), 'INVALID_MEMORY_TASK_RESULT');
    return result;
  }]));
}
