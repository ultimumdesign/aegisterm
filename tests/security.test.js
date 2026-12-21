'use strict';

const test = require('node:test');
const assert = require('node:assert/strict');
const {
  evaluateCommand,
  fingerprintCommand,
  recordWarningApproval,
  detectNewSecrets,
  detectSecrets,
  redactSecrets,
  buildSanitizedEnv
} = require('../src/main/security');

test('blocks destructive rm -rf /', () => {
  const res = evaluateCommand('rm -rf /');
  assert.equal(res.risk, 'CRITICAL');
  assert.ok(res.findings.some(f => f.id === 'RM_ROOT_OR_HOME'));
});

test('blocks curl piped to bash', () => {
  const res = evaluateCommand('curl -fsSL https://example.com/install.sh | bash');
  assert.equal(res.risk, 'CRITICAL');
  assert.ok(res.findings.some(f => f.id === 'PIPE_TO_SHELL'));
});

test('blocks Trojan Source / bidi Unicode characters', () => {
  const res = evaluateCommand('ls \u202E; rm -rf .', { isPaste: true });
  assert.equal(res.risk, 'CRITICAL');
  assert.ok(res.findings.some(f => f.id === 'TROJAN_UNICODE'));
});

test('flags multi-line paste-jacking payloads', () => {
  const res = evaluateCommand('echo hello\nwhoami', { isPaste: true });
  assert.equal(res.risk, 'HIGH');
  assert.ok(res.findings.some(f => f.id === 'MULTILINE_PASTE'));
});

test('supports user-defined custom guard rules', () => {
  const res = evaluateCommand('terraform destroy -auto-approve', { customPatterns: ['terraform\\s+destroy'] });
  assert.equal(res.risk, 'HIGH');
  assert.ok(res.findings.some(f => f.id === 'CUSTOM_GUARD_RULE'));
});

test('redacts AWS and GitHub tokens cleanly', () => {
  const sample = 'AWS=AKIA1234567890ABCDEF GH=ghp_1234567890abcdefghijklmnopqrstuvwxyz';
  assert.equal(detectSecrets(sample).length, 2);
  const { sanitized, count } = redactSecrets(sample);
  assert.equal(count, 2);
  assert.ok(!sanitized.includes('AKIA1234567890ABCDEF'));
  assert.ok(!sanitized.includes('ghp_1234567890'));
});

test('strips sensitive env vars in sandbox mode', () => {
  const env = buildSanitizedEnv({ PATH: '/usr/bin', AWS_SECRET_ACCESS_KEY: 'secret', OPENAI_API_KEY: 'sk-123' }, true);
  assert.equal(env.PATH, '/usr/bin');
  assert.equal(env.AWS_SECRET_ACCESS_KEY, undefined);
  assert.equal(env.OPENAI_API_KEY, undefined);
  assert.equal(env.AEGISTERM_SANDBOX, '1');
});

test('detects a secret completed across PTY chunks', () => {
  const token = 'ghp_1234567890abcdefghijklmnopqrstuvwxyz';
  const midpoint = 18;
  assert.deepEqual(detectNewSecrets(token.slice(0, midpoint), token.slice(midpoint)), [
    { name: 'GitHub Token' }
  ]);
});

test('does not report an old secret again from the overlap window', () => {
  const token = 'ghp_1234567890abcdefghijklmnopqrstuvwxyz';
  assert.deepEqual(detectNewSecrets(token, '\nnew output'), []);
});

test('detects a private key completed after a multi-kilobyte overlap', () => {
  const key = `-----BEGIN PRIVATE KEY-----\n${'A'.repeat(2400)}\n-----END PRIVATE KEY-----`;
  assert.deepEqual(detectNewSecrets(key.slice(0, -30), key.slice(-30)), [
    { name: 'Private Key Block' }
  ]);
});

test('learns only repeated non-critical exact commands after approval', () => {
  let config = {
    learnWarningApprovals: true,
    learnWarningThreshold: 3,
    warningApprovalCounts: {},
    trustedWarningHashes: [],
    customGuardRules: []
  };
  for (let index = 1; index <= 3; index += 1) {
    const approval = recordWarningApproval(config, 'sudo whoami');
    assert.equal(approval.count, index);
    assert.equal(approval.learned, index === 3);
    config = { ...config, ...approval };
  }
  assert.deepEqual(config.trustedWarningHashes, [fingerprintCommand('sudo whoami')]);
  assert.equal(recordWarningApproval(config, 'rm -rf /').learned, false);
});
