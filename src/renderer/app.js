'use strict';

const Terminal = window.Terminal;
const FitAddon = window.FitAddon?.FitAddon;
const WebLinksAddon = window.WebLinksAddon?.WebLinksAddon;
const SearchAddon = window.SearchAddon?.SearchAddon;
const WebglAddon = window.WebglAddon?.WebglAddon;
const THEMES = window.AEGIS_THEMES;
const InputTracker = window.AEGIS_INPUT_TRACKER;
const { escapeHtml } = window.AEGIS_DOM_UTILS;

let config = {};
let tabs = [];
let activeTabId = null;
let activePaneId = null;
let secretCount = 0;
let broadcastMode = false;
let zoomedPaneId = null;
let pendingGuardedAction = null;

const panesMap = new Map(); // paneId -> { id, tabId, term, fit, search, el, input, sandbox }

const SEC_QUICK_TOOLS = [
  {
    name: 'macOS Security Posture Check',
    desc: 'SIP, FileVault, Firewall, Gatekeeper status',
    cmd: 'echo "=== SIP ===" && csrutil status && echo "=== FileVault ===" && fdesetup status && echo "=== Gatekeeper ===" && spctl --status && echo "=== Firewall ===" && /usr/libexec/ApplicationFirewall/socketfilterfw --getglobalstate'
  },
  {
    name: 'Listening Network Ports',
    desc: 'Show all local TCP/UDP listeners & PIDs',
    cmd: 'lsof -i -P -n | grep LISTEN'
  },
  {
    name: 'SSH Key & Config Permissions Audit',
    desc: 'Verify ~/.ssh permissions are 700 / 600',
    cmd: 'ls -la ~/.ssh'
  },
  {
    name: 'Git Working Tree Secret Quick-Scan',
    desc: 'Search staged/unstaged diff for common key prefixes',
    cmd: 'git diff HEAD | grep -En "(AKIA[0-9A-Z]{16}|ghp_[A-Za-z0-9]{36}|sk-[A-Za-z0-9_-]{24,}|BEGIN.*PRIVATE KEY)" || echo "No obvious secrets found in diff."'
  },
  {
    name: 'Launch Air-Gapped Docker Sandbox',
    desc: 'Ephemeral Alpine shell with --network none and read-only cwd',
    cmd: 'docker run --rm -it --network none --cap-drop ALL --security-opt no-new-privileges -v "$(pwd):/workspace:ro" -w /workspace alpine:latest sh'
  }
];

const UTILITY_ICONS = {
  profile: '<svg viewBox="0 0 20 20" aria-hidden="true"><path d="M3.5 5.5h13v10h-13zm3 0V3.5m7 2V3.5M7 10l2 2 4-4" /></svg>',
  snippet: '<svg viewBox="0 0 20 20" aria-hidden="true"><path d="M7.2 4.5 2.8 10l4.4 5.5m5.6-11 4.4 5.5-4.4 5.5M11.5 3 8.5 17" /></svg>',
  security: '<svg viewBox="0 0 20 20" aria-hidden="true"><path d="M10 2.5 16.5 5v4.3c0 4-2.7 6.5-6.5 8.2-3.8-1.7-6.5-4.2-6.5-8.2V5zM7.2 9.8l1.8 1.8 3.9-4" /></svg>',
  ssh: '<svg viewBox="0 0 20 20" aria-hidden="true"><path d="M3.5 5.5h6v3h-6zm7.2 0h5.8v3h-5.8zm-7.2 6h5.8v3H3.5zm7 0h6v3h-6zM6.5 2.5v3m7 9v3" /></svg>'
};

let toastTimer = null;
function showToast(msg) {
  const el = document.getElementById('toast');
  if (!el) return;
  el.textContent = msg;
  el.classList.add('show');
  clearTimeout(toastTimer);
  toastTimer = setTimeout(() => el.classList.remove('show'), 2200);
}

function uid(prefix) {
  return `${prefix}-${Math.random().toString(36).slice(2, 9)}`;
}

function getThemeObj(id) {
  return THEMES[id] || THEMES['obsidian-glass'];
}

function applyRgbAesthetics(cfg) {
  const rgbSpeed = Math.min(12, Math.max(2, Number(cfg.rgbPulseSpeed) || 6));
  const rgbIntensity = Math.min(100, Math.max(20, Number(cfg.rgbPulseIntensity) || 60));
  document.documentElement.style.setProperty('--rgb-duration', `${rgbSpeed}s`);
  document.documentElement.style.setProperty('--rgb-intensity', String(rgbIntensity / 100));
  document.body.classList.toggle('rgb-edge', Boolean(cfg.rgbPulseEnabled));
}

function shouldGuard(result) {
  return result.risk !== 'SAFE' && !result.trusted;
}

function applyAesthetics(cfg) {
  const theme = getThemeObj(cfg.theme);
  const root = document.documentElement;
  root.style.setProperty('--bg-rgb', theme.ui.bgRgb);
  root.style.setProperty('--opacity', String(cfg.opacity ?? 0.92));
  root.style.setProperty('--surface', theme.ui.surface);
  root.style.setProperty('--surface-2', theme.ui.surface2);
  root.style.setProperty('--border', theme.ui.border);
  root.style.setProperty('--text', theme.ui.text);
  root.style.setProperty('--muted', theme.ui.muted);
  const accent = cfg.customAccent || theme.ui.accent;
  root.style.setProperty('--accent', accent);
  root.style.setProperty('--rgb-color-1', accent);
  root.style.setProperty('--rgb-color-2', theme.term.magenta);
  root.style.setProperty('--rgb-color-3', theme.term.blue);
  root.style.setProperty('--rgb-color-4', theme.term.cyan);
  root.style.setProperty('--rgb-color-5', theme.term.green);
  root.style.setProperty('--pane-pad', `${cfg.panePadding ?? 10}px`);
  applyRgbAesthetics(cfg);

  // Live update all open xterm instances
  for (const p of panesMap.values()) {
    p.term.options.theme = { ...theme.term, background: 'rgba(0,0,0,0)' };
    p.term.options.fontFamily = cfg.fontFamily || "'JetBrains Mono', 'SF Mono', Menlo, monospace";
    p.term.options.fontSize = Number(cfg.fontSize || 13);
    p.term.options.lineHeight = Number(cfg.lineHeight || 1.25);
    p.term.options.cursorStyle = cfg.cursorStyle || 'bar';
    p.term.options.cursorBlink = Boolean(cfg.cursorBlink);
    try { p.fit.fit(); } catch {}
  }

  const badge = document.getElementById('badge-theme');
  if (badge) badge.textContent = `Theme: ${theme.name}`;
}

