'use strict';

const fs = require('fs');

const STRING_FIELDS = new Set([
  'ollamaUrl',
  'ollamaModel',
  'openaiBaseUrl',
  'openaiModel',
  'anthropicModel',
  'apiKey',
  'theme',
  'customAccent',
  'fontFamily',
  'quickDropHotkey'
]);
const BOOLEAN_FIELDS = new Set([
  'airGapMode',
  'commandGuard',
  'secretScanner',
  'cursorBlink',
  'rgbPulseEnabled',
  'learnWarningApprovals',
  'warnOnUnverifiedInput',
  'copyOnSelect'
]);
const NUMBER_FIELDS = {
  opacity: [0.65, 1],
  fontSize: [10, 22],
  lineHeight: [1, 1.6],
  rgbPulseSpeed: [2, 12],
  rgbPulseIntensity: [20, 100],
  learnWarningThreshold: [2, 10],
  panePadding: [0, 60]
};
const ENUM_FIELDS = {
  aiProvider: new Set(['ollama', 'openai', 'anthropic']),
  cursorStyle: new Set(['bar', 'block', 'underline'])
};

function assertString(value, field) {
  if (typeof value !== 'string') throw new TypeError(`${field} must be a string`);
  if (value.length > 16384) throw new RangeError(`${field} is too long`);
  return value;
}

function validateRegexList(value, field) {
  if (!Array.isArray(value) || value.length > 100) {
    throw new TypeError(`${field} must be an array of at most 100 patterns`);
  }
  return value.map((pattern, index) => {
    const checked = assertString(pattern, `${field}[${index}]`);
    if (checked.length > 512) throw new RangeError(`${field}[${index}] is too long`);
    try {
      new RegExp(checked);
    } catch {
      throw new TypeError(`${field}[${index}] is not a valid regular expression`);
    }
    return checked;
  });
}

function validateSnippets(value) {
  if (!Array.isArray(value) || value.length > 200) throw new TypeError('snippets must be an array of at most 200 items');
  return value.map((item, index) => {
    if (!item || typeof item !== 'object' || Array.isArray(item)) throw new TypeError(`snippets[${index}] must be an object`);
    return {
      name: assertString(item.name, `snippets[${index}].name`).slice(0, 120),
      cmd: assertString(item.cmd, `snippets[${index}].cmd`).slice(0, 4096),
      category: assertString(item.category || '', `snippets[${index}].category`).slice(0, 120)
    };
  });
}

function validateProfiles(value) {
  if (!Array.isArray(value) || value.length > 100) throw new TypeError('profiles must be an array of at most 100 items');
  return value.map((item, index) => {
    if (!item || typeof item !== 'object' || Array.isArray(item)) throw new TypeError(`profiles[${index}] must be an object`);
    if (typeof item.sandbox !== 'boolean') throw new TypeError(`profiles[${index}].sandbox must be a boolean`);
    return {
      name: assertString(item.name, `profiles[${index}].name`).slice(0, 120),
      sandbox: item.sandbox,
      command: assertString(item.command || '', `profiles[${index}].command`).slice(0, 4096)
    };
  });
}

function validateWarningHashes(value) {
  if (!Array.isArray(value) || value.length > 500) throw new TypeError('trustedWarningHashes must be an array of at most 500 hashes');
  return value.map((hash, index) => {
    if (typeof hash !== 'string' || !/^[a-f0-9]{64}$/.test(hash)) {
      throw new TypeError(`trustedWarningHashes[${index}] must be a SHA-256 hash`);
    }
    return hash;
  });
}

function validateWarningCounts(value) {
  if (!value || typeof value !== 'object' || Array.isArray(value) || Object.keys(value).length > 500) {
    throw new TypeError('warningApprovalCounts must be an object with at most 500 entries');
  }
  return Object.fromEntries(Object.entries(value).map(([hash, count]) => {
    if (!/^[a-f0-9]{64}$/.test(hash) || !Number.isInteger(count) || count < 1 || count > 1000) {
      throw new TypeError('warningApprovalCounts entries must map SHA-256 hashes to counts from 1 to 1000');
    }
    return [hash, count];
  }));
}

function validateConfigPatch(input) {
  if (!input || typeof input !== 'object' || Array.isArray(input)) {
    throw new TypeError('Config must be a JSON object');
  }

  const output = {};
  for (const [field, value] of Object.entries(input)) {
    if (STRING_FIELDS.has(field)) {
      output[field] = assertString(value, field);
    } else if (BOOLEAN_FIELDS.has(field)) {
      if (typeof value !== 'boolean') throw new TypeError(`${field} must be a boolean`);
      output[field] = value;
    } else if (field in NUMBER_FIELDS) {
      const [min, max] = NUMBER_FIELDS[field];
      if (typeof value !== 'number' || !Number.isFinite(value) || value < min || value > max) {
        throw new RangeError(`${field} must be between ${min} and ${max}`);
      }
      output[field] = value;
    } else if (field in ENUM_FIELDS) {
      if (!ENUM_FIELDS[field].has(value)) throw new TypeError(`${field} has an unsupported value`);
      output[field] = value;
    } else if (field === 'customGuardRules' || field === 'mcpAllowlist') {
      output[field] = validateRegexList(value, field);
    } else if (field === 'snippets') {
      output[field] = validateSnippets(value);
    } else if (field === 'profiles') {
      output[field] = validateProfiles(value);
    } else if (field === 'trustedWarningHashes') {
      output[field] = validateWarningHashes(value);
    } else if (field === 'warningApprovalCounts') {
      output[field] = validateWarningCounts(value);
    }
  }

  return output;
}

function writeJsonAtomic(filePath, value) {
  const temporaryPath = `${filePath}.${process.pid}.${Date.now()}.tmp`;
  try {
    fs.writeFileSync(temporaryPath, JSON.stringify(value, null, 2), { mode: 0o600, flag: 'wx' });
    fs.chmodSync(temporaryPath, 0o600);
    fs.renameSync(temporaryPath, filePath);
  } catch (error) {
    try { fs.rmSync(temporaryPath, { force: true }); } catch {}
    throw error;
  }
}

module.exports = { validateConfigPatch, writeJsonAtomic };
