import fs from 'node:fs';
import path from 'node:path';
import { fileURLToPath } from 'node:url';
import crypto from 'node:crypto';
import { scanText } from './audit-release.mjs';
import { assertSeparateDataDirectory } from '../engine/runtime-directory.mjs';
import { noAliases } from '../engine/private-paths.mjs';

const root = path.resolve(path.dirname(fileURLToPath(import.meta.url)), '..');
const args = process.argv.slice(2);
if (args.length !== 2 || args[0] !== '--output') throw new Error('Usage: node tools/build-hermes-plugin.mjs --output <empty external directory>');
const output = path.resolve(args[1]);
assertSeparateDataDirectory(root, output); noAliases(output);
if (fs.existsSync(output) && fs.readdirSync(output).length) throw new Error('PLUGIN_OUTPUT_MUST_BE_EMPTY');
fs.mkdirSync(output, { recursive: true });
const { version } = JSON.parse(fs.readFileSync(path.join(root, 'package.json'), 'utf8'));
const files = [];
function copy(relative, destination = relative) {
  noAliases(path.join(root, relative));
  let bytes = fs.readFileSync(path.join(root, relative));
  if (relative.endsWith('.md')) {
    // Keep bundled guides local. Point references to other docs at the matching release.
    const docs = 'https://github.com/birdisleeee/companion-ai-self-awareness-memory/blob/v' + version + '/';
    bytes = Buffer.from(bytes.toString('utf8').replace(/\]\((?:\.\.\/)?([A-Z_]+\.md)\)/gu,
      (match, name) => name === 'AGENT_SELF_PROFILE.md' ? match : '](' + docs + name + ')'));
  }
  if (scanText(bytes.toString('utf8')).length) throw new Error(`PUBLIC_BUNDLE_SCAN_FAILED:${relative}`);
  const target = path.join(output, destination); fs.mkdirSync(path.dirname(target), { recursive: true });
  fs.writeFileSync(target, bytes, { flag: 'wx' });
  files.push({ path: destination, sha256: crypto.createHash('sha256').update(bytes).digest('hex') });
}
for (const file of ['__init__.py', 'journal.py', 'semantic.py', 'runtime.py', 'manage.py', 'bridge.mjs', 'plugin.yaml', 'README.md']) copy(`integrations/hermes/${file}`, file);
copy('LICENSE');
copy('AGENT_SELF_PROFILE.md', 'core/AGENT_SELF_PROFILE.md');
const coreFiles = ['memory-runtime.mjs', 'memory-component.mjs', 'memory-service.mjs', 'service/stdio.mjs',
  ...['memory-store', 'memory-pipeline', 'integration-engine', 'memory-host', 'runtime-directory', 'scheduler', 'file-lock', 'private-paths', 'self-profile-engine', 'self-memory', 'memory-stages', 'host-task-store'].map(name => `engine/${name}.mjs`),
  ...['soul', 'user', 'memory', 'mind', 'memory-extraction', 'memory-consolidation', 'memory-integration', 'agent-profile-synthesis', 'agent-self-profile'].map(name => `templates/${name}.md`),
  'config/default.json'];
for (const file of coreFiles) copy(file, `core/${file}`);
fs.writeFileSync(path.join(output, 'bundle-manifest.json'), `${JSON.stringify({ schemaVersion: 1, version, files }, null, 2)}\n`, { flag: 'wx' });
console.log(JSON.stringify({ built: true, version, files: files.length + 1, entrypoint: '__init__.py', nodeCoreBundled: true, externalRuntimeDataIncluded: false }));
