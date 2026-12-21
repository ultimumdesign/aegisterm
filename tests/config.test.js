'use strict';

const test = require('node:test');
const assert = require('node:assert/strict');
const fs = require('node:fs');
const os = require('node:os');
const path = require('node:path');
const { validateConfigPatch, writeJsonAtomic } = require('../src/main/config');

test('rejects malformed config shapes and unsafe regexes', () => {
  assert.throws(() => validateConfigPatch(null), /JSON object/);
  assert.throws(() => validateConfigPatch({ fontSize: 'large' }), /fontSize/);
  assert.throws(() => validateConfigPatch({ snippets: 'not-an-array' }), /snippets/);
  assert.throws(() => validateConfigPatch({ mcpAllowlist: ['[unterminated'] }), /regular expression/);
});

test('validates known config fields while ignoring unknown future fields', () => {
  const patch = validateConfigPatch({
    aiProvider: 'openai',
    fontSize: 16,
    futureOption: true,
    profiles: [{ name: 'Local', sandbox: false, command: '' }]
  });
  assert.deepEqual(patch, {
    aiProvider: 'openai',
    fontSize: 16,
    profiles: [{ name: 'Local', sandbox: false, command: '' }]
  });
});

test('validates learned command memory without accepting raw commands', () => {
  const hash = 'a'.repeat(64);
  assert.deepEqual(validateConfigPatch({
    learnWarningApprovals: true,
    learnWarningThreshold: 4,
    trustedWarningHashes: [hash],
    warningApprovalCounts: { [hash]: 3 }
  }), {
    learnWarningApprovals: true,
    learnWarningThreshold: 4,
    trustedWarningHashes: [hash],
    warningApprovalCounts: { [hash]: 3 }
  });
  assert.throws(() => validateConfigPatch({ trustedWarningHashes: ['sudo whoami'] }), /SHA-256/);
});

test('writes config atomically with owner-only permissions', () => {
  const dir = fs.mkdtempSync(path.join(os.tmpdir(), 'aegis-config-'));
  const configPath = path.join(dir, 'config.json');
  writeJsonAtomic(configPath, { fontSize: 14 });
  assert.equal(fs.readFileSync(configPath, 'utf8'), JSON.stringify({ fontSize: 14 }, null, 2));
  assert.equal(fs.statSync(configPath).mode & 0o777, 0o600);
  fs.rmSync(dir, { recursive: true, force: true });
});
