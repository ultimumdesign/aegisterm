'use strict';

const http = require('http');
const crypto = require('crypto');
const { evaluateCommand, redactSecrets } = require('./security');
const { logEvent } = require('./audit');

const DEFAULT_ALLOWLIST = [
  '^git\\s+(status|diff|log|branch)\\b',
  '^ls(\\s|$)',
  '^pwd$',
  '^whoami$',
  '^npm\\s+(test|run\\s+lint|audit)\\b',
  '^pytest\\b',
  '^uname\\b'
];

class MCPBridge {
  constructor(getActiveTerminalInfo, sendCommandToTerminal, getAllowlist) {
    this.server = null;
    this.port = 43117;
    this.token = crypto.randomBytes(32).toString('hex');
    this.enabled = false;
    this.getActiveTerminalInfo = getActiveTerminalInfo;
    this.sendCommandToTerminal = sendCommandToTerminal;
    this.getAllowlist = getAllowlist || (() => DEFAULT_ALLOWLIST);
  }

  start() {
    if (this.server) return this.getStatus();
    this.server = http.createServer((req, res) => this._handle(req, res));
    this.server.listen(this.port, '127.0.0.1');
    this.enabled = true;
    logEvent('MCP_BRIDGE_STARTED', { port: this.port });
    return this.getStatus();
  }

  stop() {
    if (this.server) {
      this.server.close();
      this.server = null;
    }
    this.enabled = false;
    logEvent('MCP_BRIDGE_STOPPED', {});
    return this.getStatus();
  }

  getStatus() {
    return {
      enabled: this.enabled,
      url: `http://127.0.0.1:${this.port}/mcp`,
      token: this.enabled ? this.token : null
    };
  }

  _isAllowed(cmd) {
    const patterns = this.getAllowlist();
    for (const pat of patterns) {
      try {
        if (new RegExp(pat).test(cmd)) return true;
      } catch {}
    }
    return false;
  }

  _handle(req, res) {
    res.setHeader('Content-Type', 'application/json');
    const auth = req.headers['authorization'] || '';
    if (auth !== `Bearer ${this.token}`) {
      res.writeHead(401);
      res.end(JSON.stringify({ error: 'Unauthorized: invalid MCP session token' }));
      return;
    }
    if (req.method !== 'POST' || req.url !== '/mcp') {
      res.writeHead(404);
      res.end(JSON.stringify({ error: 'Not found' }));
      return;
    }
    let body = '';
    req.on('data', chunk => {
      body += chunk;
      if (body.length > 65536) req.destroy();
    });
    req.on('end', () => {
      try {
        const rpc = JSON.parse(body);
        const { id, method, params = {} } = rpc;

        if (method === 'tools/list') {
          res.writeHead(200);
          res.end(JSON.stringify({
            jsonrpc: '2.0',
            id,
            result: {
              tools: [
                { name: 'terminal_read_sanitized_context', description: 'Reads recent sanitized terminal output (secrets redacted).' },
                { name: 'terminal_exec_allowlisted', description: 'Executes a read-only/allowlisted command in the active pane.' }
              ]
            }
          }));
          return;
        }

        if (method === 'tools/call') {
          const toolName = params.name;
          if (toolName === 'terminal_read_sanitized_context') {
            const info = this.getActiveTerminalInfo();
            const safe = redactSecrets(info.recentOutput || '');
            logEvent('MCP_READ_CONTEXT', { redacted: safe.count });
            res.writeHead(200);
            res.end(JSON.stringify({
              jsonrpc: '2.0',
              id,
              result: { cwd: info.cwd, output: safe.sanitized, secretsRedacted: safe.count }
            }));
            return;
          }

          if (toolName === 'terminal_exec_allowlisted') {
            const cmd = String(params.arguments?.command || '').trim();
            const evalRes = evaluateCommand(cmd);
            if (!this._isAllowed(cmd) || evalRes.risk !== 'SAFE') {
              logEvent('MCP_EXEC_BLOCKED', { cmd, risk: evalRes.risk });
              res.writeHead(403);
              res.end(JSON.stringify({
                jsonrpc: '2.0',
                id,
                error: { code: -32001, message: 'Command blocked by AegisTerm MCP allowlist policy.' }
              }));
              return;
            }
            this.sendCommandToTerminal(cmd);
            logEvent('MCP_EXEC_ALLOWED', { cmd });
            res.writeHead(200);
            res.end(JSON.stringify({ jsonrpc: '2.0', id, result: { executed: true, command: cmd } }));
            return;
          }
        }

        res.writeHead(400);
        res.end(JSON.stringify({ jsonrpc: '2.0', id, error: { code: -32601, message: 'Method not found' } }));
      } catch (err) {
        res.writeHead(400);
        res.end(JSON.stringify({ error: err.message }));
      }
    });
  }
}

module.exports = { MCPBridge, DEFAULT_ALLOWLIST };
