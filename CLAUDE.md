# CLAUDE.md

This file provides guidance to Claude Code (claude.ai/code) when working with code in this repository.

## What this is

BRcode ("Bus Reinforced development") is an Android IDE for commuting developers. VS Code's source (`vendor/vscode`, git submodule pinned at 1.133.0) is the engine. A bare React Native 0.87 app (Hermes + Fabric, no Expo) is the shell.

Read these in this order of authority:

1. **`TDD - BRcode.pdf`** (repo root, Portuguese) is the Technical Design Document and the author's statement of intent. Its main points:
   - Headless Core plus Native Shell: VS Code services are the engine, and RN/JSI is the UI.
   - Soft fork. Override behavior by injecting implementations through `InstantiationService`. Use `patches/` (applied by npm postinstall) only as a fallback.
   - Native Termux-like terminal running ARM64 Linux binaries (`ls`, `cd`, `python`).
   - Monaco in a WebView, with native RN chrome around it.
   - Hybrid version `v{VSCODE}-r{N}`.
   - Release by git tag, then GitHub Actions and Fastlane build a signed APK and publish it to GitHub Releases.
   - BSL 1.1 for BRcode code, MIT for vendor.
2. **`docs/plans/BRcode_e2e/master-plan.md`** turns the TDD into frozen DTO contracts (`C-*`), gates (`G-*`) and waves. Per-gate status is in `docs/plans/BRcode_e2e/progress.md`.
3. The active implementation plan under `docs/plans/` (newest date).

## Commands

Run these from the repo root unless noted.

```bash
npm install
npm test                              # Jest (preset @react-native/jest-preset)
npx jest src/host/__tests__/scm.test.ts   # single file
npx jest -t "commit"                  # single test by name
npm run typecheck                     # tsc --noEmit (CI runs it; keep it green)
npm run lint
npm run android                       # preandroid copies Monaco + EH bootstrap, fetches Node, then run-android
npm start                             # Metro
cd android && ./gradlew :app:assembleDebug   # APK -> android/app/build/outputs/apk/debug/app-debug.apk
```

Asset prep (also run by `preandroid`) writes into `android/app/src/main/assets/`:
- `scripts/copy-monaco.js` copies `monaco-editor` and generates the editor HTML.
- `scripts/copy-eh-bootstrap.js` copies `src/host/vsix-unpack.js` (the shim it used to copy is gone).
- `scripts/build-eh.js --skip-install --android` (not in `preandroid`: needs vendor `npm ci`) bundles the vendor extension host and `src/sidecar` into `assets/eh/dist.zip`. Without it the app has no extension host and reports that.
- `scripts/fetch-android-node.js` downloads Node 24 for arm64 and x86_64 into `android/app/src/main/jniLibs/<abi>/libnode.so` (sha256-pinned). Android only allows exec from `nativeLibraryDir`, so `NativeBRCoreProcModule` links `filesDir/bin/node` to it.

Local toolchain on this machine:
- `JAVA_HOME=/opt/homebrew/opt/openjdk@17`
- SDK at `~/Library/Android/sdk`
- AVD `brcode34` (API 34)
- App id `com.brcode.app`

To verify on a device, install the APK, run `adb reverse tcp:8081 tcp:8081` and start Metro. Check `adb logcat` for `ReactNativeJS` and SELinux `avc` lines.

CI (`.github/workflows/ci.yml`) runs `typecheck`, `test` and `lint`, plus `./gradlew assembleDebug`, on Node 22 with JDK 17.

## Architecture

Layers, top to bottom:

- **`src/ui`**: Fabric chrome.
  - `EditorShell.tsx` is the large root component: drawer sidebar, activity bar, tabs, panel, overlays and status bar.
  - UI talks only to `src/host` DTOs and command IDs. It must never import `vs/*`.
- **`src/host`**: the facade UI calls, one file per capability (files, workspace, mirror, commands, configuration, scm, pty, extHost, debug, tasks, …). `bootHost()` in `src/host/index.ts` is called once from `App.tsx`.
- **`src/core`**: Host services behind a Map-based `InstantiationService` locator (`src/core/instantiation.ts`).
  - Metro block-lists `vendor/vscode/**` and `monaco-editor/**` (see `metro.config.js`), so vendor code is not bundled into Hermes. Core files are hand-written equivalents of vendor services.
