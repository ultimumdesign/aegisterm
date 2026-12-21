'use strict';

const test = require('node:test');
const assert = require('node:assert/strict');
const fs = require('node:fs');
const os = require('node:os');
const path = require('node:path');
const { logEvent, verifyChain } = require('../src/main/audit');

test('maintains and verifies SHA-256 hash chain, and detects tampering', () => {
  const tmpDir = fs.mkdtempSync(path.join(os.tmpdir(), 'aegis-audit-'));
  const auditPath = path.join(tmpDir, 'audit.jsonl');
  fs.chmodSync(tmpDir, 0o755);

  logEvent('TEST_1', { msg: 'ok' }, auditPath);
  logEvent('TEST_2', { secret: 'AKIA1234567890ABCDEF' }, auditPath);
  assert.equal(fs.statSync(tmpDir).mode & 0o777, 0o700);
  assert.equal(fs.statSync(auditPath).mode & 0o777, 0o600);

  const validRes = verifyChain(auditPath);
  assert.equal(validRes.valid, true);
  assert.equal(validRes.count, 2);

  // Tamper with line 1
  const lines = fs.readFileSync(auditPath, 'utf8').trim().split('\n');
  lines[0] = lines[0].replace('"ok"', '"tampered"');
  fs.writeFileSync(auditPath, lines.join('\n') + '\n');

  const tamperedRes = verifyChain(auditPath);
  assert.equal(tamperedRes.valid, false);
  assert.equal(tamperedRes.brokenAt, 1);

  fs.rmSync(tmpDir, { recursive: true, force: true });
});
