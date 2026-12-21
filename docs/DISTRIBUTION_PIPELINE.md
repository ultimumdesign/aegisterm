# Production Distribution Pipeline (macOS Signing & Notarization)

AegisTerm v3 ships with a ready-to-run GitHub Actions pipeline (`.github/workflows/release-mac.yml`) and Apple `notarytool` hook (`scripts/notarize.js`).

The committed `package-lock.json` is used by CI. Keep it in sync with `package.json` so `npm ci` installs the same build tools and native dependencies on every run.

## 1. Required GitHub Repository Secrets
To distribute Gatekeeper-clean `.dmg` and `.zip` releases on macOS without "unidentified developer" warnings, add these secrets under **Settings → Secrets and variables → Actions**:

| Secret | Description |
| --- | --- |
| `CSC_LINK` | Base64-encoded `.p12` **Developer ID Application** certificate from Apple Developer Portal |
| `CSC_KEY_PASSWORD` | Password protecting the `.p12` certificate |
| `APPLE_ID` | Your Apple Developer account email |
| `APPLE_APP_SPECIFIC_PASSWORD` | App-specific password generated at appleid.apple.com |
| `APPLE_TEAM_ID` | Your 10-character Apple Developer Team ID |

The tagged release workflow stops before packaging if any required credential is missing. For local unsigned/internal builds, `scripts/notarize.js` still skips notarization when Apple credentials are not present.

## 2. Releasing a New Version
```bash
npm test
npm version minor   # bumps package.json and creates a git tag (e.g. v3.1.0)
git push --follow-tags
```
Pushing any `v*` tag triggers:
1. `test-and-audit` on `macos-15` (`npm ci`, `npm test`, `npm audit`)
2. `build-and-release-mac` validating the signing/notarization secrets, then running `electron-builder --mac dmg zip --x64 --arm64 --publish always` to publish signed, notarized Apple Silicon (`arm64`) and Intel (`x64`) artifacts directly to GitHub Releases.