- **Monaco** runs in a WebView (`src/ui/MonacoEditor.tsx`), and the text model lives there. Host↔WebView messages are defined in `src/ui/monaco/protocol.ts` (C-EDITOR). New message types are additive only, and unknown types must be ignored.
- **Extension Host**: the vendor `extensionHostProcess`, run by the app's Node behind a Node sidecar (`src/sidecar/`). The sidecar talks NDJSON over stdio to `src/core/extHost.ts` and the vendor RPC protocol over a unix socket under `filesDir` to the host. Extensions live in `filesDir/extensions`; workspace trust gates extensions that run code.
- **Native**:
  - TurboModule specs are in `specs/Native*.ts`. Codegen name is `AppSpecs`, package `com.brcode.specs`.
  - Kotlin implementations are in `android/app/src/main/java/com/brcode/app/`: `NativeBRCoreFSModule` (SAF + prefs), `NativeBRCoreProcModule` (spawn), `NativeBRCorePtyModule`, `NativeBRCoreAppModule`.
  - The C++ TurboModule `NativeBRCore` is in `android/app/src/main/jni/`.
  - `src/bridge/BRCore` is a legacy Expo-module stub. Do not extend it.

Filesystem model (C-URI / C-MIRROR):
- The user picks a folder through SAF (`brcode-saf:` / `content://` tree URI, persisted grant).
- Git, PTY and EH need a real POSIX cwd (`posixRoot`, a `file://` path in app storage), which is kept in sync with the SAF tree by `src/host/mirror.ts`.
- Every file op is checked as a child of the granted tree (fail closed). `MANAGE_EXTERNAL_STORAGE` is forbidden.

## Rules from the master plan and repo guidelines

- Never edit `vendor/vscode` in place. Inject Android implementations. A `patches/*.patch` is allowed only when a constructor is sealed (see `patches/README.md`).
- Frozen `C-*` DTO field names: adding fields is fine. Renames or type changes require editing the master-plan registry first.
- Portrait-first rules:
  - The editor is full width when the sidebar is closed.
  - 44 dp hit targets.
  - VS Code dark tokens (`#1e1e1e`, `#007acc`).
- Stop-the-line forbidden list:
  - Expo or Flutter.
  - A second editor.
  - The desktop workbench DOM as the UI.
  - The EH running on Hermes.
- Every new `.ts/.tsx/.kt/.cpp/.h/.java` file in `src/` or `android/` starts with the BSL header:
  ```
  /*
   * Copyright (c) 2025 João Vitor Coelho
   * Licensed under the Business Source License 1.1 (BSL 1.1).
   * See LICENSE file for details.
   */
  ```
- Version format is `{VSCODE_VERSION}-r{REVISION}` with no `v` prefix in config (`package.json`, gradle). Currently `1.133.0-r1`.
- Branch names: `<type>/<scope>-<desc>`. PR titles: Conventional Commits `type(scope): description`, lowercase. CI lints the PR title. Scopes are `core|ui|bridge|android|infra|deps`.
- `ponytail:` comments mark deliberate shortcuts with a known ceiling. Keep them accurate when you touch that code.
- No emoji anywhere: code, comments, UI strings, tests, docs, commit messages, PR titles, bodies and comments. Use plain text; for test data that needs non-BMP characters, use escaped code points.
- Commit messages and PR descriptions never carry `Co-Authored-By:` or any AI attribution. `.githooks/commit-msg` strips them (`npm install` sets `core.hooksPath` via `prepare`).
- Claude file writes are limited to this checkout, temp dirs and its memory dir by `.claude/hooks/guard-paths.py`.

## Known reality vs. progress.md

An on-device audit (2026-10-13, API 34 emulator) found that progress.md overstated Waves 1–8. Fixed since, with emulator receipts in `docs/receipts/`: a per-workspace `posixRoot`, Monaco tap-to-cursor, a bundled git, a real PTY, and the vendor extension host with desktop integration tests (`src/sidecar/__tests__`). Most Jest tests still mock native modules. `progress.md` is updated in Phase E (U10).

Treat a gate as done only with an emulator receipt. The re-plan lives under `docs/plans/`.