async function init() {
  config = await window.aegis.config.get();
  applyAesthetics(config);
  updateStatusBar();

  window.aegis.pty.onData(({ id, data, secretHits }) => {
    const p = panesMap.get(id);
    if (p) {
      p.term.write(data);
      // Mark background tab attention if output arrives while not active
      if (p.tabId !== activeTabId) {
        const tab = tabs.find(t => t.id === p.tabId);
        if (tab && !tab.attention) {
          tab.attention = true;
          renderTabs();
        }
      }
    }
    if (secretHits && secretHits.length > 0) {
      secretCount += secretHits.length;
      updateStatusBar();
    }
  });

  window.aegis.pty.onExit(({ id }) => closePane(id));
  window.aegis.pty.onExternalInput(({ id }) => {
    const pane = panesMap.get(id);
    if (pane) InputTracker.resetInputTracker(pane.input);
  });

  wireUI();
  await createTab({ sandbox: false });
}

function updateStatusBar() {
  const guardEl = document.getElementById('badge-guard');
  guardEl.textContent = `Guard: ${config.commandGuard ? 'ON' : 'OFF'}`;
  guardEl.className = `status-badge ${config.commandGuard ? 'ok' : 'warn'}`;

  const airEl = document.getElementById('badge-airgap');
  airEl.textContent = config.airGapMode ? 'Air-Gap: LOCAL' : `AI: ${config.aiProvider}`;
  airEl.className = `status-badge ${config.airGapMode ? 'ok' : 'warn'}`;

  const secEl = document.getElementById('badge-secrets');
  secEl.textContent = `Secrets: ${secretCount}`;
  secEl.className = `status-badge ${secretCount > 0 ? 'danger' : ''}`;

  window.aegis.mcp.status().then(s => {
    const mcpEl = document.getElementById('badge-mcp');
    mcpEl.textContent = s.enabled ? 'MCP: 127.0.0.1' : 'MCP: OFF';
    mcpEl.className = `status-badge ${s.enabled ? 'ok' : ''}`;
  });
}

function sendToTargets(originPaneId, payload) {
  if (broadcastMode) {
    const tab = tabs.find(t => t.id === activeTabId);
    if (tab) {
      for (const pid of tab.panes) {
        const target = panesMap.get(pid);
        if (target && pid !== originPaneId) {
          if (payload === '\r' || payload === '\x03') InputTracker.resetInputTracker(target.input);
          else InputTracker.markUnreliable(target.input);
        }
        window.aegis.pty.write(pid, payload);
      }
      return;
    }
  }
  window.aegis.pty.write(originPaneId, payload);
}

function injectCommand(paneId, command) {
  const pane = panesMap.get(paneId);
  if (!pane) return;
  InputTracker.consumeInput(pane.input, command);
  window.aegis.pty.write(paneId, command);
  pane.term.focus();
}

async function runCommandInPane(paneId, command) {
  const pane = panesMap.get(paneId);
  if (!pane || !command || pendingGuardedAction || pane.guardPending) return false;

  if (config.commandGuard) {
    pane.guardPending = true;
    try {
      const result = await window.aegis.security.evaluate(command, /[\r\n]/.test(command));
      if (!panesMap.has(paneId)) return false;
      if (shouldGuard(result)) {
        showGuardModal(paneId, command, result, 'execute', false);
        return false;
      }
    } catch (error) {
      pane.guardPending = false;
      showToast(`Command check failed: ${error.message}`);
      return false;
    }
  }

  injectCommand(paneId, command);
  InputTracker.consumeInput(pane.input, '\r');
  window.aegis.pty.write(paneId, '\r');
  pane.guardPending = false;
  return true;
}

async function createPane(tab, { sandbox = false, startupCmd = '' } = {}) {
  const paneId = uid('pane');
  const el = document.createElement('div');
  el.className = 'pane';
  el.dataset.paneId = paneId;

  const termHolder = document.createElement('div');
  termHolder.className = 'pane-term';
  el.appendChild(termHolder);

  const theme = getThemeObj(config.theme);
  const term = new Terminal({
    fontFamily: config.fontFamily || "'JetBrains Mono', 'SF Mono', Menlo, monospace",
    fontSize: Number(config.fontSize || 13),
    lineHeight: Number(config.lineHeight || 1.25),
    cursorStyle: config.cursorStyle || 'bar',
    cursorBlink: Boolean(config.cursorBlink),
    allowTransparency: true,
    allowProposedApi: true,
    scrollback: 10000,
    theme: { ...theme.term, background: 'rgba(0,0,0,0)' }
  });

  const fit = new FitAddon();
  const search = SearchAddon ? new SearchAddon() : null;
  term.loadAddon(fit);
  if (WebLinksAddon) term.loadAddon(new WebLinksAddon());
  if (search) term.loadAddon(search);

  const paneState = {
    id: paneId,
    tabId: tab.id,
    term,
    fit,
    search,
    el,
    input: InputTracker.createInputTracker(),
    guardPending: false,
    sandbox
  };
  panesMap.set(paneId, paneState);
  tab.panes.push(paneId);

  el.addEventListener('mousedown', () => focusPane(paneId));

  renderActiveTab();
  term.open(termHolder);
  if (WebglAddon) { try { term.loadAddon(new WebglAddon()); } catch {} }
  fit.fit();

  // Dynamic tab title from OSC escape sequences (CWD / active process)
  term.onTitleChange(title => {
    if (title && tab.panes[0] === paneId) {
      tab.title = title.length > 22 ? '…' + title.slice(-20) : title;
      renderTabs();
    }
  });

  // Copy-on-select dev ergonomic option
  term.onSelectionChange(() => {
    if (config.copyOnSelect && term.hasSelection()) {
      window.aegis.sys.copy(term.getSelection());
    }
  });

  await window.aegis.pty.create({
    id: paneId,
    cols: term.cols,
    rows: term.rows,
    sandbox
  });

  if (sandbox) {
    term.writeln('\x1b[32m[AegisTerm Sanitized Environment]\x1b[0m Sensitive API/cloud env vars stripped; shell and network remain local-user access.');
  }

  term.onData(async (data) => {
    if (pendingGuardedAction || paneState.guardPending) return;

    // 1. Multi-line / Paste-Jacking Guard (catches pasted payloads with hidden newlines or Trojan Unicode)
    if (config.commandGuard && data.length > 1 && (/[\r\n]/.test(data) || /[\u200B-\u200F\u202A-\u202E]/.test(data))) {
      paneState.guardPending = true;
      try {
        const res = await window.aegis.security.evaluate(data, true);
        if (!panesMap.has(paneId)) return;
        if (shouldGuard(res)) {
          showGuardModal(paneId, data, res, 'paste', broadcastMode);
          return;
        }
      } catch (error) {
        paneState.guardPending = false;
        showToast(`Paste check failed: ${error.message}`);
        return;
      }
      paneState.guardPending = false;
    }

    const inputEvent = InputTracker.consumeInput(paneState.input, data);

    // 2. Single-line Pre-Execution Command Guard
    if (inputEvent.kind === 'enter') {
      const cmd = inputEvent.command;
      const tabHasOtherPanes = (tabs.find(t => t.id === activeTabId)?.panes.length || 0) > 1;
      const alternateScreen = paneState.term.buffer.active.type === 'alternate';
      const needsUnknownWarning = InputTracker.needsUnverifiedWarning({
        reliable: inputEvent.reliable,
        alternateScreen,
        enabled: config.warnOnUnverifiedInput !== false
      });
      if (config.commandGuard && (needsUnknownWarning || (broadcastMode && tabHasOtherPanes))) {
        const finding = {
          id: 'UNVERIFIED_TERMINAL_LINE',
          severity: 'HIGH',
          title: 'The terminal line changed outside reliable text input',
          detail: 'History, completion, cursor editing, or broadcast input can produce a different shell command than the visible input buffer. Review before continuing.'
        };
        showGuardModal(
          paneId,
          cmd || '[Command from history, completion, cursor editing, or broadcast input]',
          { risk: 'HIGH', findings: [finding] },
          'enter',
          broadcastMode
        );
        return;
      }
      if (config.commandGuard && cmd) {
        paneState.guardPending = true;
        try {
          const res = await window.aegis.security.evaluate(cmd, false);
          if (!panesMap.has(paneId)) return;
          if (shouldGuard(res)) {
            showGuardModal(paneId, cmd, res, 'enter', broadcastMode);
            return;
          }
        } catch (error) {
          window.aegis.pty.write(paneId, '\x03');
          paneState.guardPending = false;
          showToast(`Command check failed: ${error.message}`);
          return;
        }
        paneState.guardPending = false;
      }
      sendToTargets(paneId, data);
      return;
    }

    sendToTargets(paneId, data);
  });

  term.onResize(({ cols, rows }) => window.aegis.pty.resize(paneId, cols, rows));

  focusPane(paneId);
  if (startupCmd) await runCommandInPane(paneId, startupCmd);
  return paneId;
}

