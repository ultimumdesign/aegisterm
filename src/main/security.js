'use strict';

const APP_VERSION = require('../../package.json').version;
const crypto = require('crypto');

const COMMAND_RULES = [
  {
    id: 'RM_ROOT_OR_HOME',
    severity: 'CRITICAL',
    pattern: /\brm\s+-[a-zA-Z]*[rf][a-zA-Z]*\s+(?:\/|~|\$HOME|\*|\.\/\*)(?:\s|$)/,
    title: 'Destructive recursive deletion',
    detail: 'Attempts to recursively force-delete a root, home, or wildcard directory.'
  },
  {
    id: 'PIPE_TO_SHELL',
    severity: 'CRITICAL',
    pattern: /\b(?:curl|wget)\b[^\n|]*\|\s*(?:sudo\s+)?(?:sh|bash|zsh|fish|python3?|node)\b/,
    title: 'Remote script piped directly to shell',
    detail: 'Executing remote scripts without inspection is a primary supply-chain attack vector. Download and inspect first.'
  },
  {
    id: 'SKIP_AGENT_PERMISSIONS',
    severity: 'CRITICAL',
    pattern: /--dangerously-skip-permissions|--yolo\b/,
    title: 'Unrestricted AI agent execution flag',
    detail: 'Bypasses safety confirmations outside a sandbox. Run inside an isolated Docker container instead.'
  },
  {
    id: 'RAW_DISK_WRITE',
    severity: 'CRITICAL',
    pattern: /\b(?:dd\s+.*of=\/dev\/|mkfs\.|diskutil\s+eraseDisk)/,
    title: 'Direct disk / block device overwrite',
    detail: 'Can permanently destroy partitions or macOS volumes.'
  },
  {
    id: 'FORK_BOMB',
    severity: 'CRITICAL',
    pattern: /:\(\)\s*\{\s*:\s*\|\s*:\s*&\s*\}\s*;\s*:/,
    title: 'Fork bomb detected',
    detail: 'Will exhaust process table and freeze macOS.'
  },
  {
    id: 'GIT_FORCE_MAIN',
    severity: 'HIGH',
    pattern: /\bgit\s+push\b[^\n]*(?:--force|-f)\b[^\n]*\b(?:main|master|prod|production)\b/,
    title: 'Force push to protected branch',
    detail: 'Rewrites shared history on main/master/production. Prefer --force-with-lease on feature branches.'
  },
  {
    id: 'CHMOD_777',
    severity: 'HIGH',
    pattern: /\bchmod\b[^\n]*\b(?:0?777|a\+rwx)\b/,
    title: 'World-writable permissions (777)',
    detail: 'Grants read/write/execute to all local users. Use least-privilege modes (e.g. 600, 644, 750).'
  },
  {
    id: 'DOCKER_PRIVILEGED',
    severity: 'HIGH',
    pattern: /\bdocker\s+run\b[^\n]*(?:--privileged|-v\s+\/:\s*\/|--pid=host|--net=host)/,
    title: 'Privileged Docker container escape risk',
    detail: 'Grants container near-root host access, breaking isolation.'
  },
  {
    id: 'SENSITIVE_KEY_EXPOSURE',
    severity: 'HIGH',
    pattern: /\b(?:cat|less|head|tail|pbcopy)\b[^\n]*(?:~\/\.ssh\/id_|~\/\.aws\/credentials|\.env(?:\.prod|\.local)?\b)/,
    title: 'Reading sensitive key or credential file',
    detail: 'Printing private keys or .env secrets to scrollback/clipboard risks accidental exfiltration.'
  },
  {
    id: 'ENCODED_EXEC',
    severity: 'HIGH',
    pattern: /\bbase64\s+(?:-d|-D|--decode)\b[^\n]*\|\s*(?:sh|bash|zsh|eval)/,
    title: 'Obfuscated base64 command execution',
    detail: 'Decoding and immediately executing opaque payloads can hide malicious commands.'
  },
  {
    id: 'SUDO_USAGE',
    severity: 'MEDIUM',
    pattern: /^\s*sudo\s+/,
    title: 'Elevated privileges (sudo)',
    detail: 'Command requests root execution. Verify arguments carefully.'
  }
];

