import fs from 'node:fs';
import path from 'node:path';
import assert from 'node:assert/strict';
import { fileURLToPath } from 'node:url';
import { MEMORY_CATEGORIES, createMemoryState } from '../engine/memory-store.mjs';
import { auditRelease } from './audit-release.mjs';

const root = path.resolve(path.dirname(fileURLToPath(import.meta.url)), '..');
const allowedDirectories = new Set(['config', 'engine', 'example', 'evaluation', 'reference', 'templates', 'tools', 'extras', 'skills', 'integrations', 'service']);
const allowedRootFiles = new Set(['.gitignore', 'LICENSE', 'package.json', 'memory-component.mjs', 'memory-component.test.mjs', 'memory-service.mjs', 'memory-service.test.mjs', 'self-memory.test.mjs', 'memory-runtime.mjs', 'memory-runtime.test.mjs', 'runtime.mjs', 'runtime.test.mjs', 'runtime-interest.test.mjs']);
const files = [];
function collect(directory) {
  for (const entry of fs.readdirSync(directory, { withFileTypes: true })) {
    if (directory === root && entry.name === '.git') continue;
    const absolute = path.join(directory, entry.name), relative = path.relative(root, absolute);
    assert.ok(!entry.isSymbolicLink(), `Symlink forbidden: ${relative}`);
    if (directory === root && entry.isDirectory()) assert.ok(allowedDirectories.has(entry.name), `Unexpected directory: ${relative}`);
    if (entry.isDirectory()) collect(absolute);
    else {
      assert.ok(entry.isFile(), `Unexpected file type: ${relative}`);
      if (directory === root) assert.ok(allowedRootFiles.has(entry.name) || entry.name.endsWith('.md'), `Unexpected root file: ${relative}`);
      assert.ok(/\.(?:md|mjs|json|yaml|py)$/.test(entry.name) || ['LICENSE', '.gitignore'].includes(entry.name), `Unexpected artifact: ${relative}`);
      files.push({ absolute, relative: relative.replaceAll(path.sep, '/') });
    }
  }
}
collect(root);
const releaseAudit = auditRelease(root);
assert.ok(releaseAudit.ok, `Release audit failed: ${JSON.stringify(releaseAudit.findings)}`);
let localLinks = 0, jsonFiles = 0;
for (const file of files) {
  const content = fs.readFileSync(file.absolute, 'utf8');
  if (file.relative.endsWith('.md')) {
    for (const match of content.matchAll(/\]\(([^)]+)\)/g)) {
      const target = match[1].replace(/^<|>$/g, '');
      if (/^(?:https?:|mailto:|#)/.test(target)) continue;
      const resolved = path.resolve(path.dirname(file.absolute), decodeURIComponent(target.split('#')[0]));
      assert.ok(resolved.startsWith(root + path.sep), `Outside-package link: ${file.relative}`);
      assert.ok(fs.existsSync(resolved), `Broken link in ${file.relative}: ${target}`); localLinks++;
    }
  }
  if (file.relative.endsWith('.json')) {
    const parsed = JSON.parse(content); jsonFiles++;
    if (parsed.$schema) {
      const visit = value => {
        if (value && typeof value === 'object') {
          if (typeof value.$ref === 'string' && value.$ref.startsWith('#/')) {
            const found = value.$ref.slice(2).split('/').reduce((item, key) => item?.[key.replaceAll('~1', '/').replaceAll('~0', '~')], parsed);
            assert.notEqual(found, undefined, `Broken schema reference in ${file.relative}`);
          }
          Object.values(value).forEach(visit);
        }
      };
      visit(parsed);
    }
  }
}
const policy = JSON.parse(fs.readFileSync(path.join(root, 'config/default.json'), 'utf8'));
assert.equal(policy.modules.calendar, false);
assert.ok(!Object.hasOwn(policy, 'proactive') && !Object.hasOwn(policy, 'mind'), 'Memory core cannot require wake or reflective state');
assert.ok(policy.integration.deltaBatchSize > 0);
const extensions = JSON.parse(fs.readFileSync(path.join(root, 'config/companion-extensions.json'), 'utf8'));
assert.equal(extensions.modules.interests, false);
const layout = JSON.parse(fs.readFileSync(path.join(root, 'templates/repository-layout.json'), 'utf8'));
assert.deepEqual(layout.physicalImplementations.runnable_snapshot.categories, MEMORY_CATEGORIES);
for (const key of Object.keys(layout.physicalImplementations.runnable_snapshot.canonicalCollections)) {
  assert.ok(Object.hasOwn(createMemoryState(), key), `Unknown canonical collection: ${key}`);
}
assert.ok(!MEMORY_CATEGORIES.includes('reading'), 'Independent reading archive cannot be a core category');
for (const area of layout.logicalAreas) {
  assert.ok(!['person-reading', 'book-works'].includes(area.id), 'Independent reading area in main layout');
  assert.ok(area.genericCategories.every(category => MEMORY_CATEGORIES.includes(category)), `Unknown domain category: ${area.id}`);
}
const addonFile = path.join(root, 'extras/personal-reading/repository-extension.json');
const standaloneReadingMaterialsPresent = fs.existsSync(addonFile);
if (standaloneReadingMaterialsPresent) {
  const addon = JSON.parse(fs.readFileSync(addonFile, 'utf8'));
  assert.equal(addon.optional, true); assert.equal(addon.separateProject, true); assert.equal(addon.generatedAutomatically, false);
}
const mainPackage = JSON.parse(fs.readFileSync(path.join(root, 'package.json'), 'utf8'));
assert.equal(mainPackage.main, './memory-runtime.mjs');
assert.deepEqual(mainPackage.files.filter(item => item.startsWith('extras/')), ['extras/personal-reading/README.md', 'extras/personal-reading/LICENSE']);
console.log(JSON.stringify({ publicFiles: files.length, localLinks, jsonFiles, standaloneReadingMaterialsPresent,
  checks: ['explicit file allowlist', 'generic credential and privacy patterns', 'package boundary', 'clean reading materials', 'local links', 'JSON syntax and local schema references', 'default modules', 'repository mapping', 'independent reading boundary'] }, null, 2));
