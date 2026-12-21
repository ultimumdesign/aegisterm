'use strict';

const { app, Menu } = require('electron');

function buildAppMenu(sendToRenderer) {
  const isMac = process.platform === 'darwin';

  const template = [
    ...(isMac ? [{
      label: app.name,
      submenu: [
        { role: 'about' },
        { type: 'separator' },
        { label: 'Preferences...', accelerator: 'CmdOrCtrl+,', click: () => sendToRenderer('menu:action', 'settings') },
        { type: 'separator' },
        { role: 'services' },
        { type: 'separator' },
        { role: 'hide' },
        { role: 'hideOthers' },
        { role: 'unhide' },
        { type: 'separator' },
        { role: 'quit' }
      ]
    }] : []),
    {
      label: 'Shell',
      submenu: [
        { label: 'New Tab', accelerator: 'CmdOrCtrl+T', click: () => sendToRenderer('menu:action', 'new-tab') },
        { label: 'New Sanitized Environment Tab', accelerator: 'CmdOrCtrl+Shift+N', click: () => sendToRenderer('menu:action', 'new-sandbox') },
        { type: 'separator' },
        { label: 'Split Horizontally', accelerator: 'CmdOrCtrl+D', click: () => sendToRenderer('menu:action', 'split-h') },
        { label: 'Split Vertically', accelerator: 'CmdOrCtrl+Shift+D', click: () => sendToRenderer('menu:action', 'split-v') },
        { label: 'Zoom Active Pane', accelerator: 'CmdOrCtrl+Shift+Enter', click: () => sendToRenderer('menu:action', 'zoom') },
        { label: 'Toggle Broadcast Input', accelerator: 'CmdOrCtrl+Shift+I', click: () => sendToRenderer('menu:action', 'broadcast') },
        { type: 'separator' },
        { label: 'Close Pane', accelerator: 'CmdOrCtrl+W', click: () => sendToRenderer('menu:action', 'close-pane') }
      ]
    },
    {
      label: 'Edit',
      submenu: [
        { role: 'copy' },
        { role: 'paste' },
        { role: 'selectAll' },
        { type: 'separator' },
        { label: 'Find in Scrollback...', accelerator: 'CmdOrCtrl+F', click: () => sendToRenderer('menu:action', 'search') },
        { label: 'Clear Scrollback', accelerator: 'CmdOrCtrl+Shift+K', click: () => sendToRenderer('menu:action', 'clear') }
      ]
    },
    {
      label: 'Security & AI',
      submenu: [
        { label: 'AI Command Palette', accelerator: 'CmdOrCtrl+K', click: () => sendToRenderer('menu:action', 'ai-palette') },
        { label: 'SSH Bookmarks', accelerator: 'CmdOrCtrl+Shift+S', click: () => sendToRenderer('menu:action', 'ssh') },
        { label: 'Profiles & Snippets', accelerator: 'CmdOrCtrl+Shift+P', click: () => sendToRenderer('menu:action', 'snippets') },
        { label: 'SecOps Quick-Audit', click: () => sendToRenderer('menu:action', 'secops') },
        { label: 'Tamper-Evident Audit Log', click: () => sendToRenderer('menu:action', 'audit') },
        { type: 'separator' },
        { label: 'Wipe Clipboard Now', click: () => sendToRenderer('menu:action', 'wipe-clipboard') }
      ]
    },
    {
      label: 'View',
      submenu: [
        { label: 'Increase Font Size', accelerator: 'CmdOrCtrl+=', click: () => sendToRenderer('menu:action', 'font-inc') },
        { label: 'Decrease Font Size', accelerator: 'CmdOrCtrl+-', click: () => sendToRenderer('menu:action', 'font-dec') },
        { label: 'Reset Font Size', accelerator: 'CmdOrCtrl+0', click: () => sendToRenderer('menu:action', 'font-reset') },
        { type: 'separator' },
        { role: 'togglefullscreen' }
      ]
    },
    {
      label: 'Window',
      submenu: [
        { role: 'minimize' },
        { role: 'zoom' },
        ...(isMac ? [{ type: 'separator' }, { role: 'front' }] : [])
      ]
    }
  ];

  Menu.setApplicationMenu(Menu.buildFromTemplate(template));
}

module.exports = { buildAppMenu };