const SECRET_PATTERNS = [
  { name: 'AWS Access Key', regex: /\bAKIA[0-9A-Z]{16}\b/g },
  { name: 'GitHub Token', regex: /\b(?:ghp|gho|ghu|ghs|ghr)_[A-Za-z0-9]{36}\b|\bgithub_pat_[A-Za-z0-9_]{22,82}\b/g },
  { name: 'OpenAI / Anthropic Key', regex: /\bsk-(?:proj-|ant-api\d{2}-)?[A-Za-z0-9_-]{24,}\b/g },
  { name: 'Google API Key', regex: /\bAIza[0-9A-Za-z\-_]{35}\b/g },
  { name: 'Slack Token', regex: /\bxox[baprs]-[0-9A-Za-z-]{10,48}\b/g },
  { name: 'Stripe Secret Key', regex: /\b(?:sk|rk)_live_[0-9a-zA-Z]{24,}\b/g },
  { name: 'Private Key Block', regex: /-----BEGIN (?:RSA |EC |OPENSSH |PGP )?PRIVATE KEY-----[\s\S]*?-----END (?:RSA |EC |OPENSSH |PGP )?PRIVATE KEY-----/g },
  { name: 'Bearer / JWT Token', regex: /\beyJ[A-Za-z0-9_-]{10,}\.[A-Za-z0-9_-]{10,}\.[A-Za-z0-9_-]{10,}\b/g },
  { name: 'Generic Secret Assignment', regex: /\b((?:API_KEY|SECRET_KEY|ACCESS_TOKEN|AUTH_TOKEN|PRIVATE_KEY|DB_PASSWORD|PASSWORD)\s*[:=]\s*['"]?)([A-Za-z0-9_\-\/+=.@!#$%^&*]{12,})(['"]?)/gi }
];

const SENSITIVE_ENV_PREFIXES = [
  'AWS_', 'OPENAI_', 'ANTHROPIC_', 'GEMINI_', 'GOOGLE_API', 'GITHUB_TOKEN',
  'GH_TOKEN', 'STRIPE_', 'SLACK_', 'NPM_TOKEN', 'DOCKER_PASSWORD', 'SECRET', 'PRIVATE_KEY'
];

const INVISIBLE_CHAR_REGEX = /[\u200B-\u200F\u202A-\u202E\u2066-\u2069\uFEFF]/;

function evaluateCommand(command, { isPaste = false, customPatterns = [] } = {}) {
  const raw = String(command || '');
  const trimmed = raw.trim();
  if (!trimmed) return { risk: 'SAFE', findings: [] };

  const findings = [];

  if (INVISIBLE_CHAR_REGEX.test(raw)) {
    findings.push({
      id: 'TROJAN_UNICODE',
      severity: 'CRITICAL',
      title: 'Hidden bidirectional or zero-width Unicode characters',
      detail: 'Command contains invisible control characters commonly used in Trojan Source / paste-jacking attacks.'
    });
  }

  if (isPaste && /[\r\n]/.test(trimmed)) {
    findings.push({
      id: 'MULTILINE_PASTE',
      severity: 'HIGH',
      title: 'Multi-line paste with embedded newline execution',
      detail: 'Pasting text with newlines can immediately execute hidden commands before you inspect them.'
    });
  }

  for (const rule of COMMAND_RULES) {
    if (rule.pattern.test(trimmed)) {
      findings.push({
        id: rule.id,
        severity: rule.severity,
        title: rule.title,
        detail: rule.detail
      });
    }
  }

  // Evaluate user-defined custom regex rules
  for (const pat of customPatterns || []) {
    if (!pat || typeof pat !== 'string') continue;
    try {
      const rx = new RegExp(pat, 'i');
      if (rx.test(trimmed)) {
        findings.push({
          id: 'CUSTOM_GUARD_RULE',
          severity: 'HIGH',
          title: `Matched custom guard rule: /${pat}/`,
          detail: 'Flagged by your custom AegisTerm security policy.'
        });
      }
    } catch {
      // Skip invalid user regex
    }
  }

  const secrets = detectSecrets(trimmed);
  if (secrets.length > 0) {
    findings.push({
      id: 'SECRET_IN_COMMAND',
      severity: 'HIGH',
      title: `Secret detected in command (${secrets.map(s => s.name).join(', ')})`,
      detail: 'Running secrets inline saves them into shell history. Use a secret manager or env injection instead.'
    });
  }

  let risk = 'SAFE';
  if (findings.some(f => f.severity === 'CRITICAL')) risk = 'CRITICAL';
  else if (findings.some(f => f.severity === 'HIGH')) risk = 'HIGH';
  else if (findings.some(f => f.severity === 'MEDIUM')) risk = 'MEDIUM';

  return { risk, findings };
}

function detectSecrets(text) {
  return detectSecretMatches(text).reduce((found, match) => {
    if (!found.some(item => item.name === match.name)) found.push({ name: match.name });
    return found;
  }, []);
}

function detectSecretMatches(text) {
  if (!text) return [];
  const matches = [];
  const value = String(text);
  for (const pattern of SECRET_PATTERNS) {
    pattern.regex.lastIndex = 0;
    let match;
    while ((match = pattern.regex.exec(value)) !== null) {
      matches.push({ name: pattern.name, start: match.index, end: match.index + match[0].length });
      if (match[0].length === 0) pattern.regex.lastIndex += 1;
    }
  }
  return matches;
}

function detectNewSecrets(previousText, newText) {
  const overlap = String(previousText || '').slice(-14000);
  const joined = `${overlap}${newText || ''}`;
  const newMatches = detectSecretMatches(joined).filter(match => match.end > overlap.length);
  return newMatches.reduce((found, match) => {
    if (!found.some(item => item.name === match.name)) found.push({ name: match.name });
    return found;
  }, []);
}

function redactSecrets(text) {
  if (!text) return { sanitized: '', count: 0, types: [] };
  let sanitized = String(text);
  let count = 0;
  const types = new Set();

  for (const p of SECRET_PATTERNS) {
    p.regex.lastIndex = 0;
    if (p.name === 'Generic Secret Assignment') {
      sanitized = sanitized.replace(p.regex, (_match, prefix, _val, suffix) => {
        count++;
        types.add(p.name);
        return `${prefix}[REDACTED:${p.name}]${suffix}`;
      });
    } else {
      sanitized = sanitized.replace(p.regex, () => {
        count++;
        types.add(p.name);
        return `[REDACTED:${p.name}]`;
      });
    }
  }

  return { sanitized, count, types: Array.from(types) };
}

function buildSanitizedEnv(baseEnv, sandboxMode = false) {
  const env = { ...baseEnv, TERM: 'xterm-256color', COLORTERM: 'truecolor', AEGISTERM: APP_VERSION };
  if (sandboxMode) {
    for (const key of Object.keys(env)) {
      const upper = key.toUpperCase();
      if (SENSITIVE_ENV_PREFIXES.some(prefix => upper.includes(prefix))) {
        delete env[key];
      }
    }
    env.AEGISTERM_SANDBOX = '1';
  }
  return env;
}

function fingerprintCommand(command) {
  return crypto.createHash('sha256').update(String(command || '').trim()).digest('hex');
}

function recordWarningApproval(config, command) {
  if (!config.learnWarningApprovals) return { enabled: false, learned: false, count: 0 };

  const evaluation = evaluateCommand(command, { customPatterns: config.customGuardRules || [] });
  if (evaluation.risk === 'SAFE' || evaluation.risk === 'CRITICAL') {
    return { enabled: true, learned: false, count: 0 };
  }

  const fingerprint = fingerprintCommand(command);
  const warningApprovalCounts = Object.fromEntries(
    Object.entries(config.warningApprovalCounts || {}).slice(-499)
  );
  const count = (Number(warningApprovalCounts[fingerprint]) || 0) + 1;
  warningApprovalCounts[fingerprint] = count;

  const trustedWarningHashes = new Set(config.trustedWarningHashes || []);
  const learned = count >= Number(config.learnWarningThreshold || 3);
  if (learned) trustedWarningHashes.add(fingerprint);

  return {
    enabled: true,
    learned,
    count,
    fingerprint,
    warningApprovalCounts,
    trustedWarningHashes: Array.from(trustedWarningHashes).slice(-500)
  };
}

module.exports = {
  evaluateCommand,
  detectSecrets,
  detectNewSecrets,
  fingerprintCommand,
  recordWarningApproval,
  redactSecrets,
  buildSanitizedEnv
};
