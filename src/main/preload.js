'use strict';

const { contextBridge, ipcRenderer } = require('electron');

contextBridge.exposeInMainWorld('aegis', {
  pty: {
    create: (opts) => ipcRenderer.invoke('pty:create', opts),
    write: (id, data) => ipcRenderer.send('pty:write', { id, data }),
    resize: (id, cols, rows) => ipcRenderer.send('pty:resize', { id, cols, rows }),
    focus: (id) => ipcRenderer.send('pty:focus', { id }),
    kill: (id) => ipcRenderer.send('pty:kill', { id }),
    onData: (cb) => ipcRenderer.on('pty:data', (_e, payload) => cb(payload)),
    onExit: (cb) => ipcRenderer.on('pty:exit', (_e, payload) => cb(payload)),
    onExternalInput: (cb) => ipcRenderer.on('pty:external-input', (_e, payload) => cb(payload))
  },
  security: {
    evaluate: (command, isPaste = false) => ipcRenderer.invoke('sec:evaluate', { command, isPaste }),
    recordApproval: (command) => ipcRenderer.invoke('sec:recordApproval', { command }),
    clearLearned: () => ipcRenderer.invoke('sec:clearLearned'),
    redact: (text) => ipcRenderer.invoke('sec:redact', { text }),
    wipeClipboard: () => ipcRenderer.invoke('sec:wipeClipboard')
  },
  ssh: {
    hosts: () => ipcRenderer.invoke('ssh:hosts')
  },
  sys: {
    notify: (title, body) => ipcRenderer.invoke('sys:notify', { title, body }),
    copy: (text) => ipcRenderer.invoke('sys:copy', { text }),
    onMenuAction: (cb) => ipcRenderer.on('menu:action', (_e, action) => cb(action))
  },
  audit: {
    status: () => ipcRenderer.invoke('audit:status')
  },
  ai: {
    models: () => ipcRenderer.invoke('ai:models'),
    query: (payload) => ipcRenderer.invoke('ai:query', payload)
  },
  config: {
    get: () => ipcRenderer.invoke('config:get'),
    set: (next) => ipcRenderer.invoke('config:set', next),
    exportFile: () => ipcRenderer.invoke('config:export'),
    importFile: () => ipcRenderer.invoke('config:import')
  },
  mcp: {
    toggle: (enable) => ipcRenderer.invoke('mcp:toggle', { enable }),
    status: () => ipcRenderer.invoke('mcp:status')
  }
});