async function createTab({ sandbox = false, title = '', startupCmd = '' } = {}) {
  const tab = {
    id: uid('tab'),
    title: title || (sandbox ? 'Sanitized zsh' : `zsh ${tabs.length + 1}`),
    sandbox,
    direction: 'row',
    attention: false,
    panes: []
  };
  tabs.push(tab);
  activeTabId = tab.id;
  zoomedPaneId = null;
  await createPane(tab, { sandbox, startupCmd });
  renderTabs();
}

function focusPane(paneId) {
  activePaneId = paneId;
  window.aegis.pty.focus(paneId);
  for (const [id, p] of panesMap.entries()) {
    p.el.classList.toggle('focused', id === paneId);
  }
  const target = panesMap.get(paneId);
  if (target) target.term.focus();
}

function closePane(paneId) {
  const p = panesMap.get(paneId);
  if (!p) return;
  if (pendingGuardedAction?.paneId === paneId) {
    pendingGuardedAction = null;
    document.getElementById('btn-guard-proceed').disabled = false;
    document.getElementById('btn-guard-cancel').disabled = false;
    document.getElementById('modal-guard').classList.add('hidden');
  }
  if (zoomedPaneId === paneId) zoomedPaneId = null;
  window.aegis.pty.kill(paneId);
  p.term.dispose();
  panesMap.delete(paneId);

  const tab = tabs.find(t => t.id === p.tabId);
  if (tab) {
    tab.panes = tab.panes.filter(id => id !== paneId);
    if (tab.panes.length === 0) {
      tabs = tabs.filter(t => t.id !== tab.id);
      if (activeTabId === tab.id) activeTabId = tabs[0]?.id || null;
    }
  }

  if (tabs.length === 0) createTab({ sandbox: false });
  else {
    renderTabs();
    renderActiveTab();
  }
}

function renderTabs() {
  const container = document.getElementById('tabs');
  container.innerHTML = '';
  for (const tab of tabs) {
    const el = document.createElement('div');
    el.className = `tab ${tab.id === activeTabId ? 'active' : ''} ${tab.sandbox ? 'sandbox' : ''} ${tab.attention ? 'attention' : ''}`;
    el.innerHTML = `<span>${escapeHtml(tab.title)}</span><span class="tab-close">✕</span>`;
    el.addEventListener('click', (e) => {
      if (e.target.classList.contains('tab-close')) {
        [...tab.panes].forEach(closePane);
      } else {
        activeTabId = tab.id;
        tab.attention = false;
        zoomedPaneId = null;
        renderTabs();
        renderActiveTab();
      }
    });
    container.appendChild(el);
  }
}

function renderActiveTab() {
  const container = document.getElementById('panes-container');
  container.innerHTML = '';
  const tab = tabs.find(t => t.id === activeTabId);
  if (!tab) return;

  container.className = `panes-container dir-${tab.direction || 'row'}`;

  for (const paneId of tab.panes) {
    const p = panesMap.get(paneId);
    if (p) {
      p.el.classList.toggle('hidden-by-zoom', Boolean(zoomedPaneId && zoomedPaneId !== paneId));
      container.appendChild(p.el);
      setTimeout(() => p.fit.fit(), 25);
    }
  }
  if (tab.panes.length > 0 && !tab.panes.includes(activePaneId)) {
    focusPane(tab.panes[0]);
  }
}

function showGuardModal(paneId, command, evalResult, kind = 'enter', broadcast = false) {
  pendingGuardedAction = {
    paneId,
    command,
    kind,
    broadcast,
    learnable: Boolean(evalResult.fingerprint && evalResult.risk !== 'CRITICAL')
  };
  const pane = panesMap.get(paneId);
  if (pane) pane.guardPending = true;
  document.getElementById('guard-command').textContent = command;
  document.getElementById('guard-findings').innerHTML = evalResult.findings.map(f => `
    <div class="finding-item">
      <strong>[${escapeHtml(f.severity)}] ${escapeHtml(f.title)}</strong>
      <div>${escapeHtml(f.detail)}</div>
    </div>
  `).join('');
  const learningNote = document.getElementById('guard-learning-note');
  const threshold = Number(config.learnWarningThreshold || 3);
  learningNote.textContent = config.learnWarningApprovals && pendingGuardedAction.learnable
    ? `Learning is on. Explicit approvals are hashed and this exact non-critical command can become trusted after ${threshold} approvals.`
    : 'This approval is not remembered. You can enable exact-command learning in Security settings.';
  document.getElementById('modal-guard').classList.remove('hidden');
}

