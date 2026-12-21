'use strict';

const http = require('http');
const crypto = require('crypto');
const { evaluateCommand, redactSecrets } = require('./security');
const { logEvent } = require('./audit');

const DEFAULT_ALLOWLIST = [
  '^git\\s+status(?:\\s+[\\w./=-]+)*$',
  '^git\\s+log(?:\\s+[\\w./=+-]+)*$',
  '^git\\s+branch(?:\\s+(?:-a|-r|-vv|--list|--show-current))*$',
  '^ls(?:\\s+[\\w./=-]+)*$',
  '^pwd$',
  '^whoami$',
  '^npm\\s+audit(?:\\s+(?:--json|--audit-level=\\w+|--omit=\\w+))*$',
  '^uname(?:\\s+[\\w=-]+)*$'
];
const LEGACY_DEFAULT_ALLOWLIST = [
  '^git\\s+(status|diff|log|branch)\\b',
  '^ls(\\s|$)',
  '^pwd$',
  '^whoami$',
  '^npm\\s+(test|run\\s+lint|audit)\\b',
  '^pytest\\b',
  '^uname\\b'
];
const SHELL_OPERATOR_PATTERN = /[;&|<>`\\\n\r]|\$\(|\$\{/;

class MCPBridge {
  constructor(getActiveTerminalInfo, sendCommandToTerminal, getAllowlist, auditLog = logEvent) {
    this.server = null;
    this.startPromise = null;
    this.port = 43117;
    this.token = crypto.randomBytes(32).toString('hex');
    this.enabled = false;
    this.getActiveTerminalInfo = getActiveTerminalInfo;
    this.sendCommandToTerminal = sendCommandToTerminal;
    this.getAllowlist = getAllowlist || (() => DEFAULT_ALLOWLIST);
    this.auditLog = auditLog;
  }

  start() {
    if (this.server) return this.getStatus();
    if (this.startPromise) return this.startPromise;

    this.startPromise = new Promise((resolve, reject) => {
      const server = http.createServer((req, res) => this._handle(req, res));
      server.requestTimeout = 10000;
      server.headersTimeout = 5000;
      const handleListenError = (error) => {
        server.close();
        this.server = null;
        this.enabled = false;
        reject(new Error(`MCP bridge could not listen on 127.0.0.1:${this.port}: ${error.message}`));
      };
      server.once('error', handleListenError);
      server.listen(this.port, '127.0.0.1', () => {
        const address = server.address();
        if (this.port === 0 && address && typeof address === 'object') this.port = address.port;
        server.off('error', handleListenError);
        server.on('error', (error) => {
          this.enabled = false;
          this.server = null;
          this.auditLog('MCP_BRIDGE_ERROR', { message: error.message });
        });
        this.server = server;
        this.enabled = true;
        this.auditLog('MCP_BRIDGE_STARTED', { port: this.port });
        resolve(this.getStatus());
      });
    }).finally(() => {
      this.startPromise = null;
    });

    return this.startPromise;
  }

  stop() {
    if (this.server) {
      this.server.close();
      this.server = null;
    }
    this.enabled = false;
    this.auditLog('MCP_BRIDGE_STOPPED', {});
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
    const command = String(cmd || '').trim();
    if (!command || command.length > 1024 || SHELL_OPERATOR_PATTERN.test(command)) return false;
    const tokens = command.split(/\s+/);
    if (tokens.some(token => /^(?:--output(?:=|$)|-o\\w*|--ext-diff$|--textconv$|--no-index$|--fix$|--force$)/.test(token))) return false;

    let patterns = this.getAllowlist();
    if (JSON.stringify(patterns) === JSON.stringify(LEGACY_DEFAULT_ALLOWLIST)) patterns = DEFAULT_ALLOWLIST;
    for (const pat of patterns) {
      try {
        if (new RegExp(`^(?:${pat})$`, 'i').test(command)) return true;
      } catch {}
    }
    return false;
  }

  _handle(req, res) {
    res.setHeader('Content-Type', 'application/json');
    const expectedAuth = Buffer.from(`Bearer ${this.token}`);
    const receivedAuth = Buffer.from(String(req.headers['authorization'] || ''));
    const authenticated = receivedAuth.length === expectedAuth.length &&
      crypto.timingSafeEqual(receivedAuth, expectedAuth);
    if (!authenticated) {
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
    let bodyTooLarge = false;
    req.on('data', chunk => {
      if (bodyTooLarge) return;
      body += chunk;
      if (body.length > 65536) {
        body = '';
        bodyTooLarge = true;
        res.writeHead(413);
        res.end(JSON.stringify({ error: 'Request body is too large.' }));
      }
    });
    req.on('end', () => {
      if (bodyTooLarge) return;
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
            this.auditLog('MCP_READ_CONTEXT', { redacted: safe.count });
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
              this.auditLog('MCP_EXEC_BLOCKED', { cmd, risk: evalRes.risk });
              res.writeHead(403);
              res.end(JSON.stringify({
                jsonrpc: '2.0',
                id,
                error: { code: -32001, message: 'Command blocked by AegisTerm MCP allowlist policy.' }
              }));
              return;
            }
            if (!this.sendCommandToTerminal(cmd)) {
              this.auditLog('MCP_EXEC_BLOCKED', { cmd, risk: 'NO_ACTIVE_PTY' });
              res.writeHead(503);
              res.end(JSON.stringify({
                jsonrpc: '2.0',
                id,
                error: { code: -32002, message: 'No active terminal can accept the command.' }
              }));
              return;
            }
            this.auditLog('MCP_EXEC_ALLOWED', { cmd });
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
