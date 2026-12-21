<div align="center">

# AegisTerm v3

**The Security-First, AI-Native macOS Terminal**

[![macOS CI & Release](https://img.shields.io/github/actions/workflow/status/ultimumdesign/aegisterm/release-mac.yml?branch=main&label=macOS%20CI%20%26%20Tests&logo=githubactions&logoColor=white&style=for-the-badge)](https://github.com/ultimumdesign/aegisterm/actions/workflows/release-mac.yml)
[![Latest Release](https://img.shields.io/github/v/release/ultimumdesign/aegisterm?label=Release&logo=apple&logoColor=white&color=58a6ff&style=for-the-badge)](https://github.com/ultimumdesign/aegisterm/releases)
[![License: MIT](https://img.shields.io/badge/License-MIT-3fb950?style=for-the-badge&logo=open-source-initiative&logoColor=white)](LICENSE)

[![Platform](https://img.shields.io/badge/macOS-Apple%20Silicon%20%7C%20Intel-000000?style=flat-square&logo=apple&logoColor=white)](#quick-start-macos)
[![Electron](https://img.shields.io/badge/Electron-42-47848F?style=flat-square&logo=electron&logoColor=white)](package.json)
[![Node.js](https://img.shields.io/badge/Node.js-22.12%2B-339933?style=flat-square&logo=node.js&logoColor=white)](package.json)
[![Tests](https://img.shields.io/badge/Tests-node%3Atest%20Security%20%26%20Audit-3fb950?style=flat-square&logo=checkmarx&logoColor=white)](tests/)
[![Security](https://img.shields.io/badge/Security-Hardened%20Runtime%20%2B%20Sandbox-f85149?style=flat-square&logo=shield&logoColor=white)](docs/SECURITY_ARCHITECTURE.md)
[![AI](https://img.shields.io/badge/AI-Air--Gapped%20Ollama%20%7C%20BYOK-bc8cff?style=flat-square&logo=ollama&logoColor=white)](docs/SECURITY_ARCHITECTURE.md)
[![MCP](https://img.shields.io/badge/MCP-127.0.0.1%20Allowlisted-00f5d4?style=flat-square&logo=json&logoColor=black)](docs/SECURITY_ARCHITECTURE.md)

[**Explore the interactive AegisTerm showcase →**](https://ultimumdesign.github.io/aegisterm/)

</div>

---


> **Your terminal is where production is deployed, keys are handled, and AI agents execute.**  
> Most terminals were designed for an era of solo typing—not supply-chain attacks, paste-jacking, leaked API tokens, and autonomous coding agents. **AegisTerm v3** unites a glassy, deeply customizable macOS workspace with zero-trust DevSecOps guardrails and local-first AI.

---

## Why AegisTerm Exists

Modern developers live in two conflicting worlds: you want a **fast, gorgeous, keyboard-driven terminal** that feels native on macOS, yet every day you copy snippets from the web, juggle cloud credentials, and run local or cloud AI CLIs with shell access.

AegisTerm closes that gap without forcing you into a mandatory cloud account or subscription:
1. **Defend before execution** — Catch destructive commands, hidden Unicode/paste-jacking payloads, and accidental secret leaks *before* `zsh` runs them.
2. **Keep AI local and zero-trust** — Air-Gap Mode is enabled by default, automatically redacting secrets before any prompt or terminal context reaches Ollama or your BYOK cloud model.
3. **Craft your exact aesthetic** — Switch between 7 curated themes (*Obsidian Glass*, *Tokyo Night*, *Catppuccin Mocha*, *Nord Frost*, *Gruvbox Ember*, *Cyber Synth*, *Alabaster Daylight*) with live glass opacity, ligature-ready typography, custom accents, an optional animated RGB edge trace, and dotfiles-safe JSON export.

---

## Feature Highlights

| Category | Capabilities |
| --- | --- |
| **Security & DevSecOps** | Pre-Execution Command Guard with Enter-to-confirm and optional learned exact-command approvals, Paste-Jacking & Trojan-Unicode blocker, real-time secret scanner & zero-trust redactor, Air-Gap Local-Only AI lock, one-click Sanitized Environment tabs (stripped secret env vars), SHA-256 tamper-evident audit log (`~/.aegisterm/audit.jsonl`), SecOps Quick-Audit drawer, one-click clipboard wipe. |
| **Developer Ergonomics** | Horizontal (`⌘D`) & Vertical (`⌘⇧D`) splits, Pane Zoom (`⌘⇧Enter`), Broadcast Input (`⌘⇧I`) with safety banner, Regex/Case Scrollback Search (`⌘F`), Quick-Drop global macOS hotkey (`Option+Space`), Saved Profiles & Snippets (`⌘⇧P`), Dynamic OSC tab titles, Background attention badges, Copy-on-Select, WebGL rendering. |
| **AI & Future-Ready** | `⌘K` AI Command Palette with automatic risk scoring, one-click sanitized error diagnostics, Ollama auto-discovery + OpenAI-compatible (NanoGPT/OpenRouter/OpenAI) & Anthropic BYOK, opt-in `127.0.0.1` MCP Agent Bridge with per-session 256-bit Bearer token & strict allowlist. |
| **Aesthetic Studio** | 7 built-in themes with live swatch picker, macOS vibrancy & opacity slider, custom accent override, configurable animated RGB edge trace, JetBrains Mono / Fira Code / Cascadia Code / SF Mono font stack, line-height & cursor controls, Git-friendly dotfiles JSON import/export (strips API keys automatically). |

---

### Optional RGB Edge Trace

Add a subtle moving accent—or turn it all the way up—without putting work on the terminal renderer. The trace pulses through the active theme’s accent, blue, cyan, magenta, and green values (including a custom accent override), is off by default, and respects macOS reduced-motion preferences.

<p align="center">
  <img src="docs/assets/aegisterm-rgb-edge.gif" alt="AegisTerm RGB edge trace cycling through subtle, balanced, and vivid speed and glow settings" width="680" />
</p>

In **Preferences → Appearance**, configure the trace speed from **2–12 seconds** and glow intensity from **20–100%**. The animation above is captured from the real AegisTerm renderer and cycles through Obsidian, Tokyo Night, and Cyber Synth with subtle, balanced, and vivid edge settings.

## Quick Start (macOS)

Requires **Node.js 22.12+** and **Xcode Command Line Tools** (`xcode-select --install`).

```bash
unzip aegis-term-macos-v3-prod.zip
cd aegis-term-v3
npm install
npm start
```

### Build a Native macOS `.dmg` & `.app` (Apple Silicon + Intel)

```bash
npm run dist:mac
```

Optional modern CLI + Nerd Font bootstrap:

```bash
./scripts/install-shell-extras.sh
```

## Release Versioning

Releases are made from one GitHub Actions workflow. Open **Actions → Version & Release**, run it from `main`, and choose:

- **patch - fixes only** — bug fixes and polish (`3.0.0` → `3.0.1`)
- **minor - new features** — backward-compatible features (`3.0.1` → `3.1.0`)
- **major - breaking changes** — major redesigns or breaking behavior (`3.1.0` → `4.0.0`)

When unsure, use **patch**. The workflow updates the manifests, commits and tags the version, tests, builds, and publishes the release for you.

Official Apple credentials are optional for GitHub assets. When all signing and notarization secrets are configured, releases are signed and notarized. When none are configured, the workflow still publishes unsigned DMG/ZIP assets and clearly marks that mode in the workflow summary; partially configured credentials fail the job.

---

## Keyboard Reference

| Shortcut | Action |
| --- | --- |
| `Option + Space` | Global macOS Quick-Drop show/hide (configurable) |
| `⌘T` / `⌘W` | New tab / Close active pane |
| `⌘D` / `⌘⇧D` | Split pane horizontally / vertically |
| `⌘⇧Enter` | Zoom / unzoom active pane |
| `⌘⇧I` | Toggle Broadcast Input to all panes in tab |
| `⌘F` | Search scrollback (supports regex `.*` & case `Aa`) |
| `⌘K` | Open AI Command Palette (Zero-Trust sanitized) |
| `⌘⇧K` | Clear active terminal scrollback |
| `⌘⇧P` | Open Session Profiles & Command Snippets drawer |
| `⌘+` / `⌘-` / `⌘0` | Increase / decrease / reset font size |
| `⌘,` | Open Appearance, AI & Security Preferences |

---

## Further Reading

* [Why Switch to AegisTerm? (2026 macOS Terminal Comparison)](docs/WHY_SWITCH.md)
* [Security & Zero-Trust Architecture](docs/SECURITY_ARCHITECTURE.md)
* [Aesthetic Customization & Dotfiles Guide](docs/THEMES_AND_CUSTOMIZATION.md)
