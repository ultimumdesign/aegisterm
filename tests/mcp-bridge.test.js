'use strict';

const test = require('node:test');
const assert = require('node:assert/strict');
const http = require('node:http');
const { MCPBridge } = require('../src/main/mcp-bridge');

function createBridge() {
  return new MCPBridge(() => ({ cwd: '/tmp', recentOutput: '' }), () => {}, undefined, () => {});
}

test('MCP allowlist rejects shell chaining and command substitution', () => {
  const bridge = createBridge();
  assert.equal(bridge._isAllowed('git status --short'), true);
  assert.equal(bridge._isAllowed('git status && whoami'), false);
  assert.equal(bridge._isAllowed('git log\nwhoami'), false);
  assert.equal(bridge._isAllowed('ls $(whoami)'), false);
  assert.equal(bridge._isAllowed('git diff > /tmp/diff'), false);
});

test('MCP allowlist rejects mutating git and npm options', () => {
  const bridge = createBridge();
  assert.equal(bridge._isAllowed('git branch feature'), false);
  assert.equal(bridge._isAllowed('git diff --stat'), false);
  assert.equal(bridge._isAllowed('git log --output=/tmp/log'), false);
  assert.equal(bridge._isAllowed('git log --no-index'), false);
  assert.equal(bridge._isAllowed('npm audit --fix'), false);
});

test('legacy persisted defaults migrate to the strict allowlist', () => {
  const legacy = [
    '^git\\s+(status|diff|log|branch)\\b',
    '^ls(\\s|$)',
    '^pwd$',
    '^whoami$',
    '^npm\\s+(test|run\\s+lint|audit)\\b',
    '^pytest\\b',
    '^uname\\b'
  ];
  const bridge = new MCPBridge(() => ({}), () => {}, () => legacy, () => {});
  assert.equal(bridge._isAllowed('git status --short'), true);
  assert.equal(bridge._isAllowed('git status && whoami'), false);
});

test('MCP start reports an occupied port instead of crashing', async () => {
  const occupied = http.createServer();
  await new Promise((resolve, reject) => {
    occupied.once('error', reject);
    occupied.listen(0, '127.0.0.1', resolve);
  });

  const bridge = createBridge();
  bridge.port = occupied.address().port;
  await assert.rejects(bridge.start(), /could not listen/);
  await new Promise(resolve => occupied.close(resolve));
});

test('MCP HTTP endpoint requires its token and blocks unsafe commands', async () => {
  let executed = '';
  let canDeliver = true;
  const bridge = new MCPBridge(
    () => ({ cwd: '/tmp', recentOutput: '' }),
    command => { executed = command; return canDeliver; },
    undefined,
    () => {}
  );
  bridge.port = 0;
  const status = await bridge.start();
  const url = `http://127.0.0.1:${bridge.port}/mcp`;

  const unauthorized = await fetch(url, { method: 'POST', body: '{}' });
  assert.equal(unauthorized.status, 401);

  const blocked = await fetch(url, {
    method: 'POST',
    headers: { Authorization: `Bearer ${status.token}`, 'Content-Type': 'application/json' },
    body: JSON.stringify({
      jsonrpc: '2.0',
      id: 1,
      method: 'tools/call',
      params: { name: 'terminal_exec_allowlisted', arguments: { command: 'git status && whoami' } }
    })
  });
  assert.equal(blocked.status, 403);
  assert.equal(executed, '');

  canDeliver = false;
  const unavailable = await fetch(url, {
    method: 'POST',
    headers: { Authorization: `Bearer ${status.token}`, 'Content-Type': 'application/json' },
    body: JSON.stringify({
      jsonrpc: '2.0',
      id: 2,
      method: 'tools/call',
      params: { name: 'terminal_exec_allowlisted', arguments: { command: 'pwd' } }
    })
  });
  assert.equal(unavailable.status, 503);
  bridge.stop();
});
