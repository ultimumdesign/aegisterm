'use strict';

const { app, BrowserWindow, ipcMain, clipboard, shell, globalShortcut, Notification, dialog, session } = require('electron');
const path = require('path');
const { pathToFileURL } = require('url');
const fs = require('fs');
const os = require('os');
const pty = require('node-pty');

const {
  evaluateCommand,
  detectNewSecrets,
  fingerprintCommand,
  recordWarningApproval,
  redactSecrets,
  buildSanitizedEnv
} = require('./security');
const { CONFIG_DIR, logEvent, verifyChain, getRecentEvents } = require('./audit');
const { listOllamaModels, queryAI } = require('./ai');
const { MCPBridge, DEFAULT_ALLOWLIST } = require('./mcp-bridge');
const { parseSSHConfig } = require('./ssh');
const { buildAppMenu } = require('./menu');
const { validateConfigPatch, writeJsonAtomic } = require('./config');

const CONFIG_FILE = path.join(CONFIG_DIR, 'config.json');

const DEFAULT_CONFIG = {
  aiProvider: 'ollama',
  ollamaUrl: 'http://127.0.0.1:11434',
  ollamaModel: 'qwen2.5-coder:7b',
  openaiBaseUrl: 'https://api.openai.com/v1',
  openaiModel: 'gpt-4o-mini',
  anthropicModel: 'claude-3-5-sonnet-latest',
  apiKey: '',
  airGapMode: true,
  commandGuard: true,
  secretScanner: true,
  customGuardRules: [],
  mcpAllowlist: DEFAULT_ALLOWLIST,
  theme: 'obsidian-glass',
  customAccent: '',
  opacity: 0.92,
  fontFamily: "'JetBrains Mono', 'SF Mono', Menlo, monospace",
  fontSize: 13,
  lineHeight: 1.25,
  cursorStyle: 'bar',
  cursorBlink: true,
  rgbPulseEnabled: false,
  rgbPulseSpeed: 6,
  rgbPulseIntensity: 60,
  learnWarningApprovals: true,
  learnWarningThreshold: 3,
  warnOnUnverifiedInput: true,
  warningApprovalCounts: {},
  trustedWarningHashes: [],
  panePadding: 10,
  copyOnSelect: false,
  quickDropHotkey: 'Option+Space',
  snippets: [
    { name: 'Git Graph', cmd: 'git log --oneline --graph --decorate --all -n 20', category: 'Git' },
    { name: 'Docker Cleanup (Safe)', cmd: 'docker system df && docker container prune', category: 'Docker' },
    { name: 'Kill Port 3000', cmd: 'lsof -ti:3000 | xargs kill -9', category: 'Network' },
    { name: 'Tailscale Status', cmd: 'tailscale status', category: 'Network' }
  ],
  profiles: [
    { name: 'Local zsh', sandbox: false, command: '' },
    { name: 'Sanitized Environment zsh', sandbox: true, command: '' },
    { name: 'Air-Gapped Alpine Docker', sandbox: true, command: 'docker run --rm -it --network none --cap-drop ALL alpine:latest sh' }
  ]
};

let mainWindow = null;
const ptys = new Map();
const ptyBuffers = new Map();
let activePaneId = null;

function loadConfig() {
  if (!fs.existsSync(CONFIG_DIR)) {
    fs.mkdirSync(CONFIG_DIR, { recursive: true, mode: 0o700 });
  }
  if (!fs.existsSync(CONFIG_FILE)) {
    writeJsonAtomic(CONFIG_FILE, DEFAULT_CONFIG);
    return { ...DEFAULT_CONFIG };
  }
  try {
    fs.chmodSync(CONFIG_FILE, 0o600);
    const parsed = JSON.parse(fs.readFileSync(CONFIG_FILE, 'utf8'));
    if (!parsed || typeof parsed !== 'object' || Array.isArray(parsed)) throw new TypeError('Config must be a JSON object');
    const saved = {};
    for (const [field, value] of Object.entries(parsed)) {
      try {
        Object.assign(saved, validateConfigPatch({ [field]: value }));
      } catch (error) {
        console.error(`AegisTerm ignored invalid config field ${field}: ${error.message}`);
      }
    }
    return { ...DEFAULT_CONFIG, ...saved };
  } catch (error) {
    console.error(`AegisTerm ignored an invalid config file: ${error.message}`);
    return { ...DEFAULT_CONFIG };
  }
}

function saveConfig(next) {
  const merged = { ...loadConfig(), ...validateConfigPatch(next) };
  writeJsonAtomic(CONFIG_FILE, merged);
  registerQuickDropHotkey(merged.quickDropHotkey);
  return merged;
}

function registerQuickDropHotkey(accelerator) {
  globalShortcut.unregisterAll();
  if (!accelerator) return;
  try {
    globalShortcut.register(accelerator, () => {
      if (!mainWindow) return;
      if (mainWindow.isVisible() && mainWindow.isFocused()) {
        mainWindow.hide();
      } else {
        mainWindow.show();
        mainWindow.focus();
      }
    });
  } catch {}
}