function openDrawer(title, html) {
  const drawer = document.getElementById('side-drawer');
  const section = title.includes('SSH') ? 'ssh'
    : title.includes('Snippet') || title.includes('Profile') ? 'snippets'
    : title.includes('SecOps') ? 'security'
    : title.includes('Audit') ? 'audit'
    : 'workspace';
  const labels = {
    ssh: 'Secure connections',
    snippets: 'Launch & reuse',
    security: 'Security toolkit',
    audit: 'Integrity ledger',
    workspace: 'Workspace utility'
  };
  drawer.dataset.section = section;
  document.getElementById('drawer-kicker').textContent = labels[section];
  document.getElementById('drawer-title').textContent = title;
  document.getElementById('drawer-body').innerHTML = html;
  drawer.classList.remove('hidden');
  fitAll();
}

function fitAll() {
  setTimeout(() => {
    for (const p of panesMap.values()) {
      try { p.fit.fit(); } catch {}
    }
  }, 40);
}

function toggleBroadcast() {
  broadcastMode = !broadcastMode;
  document.getElementById('btn-broadcast').classList.toggle('active-toggle', broadcastMode);
  document.getElementById('broadcast-banner').classList.toggle('hidden', !broadcastMode);
  fitAll();
}

function toggleZoom() {
  const tab = tabs.find(t => t.id === activeTabId);
  if (!tab || tab.panes.length <= 1) return;
  zoomedPaneId = zoomedPaneId ? null : activePaneId;
  renderActiveTab();
}

