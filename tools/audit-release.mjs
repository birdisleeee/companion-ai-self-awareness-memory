import fs from 'node:fs';
import path from 'node:path';
import { fileURLToPath } from 'node:url';
import { execFileSync } from 'node:child_process';

const packageRoot = path.resolve(path.dirname(fileURLToPath(import.meta.url)), '..');
const secretPatterns = [
  ['private_key', /-----BEGIN (?:[A-Z0-9 ]+ )?PRIVATE KEY-----/g],
  ['github_credential', /\b(?:gh[pousr]_[A-Za-z0-9]{20,}|github_pat_[A-Za-z0-9_]{30,})\b/g],
  ['provider_credential', /\b(?:sk-[A-Za-z0-9_-]{20,}|AIza[A-Za-z0-9_-]{30,}|(?:AKIA|ASIA)[A-Z0-9]{16}|xox[baprs]-[A-Za-z0-9-]{20,})\b/g],
  ['signed_token', /\beyJ[A-Za-z0-9_-]{8,}\.eyJ[A-Za-z0-9_-]{8,}\.[A-Za-z0-9_-]{16,}\b/g],
  ['url_credential', /\bhttps?:\/\/[^\s/@:]+:[^\s/@]+@/g],
  ['literal_bearer', /\bBearer\s+[A-Za-z0-9_+./=-]{16,}/g],
  ['personal_windows_path', /\b[A-Z]:[\\/](?:Users|Documents and Settings)[\\/][^\\/\s<>]+/gi],
  ['personal_unix_path', /\/(?:home|Users)\/[a-z0-9_.-]+\//gi],
  ['email_address', /\b[A-Z0-9._%+-]+@[A-Z0-9.-]+\.[A-Z]{2,}\b/gi],
  ['sensitive_literal', /\b(?:api[_-]?key|access[_-]?token|client[_-]?secret|password|private[_-]?key)\b["']?\s*[:=]\s*["']([A-Za-z0-9_+./=-]{12,})["']/gi]
];
const neutralValue = /^(?:example|placeholder|replace|synthetic|dummy|test|your)[_-]/i;
function entropy(value) {
  const counts = new Map();
  for (const character of value) counts.set(character, (counts.get(character) ?? 0) + 1);
  return [...counts.values()].reduce((sum, count) => sum - count / value.length * Math.log2(count / value.length), 0);
}

// Findings contain locations and rule names only. Never echo matched values.
export function scanText(content) {
  const findings = [];
  const add = (rule, index) => findings.push({ rule, line: content.slice(0, index).split('\n').length });
  for (const [rule, expression] of secretPatterns) {
    expression.lastIndex = 0;
    for (const match of content.matchAll(expression)) {
      if (rule === 'sensitive_literal' && neutralValue.test(match[1])) continue;
      add(rule, match.index);
    }
  }
  // Hex digests and visibly marked synthetic placeholders are not credentials.
  // This heuristic is deliberately conservative; human review is still required.
  for (const match of content.matchAll(/["'`]([A-Za-z0-9_+\/=.-]{32,})["'`]/g)) {
    const value = match[1];
    if (/^[a-f\d]+$/i.test(value) || neutralValue.test(value) || !/[a-z]/.test(value) || !/[A-Z]/.test(value) || !/\d/.test(value)) continue;
    if (entropy(value) >= 4.2) add('high_entropy_literal', match.index);
  }
  return findings;
}

function inside(root, target) {
  const relative = path.relative(root, target);
  return relative !== '' && !relative.startsWith(`..${path.sep}`) && relative !== '..' && !path.isAbsolute(relative);
}

function readManifest(root) {
  // Inspect path components before opening any content, including the manifest.
  for (const relative of ['tools', 'tools/release-manifest.json']) {
    const absolute = path.join(root, relative);
    if (fs.lstatSync(absolute).isSymbolicLink() || !inside(root, fs.realpathSync.native(absolute))) throw new Error('Unsafe manifest location');
  }
  const manifest = JSON.parse(fs.readFileSync(path.join(root, 'tools/release-manifest.json'), 'utf8'));
  if (!Array.isArray(manifest.mainFiles) || !Array.isArray(manifest.independentReadingFiles)) throw new Error('Invalid manifest');
  for (const file of [...manifest.mainFiles, ...manifest.independentReadingFiles]) {
    if (typeof file !== 'string' || file.includes('\\') || file.startsWith('/') || path.isAbsolute(file) || file.split('/').some(part => !part || part === '.' || part === '..')) throw new Error('Unsafe manifest path');
  }
  return manifest;
}

export function auditRelease(root = packageRoot, { mainOnly = false } = {}) {
  root = fs.realpathSync.native(root);
  const manifest = readManifest(root);
  const expected = new Set(manifest.mainFiles);
  const optional = new Set(mainOnly ? [] : manifest.independentReadingFiles);
  const found = new Set(), findings = [];
  const add = (file, rule, line = 0) => findings.push({ file, line, rule });
  function walk(directory) {
    for (const item of fs.readdirSync(directory, { withFileTypes: true })) {
      if (directory === root && item.name === '.git') continue; // Use --git to inspect tracked history as well.
      const absolute = path.join(directory, item.name), relative = path.relative(root, absolute).replaceAll(path.sep, '/');
      if (item.isSymbolicLink()) { add(relative, 'symlink_forbidden'); continue; }
      if (!inside(root, fs.realpathSync.native(absolute))) { add(relative, 'outside_source_tree'); continue; }
      if (item.isDirectory()) {
        if (![...expected, ...optional].some(file => file.startsWith(`${relative}/`))) { add(relative, 'unlisted_directory'); continue; }
        walk(absolute); continue;
      }
      if (!item.isFile() || !expected.has(relative) && !optional.has(relative)) { add(relative, 'unlisted_file'); continue; }
      found.add(relative);
      const buffer = fs.readFileSync(absolute);
      let content;
      try { content = new TextDecoder('utf-8', { fatal: true }).decode(buffer); } catch { add(relative, 'non_utf8_file'); continue; }
      if (content.includes('\0')) { add(relative, 'binary_file'); continue; }
      for (const finding of scanText(content)) add(relative, finding.rule, finding.line);
    }
  }
  walk(root);
  for (const file of expected) if (!found.has(file)) add(file, 'required_file_missing');
  return { ok: findings.length === 0, files: found.size, findings };
}

export function auditGitHistory(root = packageRoot) {
  root = fs.realpathSync.native(root);
  const git = args => execFileSync('git', ['-C', root, ...args], { encoding: 'utf8', stdio: ['pipe', 'pipe', 'pipe'], maxBuffer: 16 * 1024 * 1024 });
  const top = fs.realpathSync.native(git(['rev-parse', '--show-toplevel']).trim());
  if (path.relative(root, top) !== '') throw new Error('Independent Git repository required');
  const manifest = readManifest(root);
  const expected = new Set(manifest.mainFiles), findings = [], indexed = new Set();
  for (const record of git(['ls-files', '--stage', '-z']).split('\0').filter(Boolean)) {
    const match = /^(\d+) ([a-f\d]+) (\d)\t([\s\S]+)$/.exec(record);
    if (!match) throw new Error('Unrecognized Git index entry');
    const [, mode, , stage, file] = match;
    indexed.add(file);
    if (!expected.has(file)) findings.push({ file, line: 0, rule: 'unlisted_index_file' });
    if (!['100644', '100755'].includes(mode) || stage !== '0') findings.push({ file, line: 0, rule: 'unsafe_index_entry' });
  }
  for (const file of expected) if (!indexed.has(file)) findings.push({ file, line: 0, rule: 'required_index_file_missing' });
  const blobs = new Set();
  for (const record of git(['rev-list', '--objects', '--all']).split('\n').filter(Boolean)) {
    const separator = record.indexOf(' '), objectId = separator < 0 ? record : record.slice(0, separator);
    if (!/^[a-f\d]{40,64}$/.test(objectId)) throw new Error('Unrecognized Git object');
    if (git(['cat-file', '-t', objectId]).trim() !== 'blob') continue;
    const file = record.slice(separator + 1);
    if (!expected.has(file)) findings.push({ file, line: 0, rule: 'unlisted_history_file' });
    for (const finding of scanText(git(['cat-file', 'blob', objectId]))) findings.push({ file, ...finding });
    blobs.add(objectId);
  }
  // Check staged bytes too: the index may differ from both the worktree and HEAD.
  for (const file of git(['ls-files', '-z']).split('\0').filter(Boolean)) {
    for (const finding of scanText(git(['show', `:${file}`]))) findings.push({ file, ...finding });
  }
  return { ok: findings.length === 0, historyBlobs: blobs.size, findings };
}

if (process.argv[1] && path.resolve(process.argv[1]) === fileURLToPath(import.meta.url)) {
  try {
    const result = auditRelease(packageRoot, { mainOnly: process.argv.includes('--main-only') });
    if (process.argv.includes('--git')) {
      result.git = auditGitHistory();
      result.ok = result.ok && result.git.ok;
    }
    console.log(JSON.stringify(result, null, 2));
    if (!result.ok) process.exitCode = 1;
  } catch {
    console.error('Release audit could not finish; inspect the manifest and source tree locally.');
    process.exitCode = 1;
  }
}