const mcpBridge = new MCPBridge(
  () => ({
    cwd: os.homedir(),
    recentOutput: activePaneId ? (ptyBuffers.get(activePaneId) || '') : ''
  }),
  (cmd) => {
    if (!activePaneId || !ptys.has(activePaneId)) return false;
    mainWindow?.webContents.send('pty:external-input', { id: activePaneId });
    ptys.get(activePaneId).write(`\x03${cmd}\r`);
    return true;
  },
  () => loadConfig().mcpAllowlist || DEFAULT_ALLOWLIST
);

function createWindow() {
  const cfg = loadConfig();
  mainWindow = new BrowserWindow({
    width: 1340,
    height: 860,
    minWidth: 560,
    minHeight: 420,
    titleBarStyle: 'hiddenInset',
    trafficLightPosition: { x: 14, y: 13 },
    vibrancy: 'under-window',
    visualEffectState: 'active',
    transparent: true,
    backgroundColor: '#00000000',
    webPreferences: {
      preload: path.join(__dirname, 'preload.js'),
      contextIsolation: true,
      nodeIntegration: false,
      sandbox: true,
      spellcheck: false,
      devTools: !app.isPackaged,
      webviewTag: false
    }
  });

  const rendererPath = path.join(__dirname, '../renderer/index.html');
  const rendererUrl = pathToFileURL(rendererPath).toString();
  mainWindow.loadFile(rendererPath);
  mainWindow.webContents.on('will-navigate', (event, url) => {
    if (url !== rendererUrl) event.preventDefault();
  });

  mainWindow.webContents.setWindowOpenHandler(({ url }) => {
    if (/^https?:\/\//i.test(url)) shell.openExternal(url);
    return { action: 'deny' };
  });

  buildAppMenu((channel, payload) => {
    if (mainWindow && !mainWindow.isDestroyed()) {
      mainWindow.webContents.send(channel, payload);
    }
  });

  registerQuickDropHotkey(cfg.quickDropHotkey);
  logEvent('APP_START', { version: app.getVersion(), platform: process.platform, arch: process.arch });
}

app.whenReady().then(() => {
  session.defaultSession.setPermissionRequestHandler((_contents, _permission, callback) => callback(false));
  createWindow();
  app.on('activate', () => {
    if (BrowserWindow.getAllWindows().length === 0) createWindow();
    else if (mainWindow) mainWindow.show();
  });
});

app.on('will-quit', () => globalShortcut.unregisterAll());

app.on('window-all-closed', () => {
  for (const proc of ptys.values()) {
    try { proc.kill(); } catch {}
  }
  ptys.clear();
  mcpBridge.stop();
  if (process.platform !== 'darwin') app.quit();
});

// --- PTY IPC ---
ipcMain.handle('pty:create', (_evt, { id, cols = 100, rows = 30, sandbox = false, cwd }) => {
  const defaultShell = process.env.SHELL || '/bin/zsh';
  const env = buildSanitizedEnv(process.env, sandbox);
  const startDir = cwd && fs.existsSync(cwd) ? cwd : os.homedir();

  const proc = pty.spawn(defaultShell, ['-l'], {
    name: 'xterm-256color',
    cols,
    rows,
    cwd: startDir,
    env
  });

  ptys.set(id, proc);
  ptyBuffers.set(id, '');
  activePaneId = id;

  proc.onData(data => {
    const prev = ptyBuffers.get(id) || '';
    const updated = (prev + data).slice(-14000);
    ptyBuffers.set(id, updated);

    const cfg = loadConfig();
    let secretHits = [];
    if (cfg.secretScanner) {
      secretHits = detectNewSecrets(prev, data);
      if (secretHits.length > 0) {
        logEvent('SECRET_IN_OUTPUT', { paneId: id, types: secretHits.map(s => s.name) });
      }
    }

    if (mainWindow && !mainWindow.isDestroyed()) {
      mainWindow.webContents.send('pty:data', { id, data, secretHits });
    }
  });

  proc.onExit(({ exitCode }) => {
    ptys.delete(id);
    ptyBuffers.delete(id);
    if (mainWindow && !mainWindow.isDestroyed()) {
      mainWindow.webContents.send('pty:exit', { id, exitCode });
    }
  });

  logEvent('PTY_CREATED', { id, sandbox, shell: defaultShell });
  return { ok: true, id, sandbox };
});

ipcMain.on('pty:write', (_evt, { id, data }) => {
  const proc = ptys.get(id);
  if (proc) proc.write(data);
});

ipcMain.on('pty:resize', (_evt, { id, cols, rows }) => {
  const proc = ptys.get(id);
  if (proc && cols > 0 && rows > 0) {
    try { proc.resize(cols, rows); } catch {}
  }
});

ipcMain.on('pty:focus', (_evt, { id }) => { activePaneId = id; });

ipcMain.on('pty:kill', (_evt, { id }) => {
  const proc = ptys.get(id);
  if (proc) {
    try { proc.kill(); } catch {}
    ptys.delete(id);
    ptyBuffers.delete(id);
  }
});

// --- Security, SSH & Audit IPC ---
ipcMain.handle('sec:evaluate', (_evt, { command, isPaste = false }) => {
  const cfg = loadConfig();
  const result = evaluateCommand(command, { isPaste, customPatterns: cfg.customGuardRules || [] });
  if (result.risk !== 'SAFE') {
    logEvent('COMMAND_GUARD_ALERT', { command, risk: result.risk, isPaste, rules: result.findings.map(f => f.id) });
  }
  const fingerprint = fingerprintCommand(command);
  return {
    ...result,
    fingerprint,
    trusted: Boolean(
      cfg.learnWarningApprovals &&
      result.risk !== 'CRITICAL' &&
      (cfg.trustedWarningHashes || []).includes(fingerprint)
    )
  };
});

ipcMain.handle('sec:recordApproval', (_evt, { command }) => {
  const approval = recordWarningApproval(loadConfig(), command);
  if (!approval.enabled || !approval.warningApprovalCounts) return approval;
  return {
    ...approval,
    config: saveConfig({
      warningApprovalCounts: approval.warningApprovalCounts,
      trustedWarningHashes: approval.trustedWarningHashes
    })
  };
});

ipcMain.handle('sec:clearLearned', () => {
  const config = saveConfig({ warningApprovalCounts: {}, trustedWarningHashes: [] });
  return { ok: true, config };
});

ipcMain.handle('sec:redact', (_evt, { text }) => redactSecrets(text));

ipcMain.handle('sec:wipeClipboard', () => {
  clipboard.writeText('');
  logEvent('CLIPBOARD_WIPED', {});
  return { ok: true };
});

ipcMain.handle('ssh:hosts', () => parseSSHConfig());

ipcMain.handle('sys:notify', (_evt, { title, body }) => {
  if (Notification.isSupported()) new Notification({ title, body }).show();
  return { ok: true };
});

ipcMain.handle('sys:copy', (_evt, { text }) => {
  clipboard.writeText(String(text || ''));
  return { ok: true };
});

ipcMain.handle('audit:status', () => ({
  chain: verifyChain(),
  recent: getRecentEvents(40)
}));

// --- AI IPC ---
ipcMain.handle('ai:models', async () => {
  const cfg = loadConfig();
  return listOllamaModels(cfg.ollamaUrl, { allowRemote: !cfg.airGapMode });
});

ipcMain.handle('ai:query', async (_evt, { mode, prompt, paneId }) => {
  const cfg = loadConfig();
  const terminalContext = ptyBuffers.get(paneId || activePaneId) || '';
  return queryAI({ mode, prompt, terminalContext, config: cfg });
});

// --- Config & Dotfiles Export/Import ---
ipcMain.handle('config:get', () => loadConfig());
ipcMain.handle('config:set', (_evt, next) => saveConfig(next));

ipcMain.handle('config:export', async () => {
  const cfg = { ...loadConfig(), apiKey: '' };
  const { canceled, filePath } = await dialog.showSaveDialog(mainWindow, {
    title: 'Export AegisTerm Config (Dotfiles Safe)',
    defaultPath: 'aegisterm.config.json',
    filters: [{ name: 'JSON', extensions: ['json'] }]
  });
  if (canceled || !filePath) return { ok: false };
  fs.writeFileSync(filePath, JSON.stringify(cfg, null, 2), 'utf8');
  return { ok: true, filePath };
});

ipcMain.handle('config:import', async () => {
  const { canceled, filePaths } = await dialog.showOpenDialog(mainWindow, {
    title: 'Import AegisTerm Config',
    properties: ['openFile'],
    filters: [{ name: 'JSON', extensions: ['json'] }]
  });
  if (canceled || !filePaths?.[0]) return { ok: false };
  try {
    if (fs.statSync(filePaths[0]).size > 1024 * 1024) throw new RangeError('Config file must be smaller than 1 MB');
    const parsed = JSON.parse(fs.readFileSync(filePaths[0], 'utf8'));
    if (!parsed || typeof parsed !== 'object' || Array.isArray(parsed)) throw new TypeError('Config must be a JSON object');
    delete parsed.apiKey;
    const saved = saveConfig(parsed);
    return { ok: true, config: saved };
  } catch (error) {
    return { ok: false, error: error.message };
  }
});

// --- MCP IPC ---
ipcMain.handle('mcp:toggle', async (_evt, { enable }) => {
  try {
    return { ok: true, ...(enable ? await mcpBridge.start() : mcpBridge.stop()) };
  } catch (error) {
    return { ok: false, error: error.message };
  }
});
ipcMain.handle('mcp:status', () => mcpBridge.getStatus());
