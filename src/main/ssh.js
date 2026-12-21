'use strict';

const fs = require('fs');
const path = require('path');
const os = require('os');

function parseSSHConfig(configPath = path.join(os.homedir(), '.ssh', 'config')) {
  if (!fs.existsSync(configPath)) return [];
  try {
    const raw = fs.readFileSync(configPath, 'utf8');
    const hosts = [];
    let current = null;

    for (const line of raw.split(/\r?\n/)) {
      const clean = line.replace(/#.*$/, '').trim();
      if (!clean) continue;

      const match = clean.match(/^(\S+)\s+(.+)$/);
      if (!match) continue;
      const key = match[1].toLowerCase();
      const val = match[2].trim();

      if (key === 'host') {
        const aliases = val.split(/\s+/).filter(a => a && !a.includes('*') && !a.includes('?'));
        if (aliases.length > 0) {
          current = { alias: aliases[0], hostName: '', user: '', port: '22' };
          hosts.push(current);
        } else {
          current = null;
        }
      } else if (current) {
        if (key === 'hostname') current.hostName = val;
        else if (key === 'user') current.user = val;
        else if (key === 'port') current.port = val;
      }
    }
    return hosts;
  } catch {
    return [];
  }
}

module.exports = { parseSSHConfig };
