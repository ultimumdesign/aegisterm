# Production Distribution Pipeline (macOS Signing & Notarization)

AegisTerm v3 ships with a ready-to-run GitHub Actions pipeline (`.github/workflows/release-mac.yml`) and Apple `notarytool` hook (`scripts/notarize.js`).

The committed `package-lock.json` is used by CI. Keep it in sync with `package.json` so `npm ci` installs the same build tools and native dependencies on every run.

## 1. Optional GitHub Repository Secrets
To distribute Gatekeeper-clean `.dmg` and `.zip` releases on macOS without "unidentified developer" warnings, add these secrets under **Settings → Secrets and variables → Actions**. Without them, the workflow still builds and publishes unsigned Apple Silicon and Intel assets:

| Secret | Description |
| --- | --- |
| `CSC_LINK` | Base64-encoded `.p12` **Developer ID Application** certificate from Apple Developer Portal |
| `CSC_KEY_PASSWORD` | Password protecting the `.p12` certificate |
| `APPLE_ID` | Your Apple Developer account email |
| `APPLE_APP_SPECIFIC_PASSWORD` | App-specific password generated at appleid.apple.com |
| `APPLE_TEAM_ID` | Your 10-character Apple Developer Team ID |

When Apple credentials are missing, electron-builder produces an unsigned package and `scripts/notarize.js` skips notarization. If signing credentials are present without the notarization credentials, signing runs without notarization.

## 2. Releasing a New Version
```bash
npm test
npm version minor   # bumps package.json and creates a git tag (e.g. v3.1.0)
git push --follow-tags
```
Pushing any `v*` tag triggers:
1. `test-and-audit` on `macos-15` (`npm ci`, `npm test`, `npm audit`)
2. `build-and-release-mac` running `electron-builder --mac dmg zip --x64 --arm64 --publish always` to publish Apple Silicon (`arm64`) and Intel (`x64`) artifacts directly to GitHub Releases. Artifacts are signed and notarized only when the matching secrets are configured.
