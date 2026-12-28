// Hermes supplies its stable identity. All service behavior is shared.
import fs from 'node:fs';
import path from 'node:path';
import { fileURLToPath, pathToFileURL } from 'node:url';
const here = path.dirname(fileURLToPath(import.meta.url));
const core = fs.existsSync(path.join(here, 'core/service/stdio.mjs')) ?
  path.join(here, 'core/service/stdio.mjs') : path.resolve(here, '../../service/stdio.mjs');
const { startStdio } = await import(pathToFileURL(core).href);
startStdio({ legacySingleAgent: true, admitInitialization: p => ({ directory: p.directory,
  agents: [{ key: 'profile', identity: { hostId: 'hermes', profileId: p.profileId },
    timezone: p.timezone, monthlyReview: p.monthlyReview, taskTimeoutMs: p.taskTimeoutMs + 10000,
    // Python Journal freezes the actual SDK request and saved response.
    receipts: 'host_managed' }] }) });
