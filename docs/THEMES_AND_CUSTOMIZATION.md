# Aesthetic Customization & Dotfiles Guide

AegisTerm v3 gives you visual live-editing in the **Appearance** tab (`⌘,`) backed by a clean, human-readable JSON file at `~/.aegisterm/config.json`.

### Built-In Themes
1. **Obsidian Glass** — Deep midnight slate with crisp electric-blue accents (default).
2. **Tokyo Night** — Iconic indigo-violet developer palette tuned for long sessions.
3. **Catppuccin Mocha** — Soft pastel contrast on warm dark charcoal.
4. **Nord Frost** — Arctic bluish-grey calm with balanced syntax clarity.
5. **Gruvbox Ember** — Retro warm earth tones with vivid orange highlights.
6. **Cyber Synth** — High-contrast neon teal & magenta on deep ultraviolet.
7. **Alabaster Daylight** — Crisp, glare-free light theme for bright environments.

### Typography & Glass Controls
* **Fonts:** Pre-configured for ligature-ready developer fonts (`JetBrains Mono`, `Fira Code`, `Cascadia Code`, `SF Mono`).
* **Glass Opacity:** Tune macOS under-window vibrancy from `65%` to `100%` in real time.
* **Custom Accent:** Override any theme's focus ring, active tab glow, and primary buttons with any hex color.
* **RGB Edge Trace:** Enable an optional click-through line around the app, then tune its cycle from `2–12s` and glow from `20–100%`. Its colors come from the active theme and custom accent. It is off by default and respects reduced-motion accessibility settings.
* **Warning Learning:** In **Security & Dotfiles**, repeated explicit approvals learn exact non-critical commands by default after the configured threshold. Stored entries are SHA-256 hashes only, and **Clear Learned Permissions** resets them immediately. Critical warnings never auto-learn.
* **Interactive Apps:** Alternate-screen terminal apps such as Copilot do not trigger false shell-history warnings. A separate setting controls warnings for history, completion, and cursor-edited commands in normal shell mode.
* **Dotfiles Export/Import:** Use **Security & Dotfiles → Export Dotfiles JSON** to save your entire visual and workflow setup for Git—your `apiKey` is automatically stripped on export so you never commit credentials. Imports are type-checked, and config writes are atomic and owner-only.
