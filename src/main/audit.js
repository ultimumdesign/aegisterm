'use strict';

const fs = require('fs');
const path = require('path');
const os = require('os');
const crypto = require('crypto');
const { redactSecrets } = require('./security');

const CONFIG_DIR = path.join(os.homedir(), '.aegisterm');
const AUDIT_FILE = path.join(CONFIG_DIR, 'audit.jsonl');

function ensureDir(dirPath = CONFIG_DIR) {
  if (!fs.existsSync(dirPath)) {
    fs.mkdirSync(dirPath, { recursive: true, mode: 0o700 });
  }
  fs.chmodSync(dirPath, 0o700);
}

function getLastHash(auditPath = AUDIT_FILE) {
  ensureDir(path.dirname(auditPath));
  if (!fs.existsSync(auditPath)) return 'GENESIS';
  try {
    const content = fs.readFileSync(auditPath, 'utf8').trim();
    if (!content) return 'GENESIS';
    const lines = content.split('\n');
    const last = JSON.parse(lines[lines.length - 1]);
    return last.hash || 'GENESIS';
  } catch {
    return 'GENESIS';
  }
}

function logEvent(type, payload = {}, auditPath = AUDIT_FILE) {
  ensureDir(path.dirname(auditPath));
  const prevHash = getLastHash(auditPath);
  const safePayload = {};
  for (const [k, v] of Object.entries(payload)) {
    safePayload[k] = typeof v === 'string' ? redactSecrets(v).sanitized : v;
  }

  const entry = {
    ts: new Date().toISOString(),
    type,
    payload: safePayload,
    prevHash
  };
  const hash = crypto
    .createHash('sha256')
    .update(JSON.stringify(entry))
    .digest('hex');

  const record = { ...entry, hash };
  fs.appendFileSync(auditPath, JSON.stringify(record) + '\n', { mode: 0o600 });
  fs.chmodSync(auditPath, 0o600);
  return record;
}

function verifyChain(auditPath = AUDIT_FILE) {
  ensureDir(path.dirname(auditPath));
  if (!fs.existsSync(auditPath)) return { valid: true, count: 0 };
  const raw = fs.readFileSync(auditPath, 'utf8').trim();
  if (!raw) return { valid: true, count: 0 };

  const lines = raw.split('\n');
  let expectedPrev = 'GENESIS';
  for (let i = 0; i < lines.length; i++) {
    try {
      const rec = JSON.parse(lines[i]);
      if (rec.prevHash !== expectedPrev) {
        return { valid: false, brokenAt: i + 1, count: lines.length };
      }
      const { hash, ...body } = rec;
      const computed = crypto.createHash('sha256').update(JSON.stringify(body)).digest('hex');
      if (computed !== hash) {
        return { valid: false, brokenAt: i + 1, count: lines.length };
      }
      expectedPrev = hash;
    } catch {
      return { valid: false, brokenAt: i + 1, count: lines.length };
    }
  }
  return { valid: true, count: lines.length };
}

function getRecentEvents(limit = 50, auditPath = AUDIT_FILE) {
  ensureDir(path.dirname(auditPath));
  if (!fs.existsSync(auditPath)) return [];
  const raw = fs.readFileSync(auditPath, 'utf8').trim();
  if (!raw) return [];
  const lines = raw.split('\n').slice(-limit);
  return lines.map(l => {
    try { return JSON.parse(l); } catch { return null; }
  }).filter(Boolean).reverse();
}

module.exports = {
  CONFIG_DIR,
  AUDIT_FILE,
  logEvent,
  verifyChain,
  getRecentEvents
};
