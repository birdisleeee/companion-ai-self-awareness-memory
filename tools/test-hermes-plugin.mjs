import { spawnSync } from 'node:child_process';

let python;
for (const candidate of [process.env.COMPANION_PYTHON, 'python3', 'python'].filter(Boolean)) {
  const probe = spawnSync(candidate, ['-c', 'import sys; print(sys.version_info.major,sys.version_info.minor)'], { encoding: 'utf8', windowsHide: true });
  const match = /^3 (\d+)\s*$/.exec(probe.stdout ?? '');
  if (probe.status === 0 && match && Number(match[1]) >= 11) { python = candidate; break; }
}
if (!python) {
  const probe = spawnSync('uv', ['python', 'find', '--no-python-downloads', '3.12'], { encoding: 'utf8', windowsHide: true });
  if (probe.status === 0) python = probe.stdout.trim();
}
if (!python) throw new Error('Python 3.11+ required; set COMPANION_PYTHON to its executable for adapter tests.');
const result = spawnSync(python, ['-B', '-m', 'unittest', 'discover', '-s', 'integrations/hermes', '-p', 'test_plugin.py', '-v'], { stdio: 'inherit', windowsHide: true });
process.exitCode = result.status ?? 1;
