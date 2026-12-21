# AegisTerm v3 Security & Zero-Trust Architecture

AegisTerm is engineered with defense-in-depth across four layers:

### 1. Hardened Electron Process Isolation
* `contextIsolation: true`, `nodeIntegration: false`, `sandbox: true` on the renderer.
* Strict Content Security Policy (`default-src 'self'; script-src 'self'`).
* macOS Hardened Runtime enabled in `build/entitlements.mac.plist` with library validation enforced.
* All privileged operations (PTY, filesystem, crypto, network AI) execute exclusively in the main process via an explicit `preload.js` bridge.

### 2. Pre-Execution Command & Paste-Jacking Guard
Before keystrokes execute in `zsh`:
* **Command inspection** catches destructive operations (`rm -rf /`, `curl | sh`, `dd of=/dev/`, `chmod 777`, privileged Docker flags, `git push --force` to `main`, `--dangerously-skip-permissions`, and inline secrets).
* **Paste-jacking protection** inspects multi-character payloads for embedded newlines and invisible bidirectional/zero-width Unicode characters (`U+200B`–`U+200F`, `U+202A`–`U+202E`, `U+2066`–`U+2069`) used in Trojan Source attacks.
* Multi-line continuations are evaluated as one complete shell command. History, completion, cursor edits, and broadcast input are treated as unverified in normal shell mode instead of trusting a partial input buffer. Alternate-screen terminal apps are passed through without false shell-line warnings.

### 3. Zero-Trust AI Pipeline & Secret Hygiene
* Every prompt and terminal context buffer passes through `redactSecrets()` *before* any HTTP request is constructed.
* **Air-Gap Mode** (enabled by default) validates the parsed endpoint hostname against `localhost`, `127.0.0.1`, and `::1`, hard-blocking accidental cloud egress.
* **Sanitized Environment Tabs** strip sensitive environment variable prefixes (`AWS_*`, `OPENAI_*`, `ANTHROPIC_*`, `GITHUB_TOKEN`, `STRIPE_*`, etc.) before spawning `zsh`. They are not an OS sandbox; true isolation is provided by the explicit Docker profile.

### 4. Tamper-Evident Audit Chain & Local MCP Bridge
* Events are written to `~/.aegisterm/audit.jsonl` (mode `0600`) with each record linked via `SHA-256(entry + prevHash)`. Editing a record or removing an interior record breaks verification in the **Audit** drawer. Like any local-only ledger, total deletion requires an external trust anchor to detect.
* The opt-in **MCP Bridge** binds strictly to `127.0.0.1:43117`, requires a fresh per-session 256-bit Bearer token, redacts all terminal output, rejects shell chaining/substitution, and restricts execution to full-match allowlisted commands.