function wireUI() {
  window.addEventListener('resize', fitAll);

  document.getElementById('btn-new-tab').onclick = () => createTab({ sandbox: false });
  document.getElementById('btn-new-sandbox').onclick = () => createTab({ sandbox: true });

  document.getElementById('btn-split-h').onclick = async () => {
    const tab = tabs.find(t => t.id === activeTabId);
    if (tab) { tab.direction = 'row'; zoomedPaneId = null; await createPane(tab, { sandbox: tab.sandbox }); }
  };

  document.getElementById('btn-split-v').onclick = async () => {
    const tab = tabs.find(t => t.id === activeTabId);
    if (tab) { tab.direction = 'col'; zoomedPaneId = null; await createPane(tab, { sandbox: tab.sandbox }); }
  };

  document.getElementById('btn-zoom').onclick = toggleZoom;
  document.getElementById('btn-broadcast').onclick = toggleBroadcast;

  // Scrollback Search (⌘F)
  const openSearch = () => {
    document.getElementById('search-bar').classList.remove('hidden');
    document.getElementById('search-input').focus();
    document.getElementById('search-input').select();
  };
  const runSearch = (prev = false) => {
    const p = panesMap.get(activePaneId);
    const q = document.getElementById('search-input').value;
    if (!p?.search || !q) return;
    const opts = {
      regex: document.getElementById('search-regex').checked,
      caseSensitive: document.getElementById('search-case').checked
    };
    prev ? p.search.findPrevious(q, opts) : p.search.findNext(q, opts);
  };
  document.getElementById('btn-search').onclick = openSearch;
  document.getElementById('btn-search-next').onclick = () => runSearch(false);
  document.getElementById('btn-search-prev').onclick = () => runSearch(true);
  document.getElementById('btn-search-close').onclick = () => {
    document.getElementById('search-bar').classList.add('hidden');
    panesMap.get(activePaneId)?.term.focus();
  };
  document.getElementById('search-input').addEventListener('keydown', (e) => {
    if (e.key === 'Enter') runSearch(e.shiftKey);
    if (e.key === 'Escape') document.getElementById('btn-search-close').click();
  });

  // Snippets & Profiles Drawer
  const openSnippets = () => {
    const profilesHtml = (config.profiles || []).map((pr, i) => `
      <button class="utility-card profile-btn" data-idx="${i}">
        <span class="utility-card-icon">${UTILITY_ICONS.profile}</span>
        <span class="utility-card-copy">
          <strong>${escapeHtml(pr.name)}</strong>
          <code>${escapeHtml(pr.command || 'Default login shell')}</code>
          <span class="utility-card-meta">${pr.sandbox ? 'Sanitized environment' : 'Local session'}</span>
        </span>
        <span class="utility-card-arrow" aria-hidden="true">↗</span>
      </button>
    `).join('');
    const snippetsHtml = (config.snippets || []).map((sn, i) => `
      <button class="utility-card snippet-btn" data-idx="${i}">
        <span class="utility-card-icon">${UTILITY_ICONS.snippet}</span>
        <span class="utility-card-copy">
          <span class="utility-card-category">${escapeHtml(sn.category)}</span>
          <strong>${escapeHtml(sn.name)}</strong>
          <code>${escapeHtml(sn.cmd)}</code>
        </span>
        <span class="utility-card-arrow" aria-hidden="true">→</span>
      </button>
    `).join('');
    openDrawer('Profiles & Command Snippets', `
      <div class="drawer-intro">Start a shaped session or inject a trusted command into the active pane.</div>
      <section class="drawer-section">
        <div class="drawer-section-heading"><span>Session profiles</span><span>${(config.profiles || []).length}</span></div>
        <div class="utility-list">${profilesHtml || '<div class="drawer-empty">No session profiles configured.</div>'}</div>
      </section>
      <section class="drawer-section">
        <div class="drawer-section-heading"><span>Saved snippets</span><span>${(config.snippets || []).length}</span></div>
        <div class="utility-list">${snippetsHtml || '<div class="drawer-empty">No command snippets saved.</div>'}</div>
      </section>
    `);

    document.querySelectorAll('.profile-btn').forEach(btn => {
      btn.onclick = () => {
        const pr = config.profiles[Number(btn.dataset.idx)];
        createTab({ sandbox: pr.sandbox, title: pr.name, startupCmd: pr.command });
      };
    });
    document.querySelectorAll('.snippet-btn').forEach(btn => {
      btn.onclick = () => {
        const sn = config.snippets[Number(btn.dataset.idx)];
        if (activePaneId) injectCommand(activePaneId, sn.cmd);
      };
    });
  };
  document.getElementById('btn-snippets').onclick = openSnippets;

  document.getElementById('btn-close-drawer').onclick = () => {
    document.getElementById('side-drawer').classList.add('hidden');
    fitAll();
  };

  // Guard Modal
  document.getElementById('btn-guard-cancel').onclick = () => {
    if (pendingGuardedAction?.kind === 'enter') {
      if (pendingGuardedAction.broadcast) sendToTargets(pendingGuardedAction.paneId, '\x03');
      else window.aegis.pty.write(pendingGuardedAction.paneId, '\x03');
      panesMap.get(pendingGuardedAction.paneId)?.input &&
        InputTracker.consumeInput(panesMap.get(pendingGuardedAction.paneId).input, '\x03');
    }
    const pane = panesMap.get(pendingGuardedAction?.paneId);
    if (pane) pane.guardPending = false;
    pendingGuardedAction = null;
    document.getElementById('modal-guard').classList.add('hidden');
  };
  document.getElementById('btn-guard-proceed').onclick = async () => {
    if (pendingGuardedAction) {
      const pending = pendingGuardedAction;
      if (pending.confirming) return;
      pending.confirming = true;
      document.getElementById('btn-guard-proceed').disabled = true;
      document.getElementById('btn-guard-cancel').disabled = true;
      if (config.learnWarningApprovals && pending.learnable) {
        try {
          const approval = await window.aegis.security.recordApproval(pending.command);
          if (approval.count) {
            showToast(approval.learned
              ? 'Command learned and trusted for future runs'
              : `Approval recorded (${approval.count})`);
          }
          if (approval.config) config = approval.config;
        } catch (error) {
          showToast(`Approval was not remembered: ${error.message}`);
        }
      }
      if (pendingGuardedAction !== pending) {
        document.getElementById('btn-guard-proceed').disabled = false;
        document.getElementById('btn-guard-cancel').disabled = false;
        return;
      }
      const payload = pending.kind === 'paste'
        ? pending.command
        : pending.kind === 'execute'
          ? `${pending.command}\r`
          : '\r';
      if (pending.broadcast) {
        sendToTargets(pending.paneId, payload);
      } else {
        window.aegis.pty.write(pending.paneId, payload);
      }
      const pane = panesMap.get(pending.paneId);
      if (pane) {
        if (pending.kind === 'paste' || pending.kind === 'execute') {
          InputTracker.resetInputTracker(pane.input);
        }
        else InputTracker.consumeInput(pane.input, '\r');
        pane.guardPending = false;
      }
      pendingGuardedAction = null;
      document.getElementById('btn-guard-proceed').disabled = false;
      document.getElementById('btn-guard-cancel').disabled = false;
    }
    document.getElementById('modal-guard').classList.add('hidden');
  };

  // ⌘K AI Command Palette
  const openPalette = () => {
    document.getElementById('modal-palette').classList.remove('hidden');
    const inp = document.getElementById('palette-input');
    inp.value = '';
    document.getElementById('palette-result').classList.add('hidden');
    inp.focus();
  };
  document.getElementById('btn-ai-palette').onclick = openPalette;

  document.getElementById('btn-palette-run').onclick = async () => {
    const prompt = document.getElementById('palette-input').value.trim();
    if (!prompt) return;
    const resEl = document.getElementById('palette-result');
    resEl.classList.remove('hidden');
    resEl.innerHTML = 'Thinking (sanitizing context)...';
    try {
      const r = await window.aegis.ai.query({ mode: 'command', prompt, paneId: activePaneId });
      resEl.innerHTML = `
        <span class="risk-pill risk-${r.security.risk}">Risk: ${r.security.risk}</span>
        ${r.redactedCount ? `<span class="status-badge ok">${r.redactedCount} secret(s) redacted</span>` : ''}
        <pre class="code-block" id="ai-gen-cmd"></pre>
        <p>${escapeHtml(r.explanation || '')}</p>
        ${r.precautions ? `<p><small>${escapeHtml(r.precautions)}</small></p>` : ''}
        <div class="modal-actions">
          <button id="btn-insert-cmd" class="btn-secondary">Insert</button>
          <button id="btn-exec-cmd" class="btn-primary">Run Command</button>
        </div>
      `;
      document.getElementById('ai-gen-cmd').textContent = r.command || '';
      document.getElementById('btn-insert-cmd').onclick = () => {
        if (activePaneId && r.command) injectCommand(activePaneId, r.command);
        document.getElementById('modal-palette').classList.add('hidden');
      };
      document.getElementById('btn-exec-cmd').onclick = async () => {
        if (activePaneId && r.command) {
          document.getElementById('modal-palette').classList.add('hidden');
          await runCommandInPane(activePaneId, r.command);
        }
      };
    } catch (err) {
      resEl.innerHTML = `<div class="finding-item">${escapeHtml(err.message)}</div>`;
    }
  };

  // Diagnose Output
  document.getElementById('btn-diagnose').onclick = async () => {
    openDrawer('AI Diagnostics (Sanitized)', '<p>Analyzing recent terminal output...</p>');
    try {
      const r = await window.aegis.ai.query({
        mode: 'chat',
        prompt: 'Analyze the recent terminal output. Explain any errors, security warnings, or misconfigurations and provide the exact fix.',
        paneId: activePaneId
      });
      openDrawer(
        'AI Diagnostics (Sanitized)',
        `<p class="status-badge ok">Redacted ${r.redactedCount} secret(s) before query</p><pre class="code-block">${escapeHtml(r.text)}</pre>`
      );
    } catch (err) {
      openDrawer('AI Diagnostics', `<div class="finding-item">${escapeHtml(err.message)}</div>`);
    }
  };

  // SecOps Drawer
  document.getElementById('btn-sec-tools').onclick = () => {
    const html = SEC_QUICK_TOOLS.map((t, idx) => `
      <button class="utility-card sec-op-btn" data-idx="${idx}">
        <span class="utility-card-icon">${UTILITY_ICONS.security}</span>
        <span class="utility-card-copy">
          <strong>${escapeHtml(t.name)}</strong>
          <span>${escapeHtml(t.desc)}</span>
          <span class="utility-card-meta">Runs in active pane</span>
        </span>
        <span class="utility-card-arrow" aria-hidden="true">→</span>
      </button>
    `).join('');
    openDrawer('SecOps Quick-Audit', `
      <div class="drawer-intro">Fast, auditable security checks without leaving your terminal context.</div>
      <div class="drawer-section-heading"><span>Ready to run</span><span>${SEC_QUICK_TOOLS.length}</span></div>
      <div class="utility-list">${html}</div>
    `);
    document.querySelectorAll('.sec-op-btn').forEach(btn => {
      btn.onclick = async () => {
        const tool = SEC_QUICK_TOOLS[Number(btn.dataset.idx)];
        if (activePaneId) await runCommandInPane(activePaneId, tool.cmd);
      };
    });
  };

  // Audit Drawer
  document.getElementById('btn-audit').onclick = async () => {
    const { chain, recent } = await window.aegis.audit.status();
    const badge = chain.valid
      ? `<div class="integrity-banner valid"><span class="integrity-mark">✓</span><span><strong>Chain verified</strong><small>SHA-256 integrity · ${chain.count} records</small></span></div>`
      : `<div class="integrity-banner invalid"><span class="integrity-mark">!</span><span><strong>Tampering detected</strong><small>First break at record #${chain.brokenAt}</small></span></div>`;
    const list = recent.map(r => `
      <div class="audit-event">
        <span class="audit-timeline-dot" aria-hidden="true"></span>
        <div class="audit-event-head">
          <strong>${escapeHtml(r.type)}</strong>
          <time>${escapeHtml(r.ts)}</time>
        </div>
        <pre>${escapeHtml(JSON.stringify(r.payload, null, 2))}</pre>
      </div>
    `).join('');
    openDrawer('Tamper-Evident Audit Log', `
      ${badge}
      <div class="drawer-section">
        <div class="drawer-section-heading"><span>Recent events</span><span>${recent.length}</span></div>
        <div class="audit-timeline">${list || '<div class="drawer-empty">No audit events recorded yet.</div>'}</div>
      </div>
    `);
  };

  // Wipe Clipboard
  document.getElementById('btn-wipe-clip').onclick = async () => {
    await window.aegis.security.wipeClipboard();
    const btn = document.getElementById('btn-wipe-clip');
    btn.textContent = 'Clipboard Wiped ✓';
    setTimeout(() => (btn.textContent = 'Wipe Clipboard'), 1500);
  };

  // Settings Tabs
  document.querySelectorAll('.stab').forEach(btn => {
    btn.onclick = () => {
      document.querySelectorAll('.stab').forEach(b => b.classList.remove('active'));
      document.querySelectorAll('.stab-panel').forEach(p => p.classList.add('hidden'));
      btn.classList.add('active');
      document.getElementById(`panel-${btn.dataset.stab}`).classList.remove('hidden');
    };
  });

  // Live Theme Grid Builder
  let draftTheme = 'obsidian-glass';
  const renderThemeGrid = (selectedId) => {
    draftTheme = selectedId;
    const grid = document.getElementById('theme-grid');
    grid.innerHTML = Object.entries(THEMES).map(([id, t]) => `
      <div class="theme-card ${id === selectedId ? 'selected' : ''}" data-theme="${id}" style="background:${t.term.background}; color:${t.term.foreground};">
        <strong>${t.name}</strong>
        <div class="theme-swatches">
          <span class="swatch" style="background:${t.ui.accent}"></span>
          <span class="swatch" style="background:${t.term.green}"></span>
          <span class="swatch" style="background:${t.term.yellow}"></span>
          <span class="swatch" style="background:${t.term.red}"></span>
          <span class="swatch" style="background:${t.term.magenta}"></span>
        </div>
      </div>
    `).join('');
    grid.querySelectorAll('.theme-card').forEach(card => {
      card.onclick = () => {
        renderThemeGrid(card.dataset.theme);
        applyAesthetics({
          ...config,
          theme: card.dataset.theme,
          rgbPulseEnabled: document.getElementById('cfg-rgb-pulse').checked,
          rgbPulseSpeed: Number(document.getElementById('cfg-rgb-speed').value),
          rgbPulseIntensity: Number(document.getElementById('cfg-rgb-intensity').value)
        });
      };
    });
  };

  // Live range slider previews
  ['cfg-font-size', 'cfg-opacity', 'cfg-line-height'].forEach(id => {
    document.getElementById(id).addEventListener('input', () => {
      document.getElementById('lbl-font-size').textContent = document.getElementById('cfg-font-size').value;
      document.getElementById('lbl-opacity').textContent = document.getElementById('cfg-opacity').value;
      document.getElementById('lbl-line-height').textContent = document.getElementById('cfg-line-height').value;
      applyAesthetics({
        ...config,
        theme: draftTheme,
        fontSize: Number(document.getElementById('cfg-font-size').value),
        opacity: Number(document.getElementById('cfg-opacity').value) / 100,
        lineHeight: Number(document.getElementById('cfg-line-height').value),
        rgbPulseEnabled: document.getElementById('cfg-rgb-pulse').checked,
        rgbPulseSpeed: Number(document.getElementById('cfg-rgb-speed').value),
        rgbPulseIntensity: Number(document.getElementById('cfg-rgb-intensity').value)
      });
    });
  });
  const previewRgbAesthetics = () => {
    const speed = Number(document.getElementById('cfg-rgb-speed').value);
    const intensity = Number(document.getElementById('cfg-rgb-intensity').value);
    document.getElementById('lbl-rgb-speed').textContent = speed;
    document.getElementById('lbl-rgb-intensity').textContent = intensity;
    applyRgbAesthetics({
      rgbPulseEnabled: document.getElementById('cfg-rgb-pulse').checked,
      rgbPulseSpeed: speed,
      rgbPulseIntensity: intensity
    });
  };
  ['cfg-rgb-pulse', 'cfg-rgb-speed', 'cfg-rgb-intensity'].forEach(id => {
    document.getElementById(id).addEventListener(id === 'cfg-rgb-pulse' ? 'change' : 'input', previewRgbAesthetics);
  });
  document.getElementById('cfg-warning-threshold').addEventListener('input', (event) => {
    document.getElementById('lbl-warning-threshold').textContent = event.target.value;
  });

  const openSettings = async () => {
    config = await window.aegis.config.get();
    const mcp = await window.aegis.mcp.status();
    const models = await window.aegis.ai.models();

    renderThemeGrid(config.theme || 'obsidian-glass');
    document.getElementById('cfg-font-family').value = config.fontFamily;
    document.getElementById('cfg-font-size').value = config.fontSize || 13;
    document.getElementById('lbl-font-size').textContent = config.fontSize || 13;
    document.getElementById('cfg-opacity').value = Math.round((config.opacity ?? 0.92) * 100);
    document.getElementById('lbl-opacity').textContent = Math.round((config.opacity ?? 0.92) * 100);
    document.getElementById('cfg-line-height').value = config.lineHeight || 1.25;
    document.getElementById('lbl-line-height').textContent = config.lineHeight || 1.25;
    document.getElementById('cfg-cursor-style').value = config.cursorStyle || 'bar';
    document.getElementById('cfg-custom-accent').value = config.customAccent || '';
    document.getElementById('cfg-cursor-blink').checked = Boolean(config.cursorBlink);
    document.getElementById('cfg-copy-select').checked = Boolean(config.copyOnSelect);
    document.getElementById('cfg-rgb-pulse').checked = Boolean(config.rgbPulseEnabled);
    document.getElementById('cfg-rgb-speed').value = config.rgbPulseSpeed ?? 6;
    document.getElementById('lbl-rgb-speed').textContent = config.rgbPulseSpeed ?? 6;
    document.getElementById('cfg-rgb-intensity').value = config.rgbPulseIntensity ?? 60;
    document.getElementById('lbl-rgb-intensity').textContent = config.rgbPulseIntensity ?? 60;

    document.getElementById('cfg-provider').value = config.aiProvider;
    document.getElementById('cfg-ollama-url').value = config.ollamaUrl;
    document.getElementById('cfg-ollama-model').value = config.ollamaModel;
    document.getElementById('cfg-openai-url').value = config.openaiBaseUrl;
    document.getElementById('cfg-cloud-model').value = config.aiProvider === 'anthropic' ? config.anthropicModel : config.openaiModel;
    document.getElementById('cfg-api-key').value = config.apiKey || '';
    document.getElementById('cfg-mcp').checked = Boolean(mcp.enabled);

    document.getElementById('cfg-airgap').checked = Boolean(config.airGapMode);
    document.getElementById('cfg-guard').checked = Boolean(config.commandGuard);
    document.getElementById('cfg-scanner').checked = Boolean(config.secretScanner);
    document.getElementById('cfg-learn-warnings').checked = Boolean(config.learnWarningApprovals);
    document.getElementById('cfg-warn-unverified').checked = config.warnOnUnverifiedInput !== false;
    document.getElementById('cfg-warning-threshold').value = config.learnWarningThreshold ?? 3;
    document.getElementById('lbl-warning-threshold').textContent = config.learnWarningThreshold ?? 3;
    document.getElementById('lbl-learned-count').textContent = (config.trustedWarningHashes || []).length;
    document.getElementById('cfg-hotkey').value = config.quickDropHotkey || 'Option+Space';
    document.getElementById('cfg-custom-guard').value = (config.customGuardRules || []).join('\n');
    document.getElementById('cfg-mcp-allowlist').value = (config.mcpAllowlist || []).join('\n');

    const modelList = document.getElementById('ollama-models-list');
    modelList.replaceChildren(...models.map(model => {
      const option = document.createElement('option');
      option.value = model;
      return option;
    }));

    const tokenBox = document.getElementById('mcp-token-box');
    if (mcp.enabled) {
      tokenBox.classList.remove('hidden');
      tokenBox.textContent = `Endpoint: ${mcp.url}\nBearer Token: ${mcp.token}`;
    } else {
      tokenBox.classList.add('hidden');
    }

    document.getElementById('modal-settings').classList.remove('hidden');
  };
  document.getElementById('btn-settings').onclick = openSettings;

  document.getElementById('btn-save-settings').onclick = async () => {
    const provider = document.getElementById('cfg-provider').value;
    const cloudModel = document.getElementById('cfg-cloud-model').value.trim();
    const next = {
      theme: draftTheme,
      fontFamily: document.getElementById('cfg-font-family').value,
      fontSize: Number(document.getElementById('cfg-font-size').value),
      opacity: Number(document.getElementById('cfg-opacity').value) / 100,
      lineHeight: Number(document.getElementById('cfg-line-height').value),
      cursorStyle: document.getElementById('cfg-cursor-style').value,
      customAccent: document.getElementById('cfg-custom-accent').value.trim(),
      cursorBlink: document.getElementById('cfg-cursor-blink').checked,
      copyOnSelect: document.getElementById('cfg-copy-select').checked,
      rgbPulseEnabled: document.getElementById('cfg-rgb-pulse').checked,
      rgbPulseSpeed: Number(document.getElementById('cfg-rgb-speed').value),
      rgbPulseIntensity: Number(document.getElementById('cfg-rgb-intensity').value),
      aiProvider: provider,
      ollamaUrl: document.getElementById('cfg-ollama-url').value.trim(),
      ollamaModel: document.getElementById('cfg-ollama-model').value.trim(),
      openaiBaseUrl: document.getElementById('cfg-openai-url').value.trim(),
      openaiModel: provider === 'openai' ? cloudModel : config.openaiModel,
      anthropicModel: provider === 'anthropic' ? cloudModel : config.anthropicModel,
      apiKey: document.getElementById('cfg-api-key').value.trim(),
      airGapMode: document.getElementById('cfg-airgap').checked,
      commandGuard: document.getElementById('cfg-guard').checked,
      secretScanner: document.getElementById('cfg-scanner').checked,
      learnWarningApprovals: document.getElementById('cfg-learn-warnings').checked,
      learnWarningThreshold: Number(document.getElementById('cfg-warning-threshold').value),
      warnOnUnverifiedInput: document.getElementById('cfg-warn-unverified').checked,
      quickDropHotkey: document.getElementById('cfg-hotkey').value.trim(),
      customGuardRules: document.getElementById('cfg-custom-guard').value.split('\n').map(s => s.trim()).filter(Boolean),
      mcpAllowlist: document.getElementById('cfg-mcp-allowlist').value.split('\n').map(s => s.trim()).filter(Boolean)
    };
    try {
      config = await window.aegis.config.set(next);
    } catch (error) {
      showToast(`Settings not saved: ${error.message}`);
      return;
    }
    applyAesthetics(config);
    const mcpResult = await window.aegis.mcp.toggle(document.getElementById('cfg-mcp').checked);
    if (!mcpResult.ok) {
      showToast(`MCP could not start: ${mcpResult.error}`);
      return;
    }
    updateStatusBar();
    document.getElementById('modal-settings').classList.add('hidden');
  };

  document.getElementById('btn-export-cfg').onclick = async () => { const r = await window.aegis.config.exportFile(); if (r.ok) showToast('Dotfiles config exported (API key stripped)'); };
  document.getElementById('btn-clear-learned').onclick = async () => {
    const result = await window.aegis.security.clearLearned();
    if (result.ok) {
      config = result.config;
      document.getElementById('lbl-learned-count').textContent = '0';
      showToast('Learned command permissions cleared');
    }
  };
  document.getElementById('btn-import-cfg').onclick = async () => {
    const res = await window.aegis.config.importFile();
    if (res.ok && res.config) {
      config = res.config;
      applyAesthetics(config);
      updateStatusBar();
      document.getElementById('modal-settings').classList.add('hidden');
    } else if (res.error) {
      showToast(`Import failed: ${res.error}`);
    }
  };

  document.querySelectorAll('.close-modal').forEach(btn => {
    btn.onclick = () => btn.closest('.modal').classList.add('hidden');
  });


  // SSH Bookmarks Drawer (~/.ssh/config)
  const openSSH = async () => {
    const hosts = await window.aegis.ssh.hosts();
    if (!hosts.length) {
      openDrawer('SSH Bookmarks', `
        <div class="drawer-empty drawer-empty-large">
          ${UTILITY_ICONS.ssh}
          <strong>No SSH hosts found</strong>
          <span>Add named Host entries to <code>~/.ssh/config</code> to see them here.</span>
        </div>
      `);
      return;
    }
    const html = hosts.map((h, i) => `
      <button class="utility-card ssh-btn" data-idx="${i}">
        <span class="utility-card-icon">${UTILITY_ICONS.ssh}</span>
        <span class="utility-card-copy">
          <strong>${escapeHtml(h.alias)}</strong>
          <code>${escapeHtml(h.user ? `${h.user}@` : '')}${escapeHtml(h.hostName || h.alias)}</code>
          <span class="utility-card-meta">Port ${escapeHtml(h.port)}</span>
        </span>
        <span class="utility-card-arrow" aria-hidden="true">↗</span>
      </button>
    `).join('');
    openDrawer('SSH Bookmarks', `
      <div class="drawer-intro">Bookmarks are read directly from <code>~/.ssh/config</code>. Each connection opens in a fresh tab.</div>
      <div class="drawer-section-heading"><span>Saved hosts</span><span>${hosts.length}</span></div>
      <div class="utility-list">${html}</div>
    `);
    document.querySelectorAll('.ssh-btn').forEach(btn => {
      btn.onclick = () => {
        const h = hosts[Number(btn.dataset.idx)];
        createTab({ sandbox: false, title: `ssh ${h.alias}`, startupCmd: `ssh ${h.alias}` });
        showToast(`Connecting to ${h.alias}...`);
      };
    });
  };
  document.getElementById('btn-ssh').onclick = openSSH;

  // Enter submits ⌘K palette
  document.getElementById('palette-input').addEventListener('keydown', (e) => {
    if (e.key === 'Enter') document.getElementById('btn-palette-run').click();
  });

  // Native macOS Menu Bar actions
  window.aegis.sys.onMenuAction((action) => {
    if (action === 'settings') openSettings();
    else if (action === 'new-tab') createTab({ sandbox: false });
    else if (action === 'new-sandbox') createTab({ sandbox: true });
    else if (action === 'split-h') document.getElementById('btn-split-h').click();
    else if (action === 'split-v') document.getElementById('btn-split-v').click();
    else if (action === 'zoom') toggleZoom();
    else if (action === 'broadcast') toggleBroadcast();
    else if (action === 'close-pane' && activePaneId) closePane(activePaneId);
    else if (action === 'search') openSearch();
    else if (action === 'clear') panesMap.get(activePaneId)?.term.clear();
    else if (action === 'ai-palette') openPalette();
    else if (action === 'ssh') openSSH();
    else if (action === 'snippets') openSnippets();
    else if (action === 'secops') document.getElementById('btn-sec-tools').click();
    else if (action === 'audit') document.getElementById('btn-audit').click();
    else if (action === 'wipe-clipboard') document.getElementById('btn-wipe-clip').click();
    else if (action === 'font-inc') { config.fontSize = Math.min(22, Number(config.fontSize || 13) + 1); applyAesthetics(config); }
    else if (action === 'font-dec') { config.fontSize = Math.max(10, Number(config.fontSize || 13) - 1); applyAesthetics(config); }
    else if (action === 'font-reset') { config.fontSize = 13; applyAesthetics(config); }
  });

  window.addEventListener('keydown', (event) => {
    const guardVisible = !document.getElementById('modal-guard').classList.contains('hidden');
    if (!pendingGuardedAction || !guardVisible) return;
    if (event.key === 'Enter') {
      event.preventDefault();
      event.stopImmediatePropagation();
      document.getElementById('btn-guard-proceed').click();
    } else if (event.key === 'Escape') {
      event.preventDefault();
      event.stopImmediatePropagation();
      document.getElementById('btn-guard-cancel').click();
    }
  }, true);

  // Global macOS Keyboard Shortcuts
  window.addEventListener('keydown', (e) => {
    const key = e.key.toLowerCase();
    if (e.metaKey && !e.shiftKey && key === 'k') { e.preventDefault(); openPalette(); }
    else if (e.metaKey && e.shiftKey && key === 'k') { e.preventDefault(); panesMap.get(activePaneId)?.term.clear(); }
    else if (e.metaKey && !e.shiftKey && key === 't') { e.preventDefault(); createTab({ sandbox: false }); }
    else if (e.metaKey && !e.shiftKey && key === 'w') { e.preventDefault(); if (activePaneId) closePane(activePaneId); }
    else if (e.metaKey && !e.shiftKey && key === 'd') { e.preventDefault(); document.getElementById('btn-split-h').click(); }
    else if (e.metaKey && e.shiftKey && key === 'd') { e.preventDefault(); document.getElementById('btn-split-v').click(); }
    else if (e.metaKey && e.shiftKey && key === 'enter') { e.preventDefault(); toggleZoom(); }
    else if (e.metaKey && e.shiftKey && key === 'i') { e.preventDefault(); toggleBroadcast(); }
    else if (e.metaKey && !e.shiftKey && key === 'f') { e.preventDefault(); openSearch(); }
    else if (e.metaKey && e.shiftKey && key === 'p') { e.preventDefault(); openSnippets(); }
    else if (e.metaKey && e.shiftKey && key === 's') { e.preventDefault(); openSSH(); }
    else if (e.metaKey && key === ',') { e.preventDefault(); openSettings(); }
    else if (e.metaKey && (e.key === '=' || e.key === '+')) {
      e.preventDefault();
      config.fontSize = Math.min(22, Number(config.fontSize || 13) + 1);
      applyAesthetics(config);
    } else if (e.metaKey && e.key === '-') {
      e.preventDefault();
      config.fontSize = Math.max(10, Number(config.fontSize || 13) - 1);
      applyAesthetics(config);
    } else if (e.metaKey && e.key === '0') {
      e.preventDefault();
      config.fontSize = 13;
      applyAesthetics(config);
    } else if (e.key === 'Escape') {
      if (pendingGuardedAction && !document.getElementById('modal-guard').classList.contains('hidden')) {
        document.getElementById('btn-guard-cancel').click();
      } else {
        document.querySelectorAll('.modal').forEach(m => m.classList.add('hidden'));
      }
    }
  });
}

init();
