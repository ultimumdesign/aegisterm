# Production Distribution Pipeline (macOS Signing & Notarization)

AegisTerm v3 ships with a ready-to-run GitHub Actions pipeline (`.github/workflows/release-mac.yml`) and Apple `notarytool` hook (`scripts/notarize.js`).

## 1. Required GitHub Repository Secrets
To distribute Gatekeeper-clean `.dmg` and `.zip` releases on macOS without "unidentified developer" warnings, add these secrets under **Settings → Secrets and variables → Actions**:

| Secret | Description |
| --- | --- |
| `CSC_LINK` | Base64-encoded `.p12` **Developer ID Application** certificate from Apple Developer Portal |
| `CSC_KEY_PASSWORD` | Password protecting the `.p12` certificate |
| `APPLE_ID` | Your Apple Developer account email |
| `APPLE_APP_SPECIFIC_PASSWORD` | App-specific password generated at appleid.apple.com |
| `APPLE_TEAM_ID` | Your 10-character Apple Developer Team ID |

*(If these secrets are omitted, `scripts/notarize.js` gracefully skips notarization so you can still run unsigned internal builds.)*

## 2. Releasing a New Version
```bash
npm test
npm version minor   # bumps package.json and creates a git tag (e.g. v3.1.0)
git push --follow-tags
```
Pushing any `v*` tag triggers:
1. `test-and-audit` on `macos-14` (`npm ci`, `npm test`, `npm audit`)
2. `build-and-release-mac` (`electron-builder --mac dmg zip --publish always`) producing signed, notarized Apple Silicon (`arm64`) and Intel (`x64`) artifacts published directly to GitHub Releases.
