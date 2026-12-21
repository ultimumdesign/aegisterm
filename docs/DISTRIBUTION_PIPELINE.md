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

Use the **Version & Release** workflow; do not run version commands locally.

1. Open [Actions → Version & Release](https://github.com/ultimumdesign/aegisterm/actions/workflows/version-release.yml).
2. Choose **Run workflow → main**.
3. Select the change that matches your release:

| Choose | Use it for | Example |
| --- | --- | --- |
| `patch - fixes only` | A bug fix, copy change, or polish with no new capability | `3.0.0` → `3.0.1` |
| `minor - new features` | Backward-compatible features or meaningful additions | `3.0.1` → `3.1.0` |
| `major - breaking changes` | A redesign or change that can break existing workflows/config | `3.1.0` → `4.0.0` |

The workflow shows the old and new version in its summary, updates `package.json` and `package-lock.json`, commits and tags the version on `main`, runs the test suite, and publishes Apple Silicon (`arm64`) and Intel (`x64`) DMG/ZIP assets to GitHub Releases. Choose `patch` when unsure; it is the default and lowest-risk increment.
