import test from 'node:test';
import assert from 'node:assert/strict';
import fs from 'node:fs';
import os from 'node:os';
import path from 'node:path';
import { scanText, auditRelease } from './audit-release.mjs';

test('secret canaries are blocked and diagnostics never reproduce values', () => {
  const canaries = [
    ['github_credential', ['gh', 'p_', 'A'.repeat(36)].join('')],
    ['provider_credential', ['s', 'k-', 'b'.repeat(32)].join('')],
    ['private_key', ['-----BEGIN ', 'PRIVATE KEY-----'].join('')],
    ['url_credential', ['https://', 'testuser', ':', 'canary-password', '@', 'host.example'].join('')],
    ['signed_token', ['eyJ' + 'a'.repeat(12), 'eyJ' + 'b'.repeat(12), 'c'.repeat(32)].join('.')],
    ['personal_windows_path', ['C:', String.fromCharCode(92), 'Users', String.fromCharCode(92), 'synthetic-user'].join('')]
  ];
  for (const [rule, value] of canaries) {
    const findings = scanText(`neutral line\n${value}`);
    assert.ok(findings.some(finding => finding.rule === rule && finding.line === 2), rule);
    assert.ok(!JSON.stringify(findings).includes(value));
  }
  const opaque = 'Ab9Qz' + 'q2mNx8wEr5dTy7uIo4pAs' + '6fGh3jKl1zXc0vBn';
  assert.ok(scanText(`const value = '${opaque}';`).some(finding => finding.rule === 'high_entropy_literal'));
  assert.deepEqual(scanText(`const digest = '${'a1'.repeat(32)}';`), []);
});

test('file allowlist rejects untracked data, symlinks and missing files', () => {
  const directory = fs.mkdtempSync(path.join(os.tmpdir(), 'architecture-audit-'));
  try {
    fs.mkdirSync(path.join(directory, 'tools'));
    fs.writeFileSync(path.join(directory, 'README.md'), 'Synthetic public documentation.');
    fs.writeFileSync(path.join(directory, 'tools/release-manifest.json'), JSON.stringify({ mainFiles: ['README.md', 'tools/release-manifest.json'], independentReadingFiles: [] }));
    assert.equal(auditRelease(directory).ok, true);
    const manifestFile = path.join(directory, 'tools/release-manifest.json');
    fs.writeFileSync(manifestFile, JSON.stringify({ mainFiles: ['README.md', 'tools/release-manifest.json'], independentReadingFiles: ['extra.json'] }));
    fs.writeFileSync(path.join(directory, 'extra.json'), '{}');
    assert.equal(auditRelease(directory).ok, true);
    assert.ok(auditRelease(directory, { mainOnly: true }).findings.some(finding => finding.rule === 'unlisted_file'));
    fs.unlinkSync(path.join(directory, 'extra.json'));
    fs.mkdirSync(path.join(directory, 'data'));
    fs.writeFileSync(path.join(directory, 'data/session.json'), '{}');
    assert.ok(auditRelease(directory).findings.some(finding => finding.rule === 'unlisted_directory'));
    fs.rmSync(path.join(directory, 'data'), { recursive: true });
    fs.symlinkSync(path.join(directory, 'tools'), path.join(directory, 'alias'), process.platform === 'win32' ? 'junction' : 'dir');
    assert.ok(auditRelease(directory).findings.some(finding => finding.rule === 'symlink_forbidden'));
    fs.unlinkSync(path.join(directory, 'alias'));
    fs.unlinkSync(path.join(directory, 'README.md'));
    assert.ok(auditRelease(directory).findings.some(finding => finding.rule === 'required_file_missing'));
  } finally {
    const relative = path.relative(fs.realpathSync(os.tmpdir()), fs.realpathSync(directory));
    assert.ok(relative.startsWith('architecture-audit-') && !relative.includes(path.sep));
    fs.rmSync(directory, { recursive: true });
  }
});

test('an aliased manifest is rejected before its external contents can be read', () => {
  const directory = fs.mkdtempSync(path.join(os.tmpdir(), 'architecture-audit-'));
  try {
    const source = path.join(directory, 'source'), external = path.join(directory, 'external');
    fs.mkdirSync(source); fs.mkdirSync(external);
    // Invalid JSON would throw SyntaxError if the scanner followed the alias.
    fs.writeFileSync(path.join(external, 'release-manifest.json'), 'external synthetic non-JSON canary');
    fs.symlinkSync(external, path.join(source, 'tools'), process.platform === 'win32' ? 'junction' : 'dir');
    assert.throws(() => auditRelease(source), { message: 'Unsafe manifest location' });
  } finally {
    const relative = path.relative(fs.realpathSync(os.tmpdir()), fs.realpathSync(directory));
    assert.ok(relative.startsWith('architecture-audit-') && !relative.includes(path.sep));
    fs.rmSync(directory, { recursive: true });
  }
});
