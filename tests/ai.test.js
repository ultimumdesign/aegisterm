'use strict';

const test = require('node:test');
const assert = require('node:assert/strict');
const { isLocalUrl } = require('../src/main/ai');

test('air-gap URL checks only accept loopback hosts', () => {
  assert.equal(isLocalUrl('http://localhost:11434'), true);
  assert.equal(isLocalUrl('http://127.0.0.1:11434'), true);
  assert.equal(isLocalUrl('http://[::1]:11434'), true);
  assert.equal(isLocalUrl('http://localhost.example.com:11434'), false);
  assert.equal(isLocalUrl('https://100.100.100.100:11434'), false);
  assert.equal(isLocalUrl('file:///etc/passwd'), false);
  assert.equal(isLocalUrl('not a URL'), false);
});
