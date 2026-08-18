

---

## title: Android Editor MVP Rebuild - Plan

type: feat
date: 2026-08-17
deepened: 2026-08-17
origin: TDD - BRcode.pdf
artifact_contract: ce-unified-plan/v1
artifact_readiness: implementation-ready
product_contract_source: ce-plan-bootstrap
execution: code

# Android Editor MVP Rebuild - Plan

## Goal Capsule

- **Objective:** Ship a usable Android editor MVP: pick a folder via Storage Access Framework, browse a file tree, edit UTF-8 text in Monaco, save it back. Prove a JSI/TurboModule path. Do this on a new branch from current `main` with current React Native and VS Code pins.
- **Authority:** This plan. Product intent from `TDD - BRcode.pdf` and `copilot-instructions.md`, narrowed by session decisions. PR #6 is reference-only failure catalog, not mergeable architecture.
- **Stop if:** Work expands into Extension Host, terminal/PTY, marketplace, iOS shipping, Expo prebuild, or salvage of `copilot/implement-jni-linking-jsi-install`.
- **Execution profile:** Greenfield overlay of a React Native 0.87 CLI template onto this repo. Domain adapters and the WebView protocol are test-first. The native host is smoke-first (`assembleDebug` + device/emulator launch).
- **Tail ownership:** Implementer owns leftover Expo stubs, CI that exits 0, and doc/version drift after the units land.

---

## Product Contract

### Summary

Rebuild BRcode as a bare React Native Android app that a commuting developer can use to open a device folder, edit a text file, and save it. The VS Code Extension Host is out of this MVP. Monaco (the VS Code editor) plus vscode-shaped TypeScript adapters carry the editor identity.

Product Contract bootstrap from `TDD - BRcode.pdf` plus session decisions. No prior unified plan. TDD Phase 1 Extension Host is deferred (see KTD3), not silently rewritten as shipped.

### Problem Frame

VS Code on desktop depends on Electron. Commuters need that class of editor on Android without a laptop. The TDD's Headless Core idea still holds: native chrome, VS Code editor identity, Android file access. Current `main` is not a runnable app. PR #6 did not produce a trustworthy host.

### Requirements

**Workspace and files**

- R1. On first launch the user can pick a folder through Android Storage Access Framework (`OPEN_DOCUMENT_TREE`) and grant persistable access.
- R2. After a successful pick, the app lists that folder as a file tree (folders first, A–Z, case-insensitive).
- R3. On later launches the app restores the last granted folder without re-prompting, unless the system revoked permission.
- R4. If the user cancels the picker, or permission is later revoked with a clean editor, the app returns to an empty “Open folder” state and does not crash. If the editor is dirty when permission is lost, keep the buffer, block Save with a typed error, and require re-grant or explicit discard. Missing, malformed, or unopenable persisted URIs follow the same empty-state path as revoke.

**Editor**

- R5. Tapping a UTF-8 text file loads its contents into Monaco in a WebView. The text model lives in that WebView. Unsaved edits do not survive WebView or process death; the app must not show Clean after a silent reload.
- R6. The user can edit and tap Save. The app writes the full buffer through SAF, flushes/closes before success, and confirms only after that durability step. Last-writer-wins if the file changed on disk meanwhile.
- R7. Save failure (revoked permission, I/O error, failed flush) keeps the dirty buffer and shows an error. It does not clear the editor.
- R8. Switching files while dirty asks to discard or cancel. Default is confirm-discard.
- R9. Files larger than 2 MiB, or non-UTF-8 / binary, are refused with an error. Empty files open as an empty editor.

**Shell and identity**

- R10. Visible chrome is file tree, editor, and Save only.
- R11. Monaco assets ship in the APK. Editing works without a network (commute).
- R12. App version in config files is `1.133.0-r1` (VS Code 1.133.0, BRcode revision 1). Git tags may use a `v` prefix.

**Native bridge**

- R13. On launch the app installs an official C++ TurboModule. JavaScript can call it and get a deterministic native result (bridge proof).

**Governance**

- R14. New source under `src/` and `android/` carries the BSL 1.1 header (copyright year 2026). `vendor/vscode` stays MIT and is not edited except via `patches/`.
- R15. UI code does not import VS Code internals. It talks to HeadlessHost / view-models only.

### Key Decisions

- KD1. Android-only shipping for this MVP. iOS scaffolding may remain in the tree but is not built, tested, or released. Governs R1–R13. (session-settled: user-directed — chosen over deleting the iOS tree: keep it dormant so a later iOS pass is not a reconstruction)
- KD2. MVP is a usable editor slice (SAF + tree + Monaco + save), not TDD Phase 1 alone and not the full four-phase TDD. Governs R1–R13. (session-settled: user-directed — chosen over Phase-1-only, a full four-phase plan, and scaffold-only)
- KD3. No terminal, no extension marketplace, no Extension Host process in this MVP. Governs R10. (see origin: `TDD - BRcode.pdf` Phase 3–4; EH narrowing in KTD3)

### Actors

- A1. Commuting developer on an Android phone or tablet. Uses the editor on the go, often offline.
- A2. Implementer on macOS. Builds with Android Studio SDK/NDK, Node, and an emulator or device.

### Key Flows

- F1. First-run workspace
  - **Trigger:** Cold start with no persisted URI.
  - **Actors:** A1
  - **Steps:** Empty state → SAF folder pick → persist URI → list tree.
  - **Covered by:** R1, R2, R4
- F2. Resume workspace
  - **Trigger:** Cold start with a persisted URI.
  - **Actors:** A1
  - **Steps:** Probe persistable permission → rebuild tree or fall back to F1.
  - **Covered by:** R3, R4
- F3. Open and edit
  - **Trigger:** Tap a text file.
  - **Actors:** A1
  - **Steps:** SAF read → `load` into Monaco → edit in WebView (no per-keystroke RN sync).
  - **Covered by:** R5, R9
- F4. Save
  - **Trigger:** Save while dirty.
  - **Actors:** A1
  - **Steps:** WebView posts full text → SAF write → ack.
  - **Covered by:** R6, R7
- F5. Switch file
  - **Trigger:** Tap another file while one is open.
  - **Actors:** A1
  - **Steps:** If dirty, confirm discard → replace the WebView model.
  - **Covered by:** R8
- F6. Bridge proof
  - **Trigger:** App boot (dev/CI).
  - **Actors:** A2
  - **Steps:** TurboModule registers → JS call returns native architecture/ping.
  - **Covered by:** R13

### Acceptance Examples

- AE1. Covers F1 / R1 / R2. Given a first launch, when A1 picks a folder that contains `.ts` and `.md` files, then the tree shows those entries.
- AE2. Covers F2 / R3. Given a granted folder, when A1 force-stops and relaunches, then the same tree appears without a new picker.
- AE3. Covers F3 / F4 / R5 / R6. Given an open `.md` file, when A1 edits a line and taps Save, then re-opening that file shows the new text.
- AE4. Covers R4. Given the SAF picker, when A1 cancels, then the empty state remains and the app stays up.
- AE5. Covers R4 / R7. Given a clean workspace, when A1 revokes folder permission in Android settings and returns, then the app shows empty state. Given a dirty editor, revoke keeps the buffer, blocks Save, and does not auto-clear Monaco.
- AE6. Covers R9. Given a file over 2 MiB or a binary, when A1 taps it, then the app refuses with an error and does not load Monaco content.
- AE7. Covers R8. Given a dirty editor, when A1 taps another file and confirms discard, then the new file loads and the previous buffer is gone.
- AE8. Covers R11 / R13. Given airplane mode, when A1 opens and edits a UTF-8 file, then Monaco still loads from APK assets and the TurboModule ping still succeeds.
- AE9. Covers F6 / R13. Given a debug APK, when JS calls the Codegen TurboModule, then it returns a deterministic native string (for example CPU ABI).

### Success Criteria

- Debug APK launches on an Android emulator or device running API 34+.
- AE1–AE9 pass on that device (or emulator for AE1–AE4, AE6–AE9; AE5 on a device or emulator with settings access).
- `npm test` and `npm run typecheck` fail the build when they fail (no `exit 0` swallow).
- Version strings in config files are `1.133.0-r1` with no `v` prefix.

### Scope Boundaries

**In this MVP**

- Bare React Native Android host, JSI TurboModule proof, SAF workspace, file tree, Monaco edit/save, resume, quality gates, developer toolchain docs.

**Deferred for later** (TDD roadmap, not this plan)

- VS Code Extension Host / LSP / debugger.
- Native PTY terminal and ARM64 shell binaries.
- Command palette, activity bar, tabs, multi-document.
- Extension marketplace.
- iOS shipping.
- Fastlane production signing beyond keeping the existing secret-based workflow conceptually.

**Outside this product's identity**

- A wrapped `code-server` / PRoot Linux IDE as the architecture (competitors do this; BRcode stays Headless Core + native chrome).
- Flutter UI.
- Editing `vendor/vscode` in place.

**Deferred to Follow-Up Work**

- Close or explicitly abandon GitHub PR #6 after this branch exists.
- Seed `docs/solutions/` with JSI/SAF/Monaco learnings after the MVP lands.
- Align remaining Fastlane/release tag regex with hybrid versioning once a first APK is real.

---

## Planning Contract

### Key Technical Decisions

- KTD1. **Bare React Native 0.87 CLI host.** Overlay `npx @react-native-community/cli@latest init … --version 0.87.0` onto this repo on a new branch from `main`. Drop Expo, `expo prebuild`, and the Expo-module BRCore path. Pin `react-native@0.87.0` and the exact `react` version the 0.87 template ships (0.87-stable tracks React `19.2.3`; do not float the React patch). Application id `com.brcode.app`. (session-settled: user-directed — chosen over Flutter FFI, Flutter WebView, and Expo prebuild/dev-client: TDD needs a JS runtime for VS Code identity; Expo Functions are forbidden in `src/bridge/`; PR #6 is untrusted)
- KTD2. **Official Codegen TurboModule, one native tree, split C++ vs Kotlin.** Follow [Pure C++ Turbo Native Modules](https://reactnative.dev/docs/the-new-architecture/pure-cxx-modules) for the ping proof: `Native`* spec, `codegenConfig`, `shared/` C++, `android/app/src/main/jni` CMake + `OnLoad.cpp` `cxxModuleProvider`. SAF picker, persistable permissions, and `DocumentFile` I/O are Kotlin/Activity-result APIs on the same module surface, not Pure C++. Do not copy PR #6’s dual `cpp/` trees, `SoLoader.loadLibrary` in `init{}`, or Expo `ModuleDefinition`.
- KTD3. **HeadlessHost is BRcode DI, not the VS Code Extension Host.** Register vscode-shaped TypeScript interfaces (file list/read/write) implemented by Android adapters. Init `vendor/vscode` at tag `1.133.0` for types and later injection. Those types live in `src/services` only. `src/ui` may import HeadlessHost public DTOs, not `vs/`*, `vendor/vscode`, or `vscode-types`. Do not Metro-bundle the workbench or EH. *Conflict with TDD Phase 1:* Hermes has no `child_process` / POSIX EH. Suboptimal-but-workable — MVP still uses monaco-editor (the VS Code editor) and vscode-shaped adapters. Full EH stays deferred.
- KTD4. **Uncontrolled Monaco in `react-native-webview` plus SAF in our module.** Bundle `monaco-editor@0.55.1` into Android assets; Metro must not JS-bundle monaco. ITextModel stays in the WebView. File text is untrusted: structured JSON `postMessage` only; apply text via Monaco `createModel`/`setValue`, never HTML interpolation. Host Zustand owns the save-target URI; WebView payloads carry text and flags, never the authority URI. RN messages are `ready` / `load` / `dirty` / `saveRequest` / `saveResult`. SAF uses `DocumentFile` + `takePersistableUriPermission` in the Kotlin layer; every read/write URI must be a child of the persisted tree.
- KTD5. **Fail-closed quality and current Android toolchain.** Make `lint` / `test` / `typecheck` real gates. Fix `.github/workflows/lint-pr-title.yml` to Conventional Commits (docs already require this; the workflow still wants `[CORE]` tags). RN 0.87: Node `>= 22.13.0`, Kotlin `2.2.0`, `compileSdk` / build-tools `37`, AGP 9 with `android.builtInKotlin=false` and `android.newDsl=false`, CMake `3.30.5` as RN requests. JDK 17 per current RN environment docs unless the 0.87 template requires otherwise (verify at U1).

### High-Level Technical Design

Three runtimes: Fabric UI on the main thread, Hermes for HeadlessHost, Chromium WebView for Monaco. Native SAF and the TurboModule sit below Hermes via JSI.

```mermaid
flowchart TB
  UI[src/ui Fabric chrome]
  HH[src/services HeadlessHost]
  TM[NativeBRCore: C++ ping + Kotlin SAF]
  SAF[Android SAF DocumentFile]
  WV[Monaco WebView ITextModel]
  VS[vendor/vscode types only]
  UI --> HH
  HH --> TM
  TM --> SAF
  UI --> WV
  HH -.-> VS
  WV -->|postMessage text/flags only| UI
```



Open/save (ITextModel never crosses the RN bridge on each keystroke). HeadlessHost never messages the WebView.

```mermaid
sequenceDiagram
  participant A as A1
  participant UI as src/ui
  participant HH as HeadlessHost
  participant TM as TurboModule
  participant WV as Monaco WebView
  A->>UI: tap file
  UI->>HH: open(uri)
  HH->>TM: readFile
  TM->>HH: utf8 text
  HH->>UI: text
  UI->>WV: load text
  A->>WV: edit
  WV-->>UI: dirty true
  A->>UI: Save
  UI->>WV: saveRequest
  WV->>UI: full text
  UI->>HH: write(hostUri, text)
  HH->>TM: writeFile
  TM-->>HH: ok after flush
  HH-->>UI: ok
  UI-->>WV: saveResult ok
```



Workspace and editor state:

```mermaid
stateDiagram-v2
  [*] --> Empty
  Empty --> Granted: SAF pick persisted
  Granted --> Empty: permission revoked or cancel
  Granted --> Clean: open utf8 file
  Clean --> Dirty: edit
  Dirty --> Clean: save ok
  Dirty --> Dirty: save fail or permission lost
  Dirty --> Clean: discard and switch
  Dirty --> Dirty: cancel switch
  Dirty --> Clean: WebView death; show loss; reload from disk (workspace stays Granted)
```



### Output Structure

Greenfield overlay. The RN CLI template supplies `android/` and a dormant `ios/`. BRcode-owned code stays under `src/`.

```text
brcode/
├── android/                          # RN 0.87 host (replaces .gitkeep)
├── ios/                              # dormant template; not in MVP CI
├── shared/                           # C++ TurboModule implementation
├── specs/                            # NativeBRCore.ts Codegen spec
├── src/
│   ├── bridge/                       # thin JS wrapper around specs/
│   ├── services/                     # HeadlessHost, Android file adapter
│   ├── ui/                           # tree, editor shell, Save
│   └── polyfills/                    # only what adapters actually need
├── assets/monaco/                    # bundled monaco-editor 0.55.1
├── vendor/vscode/                    # submodule @ 1.133.0
├── patches/                          # empty unless injection cannot cover
└── docs/ARCHITECTURE.md              # rewrite for this MVP
```

Per-unit `Files` lists stay authoritative.

### Assumptions

- RN 0.87 CLI template’s NDK version is the NDK pin. Do not invent an NDK number at plan time.
- Chromium Android WebView can run monaco-editor 0.55.1 well enough for UTF-8 editing on API 34+. If a device WebView is too old, document the minimum WebView version rather than switching architecture.
- A 2 MiB cap is enough for commute-sized source files.

### Implementation Constraints

- Immutable Upstream: `vendor/vscode` changes only via `patches/`.
- No Expo Functions / `expo-modules-core` in `src/bridge/`.
- TypeScript strict. No `any`. Strict RN public API (no `react-native/Libraries/*` imports) per RN 0.87.
- Zustand for chrome state (open URI, dirty, workspace URI). StyleSheet for UI.
- `src/ui` must not import `vs/*`, `vendor/vscode`, or `src/services/vscode-types`.
- Never log file bodies. Log path, size, and error codes only.
- Branch name `feat/android-editor-mvp`. PR title `feat(android): rebuild editor mvp on rn 0.87`.

### Sequencing

U1 host → U2 TurboModule proof → U3 vscode pin (can overlap U2) → U4 SAF/HeadlessHost → U5 tree → U6 Monaco → U7 resume/errors/CI/docs.

### Product Contract preservation

Restructured from TDD + session, no silent product-identity change: TDD Phase 1 Extension Host is deferred under KD3/KTD3 rather than claimed shipped.

---

## Implementation Units

### U1. Bare React Native 0.87 Android host

- **Goal:** A debug APK from this repo launches a placeholder Fabric screen on emulator or device.
- **Requirements:** R12, R14
- **Dependencies:** none
- **Files:** `package.json`, `package-lock.json`, `app.json`, `index.js`, `App.tsx`, `babel.config.js`, `metro.config.js`, `tsconfig.json`, `android/`** (replace `.gitkeep`), `ios/`** (dormant template), `.gitignore`, `.github/workflows/release_android.yml`, `.github/workflows/scaffold-jsi.yml`, `README.md`
- **Approach:**
  1. Branch `feat/android-editor-mvp` from current `main`.
  2. Init RN 0.87 via the official CLI into a work folder and overlay host files. Keep LICENSE, TDD, `docs/`, `.gitmodules`, BSL rules.
  3. Remove Expo dependencies and `expo-build-properties`. Stop `release_android.yml` from calling `expo prebuild`. Disable or delete `scaffold-jsi.yml` (it reclones the Expo module template).
  4. Align applicationId / namespace / `app.json` package to `com.brcode.app`.
  5. Set version `1.133.0-r1`. Apply AGP 9 opt-outs from KTD5.
  6. Gitignore `*.keystore` and `android/app/debug.keystore`. Do not copy PR #6’s committed debug keystore. Generate a local debug keystore.
- **Execution note:** Smoke-first. Prefer `npx react-native run-android` / `./gradlew :app:assembleDebug` over unit tests for this unit.
- **Patterns to follow:** Official RN 0.87 template. Do not copy PR #6 `android/` or `MainApplication.kt`.
- **Test scenarios:**
  - Happy path: `assembleDebug` succeeds on the 0.87 toolchain.
  - Edge: `react` resolves to the template’s exact version, not a floated patch.
  - Error: CI no longer invokes `expo prebuild`.
  - Error: `android/app/debug.keystore` is not tracked.
- **Verification:** Debug APK installs and shows the placeholder. `package.json` has no `expo` dependency.

### U2. Official C++ TurboModule bridge proof

- **Goal:** JavaScript calls `NativeBRCore` and gets a deterministic native result. Logcat and on-screen status agree.
- **Requirements:** R13, R14. Covers F6.
- **Dependencies:** U1
- **Files:** `specs/NativeBRCore.ts`, `package.json` (`codegenConfig`), `shared/NativeBRCore.h`, `shared/NativeBRCore.cpp`, `android/app/src/main/jni/CMakeLists.txt`, `android/app/src/main/jni/OnLoad.cpp`, `android/app/build.gradle`, `src/bridge/BRCore/`** (replace Expo module with a thin re-export), `src/services/HeadlessHost.ts`, `App.tsx`
- **Approach:**
  1. Implement KTD2 exactly. Spec prefix `Native`. Register in `cxxModuleProvider`.
  2. Expose one ping (for example `getArchitecture(): string`).
  3. `HeadlessHost.boot()` calls it once on launch and records success/failure for the UI.
  4. Leave `src/bridge/BRCore/ios/` in place but unused (KD1).
- **Execution note:** Start with a failing JS test against the spec mock, then prove on device that the native path matches.
- **Patterns to follow:** [RN 0.87 pure C++ modules](https://reactnative.dev/docs/the-new-architecture/pure-cxx-modules). PR #6 only as a list of failures: missing `index.js`, double `SoLoader`, package-name thrash, dual C++ roots.
- **Test scenarios:**
  - Happy path: Covers AE9. JS `getArchitecture()` returns a non-empty ABI string from the native module.
  - Edge: Calling boot twice is idempotent.
  - Error: If install fails, UI shows a failure string; process does not spin-crash (contrast PR #6 instant crash).
  - Integration: Debug APK Logcat contains the native ping after launch.
- **Verification:** AE9 on emulator. Expo `ModuleDefinition` is gone from the Android production path.

### U3. Pin vendor/vscode 1.133 and hybrid version

- **Goal:** Submodule checks out VS Code 1.133.0. TypeScript can import `vs/`* types. App version matches KTD1/R12.
- **Requirements:** R12, R14, R15
- **Dependencies:** U1
- **Files:** `.gitmodules`, `vendor/vscode`, `tsconfig.json`, `package.json`, `app.json`, `android/app/build.gradle`, `src/services/vscode-types.ts` (re-export surface for adapters)
- **Approach:**
  1. Initialize the existing submodule URL at tag `1.133.0`.
  2. Keep `vs/*` path mapping. Adapters depend on a narrow local type surface, not deep workbench imports (R15, KTD3).
  3. Do not add Metro includes that pull `vs/workbench` or the extension host. Exclude monaco from Metro (KTD4).
- **Test scenarios:**
  - Happy path: `git -C vendor/vscode describe --tags` is `1.133.0` (or the repo’s equivalent tag).
  - Edge: `npm run typecheck` passes with the new paths and no workbench import from `src/ui`.
  - Error: Accidental `src/ui` import of `vs/*` or `vscode-types` fails typecheck/lint.
- **Verification:** Version files show `1.133.0-r1`. Submodule is present in CI checkout (`submodules: true` where needed).

### U4. SAF workspace and HeadlessHost file adapter

- **Goal:** HeadlessHost can pick a tree URI, persist it, list children, read UTF-8, write UTF-8, and detect revoke.
- **Requirements:** R1, R3, R4, R6, R7, R9, R14, R15. Covers F1, F2, F4.
- **Dependencies:** U2, U3
- **Files:** `specs/NativeBRCore.ts` (extend spec), `shared/`** or Kotlin SAF helpers under `android/app/src/main/java/com/brcode/`, `src/services/AndroidFileService.ts`, `src/services/HeadlessHost.ts`, `src/services/workspaceStore.ts`, `src/services/__tests__/AndroidFileService.test.ts`
- **Approach:**
  1. Add Kotlin/Activity methods on the TurboModule surface for `openDocumentTree`, persistable permission take/release, `listChildren`, `readFile`, `writeFile`, `hasPersistedPermission` (KTD2). Large payloads stay async. Reject any URI that is not a child of the persisted tree.
  2. Persist the tree URI string separately from permission truth. On re-pick, release the previous persistable permission. Treat missing, malformed, and unopenable URIs as revoke (R4).
  3. UTF-8 decode in the adapter. Reject binary / >2 MiB per R9. Flush/close before `ok` (R6). Do not log file bodies.
  4. Test the adapter against a fake native spec. Device SAF is U7 integration.
- **Execution note:** Implement adapter behavior test-first.
- **Patterns to follow:** TDD adapter idea (`AndroidFileService` / `IFileService` shape) without InstantiationService bootstrap (KTD3).
- **Test scenarios:**
  - Happy path: fake module returns a tree; `listChildren` maps names and folder flags.
  - Happy path: `readFile` / `writeFile` round-trip UTF-8 text.
  - Edge: empty file read returns `""`.
  - Error: oversize and binary reads throw a typed error the UI can show.
  - Error: `hasPersistedPermission` false, missing URI, or unopenable tree clears workspace state (R4).
  - Error: a foreign `content://` URI (not under the tree) is rejected.
  - Error: mock logger never receives file content on read/write.
- **Verification:** Unit tests cover the adapter. No `WRITE_EXTERNAL_STORAGE` as the access path.

### U5. File tree chrome

- **Goal:** A1 sees the workspace tree and opens a file into the editor shell (editor body can still be a stub until U6).
- **Requirements:** R2, R4, R10, R15. Covers F1, F3, F5.
- **Dependencies:** U4
- **Files:** `src/ui/FileTree.tsx`, `src/ui/EditorShell.tsx`, `src/ui/EmptyWorkspace.tsx`, `src/ui/__tests__/FileTree.test.tsx`, `App.tsx`
- **Approach:**
  1. Empty state CTA launches SAF pick.
  2. Tree: folders first, A–Z, expand lists children (no recursive watch). Refresh children on foreground and after a successful Save. Open of a missing child is a typed error.
  3. Zustand holds workspace URI, expanded set, selected path, dirty flag.
  4. Open calls HeadlessHost and hands text to the editor slot.
- **Patterns to follow:** `docs/STYLESGUIDE.md` functional components, StyleSheet, no VS Code imports in `src/ui`.
- **Test scenarios:**
  - Happy path: Covers AE1. Given a mock tree, folders sort before files.
  - Edge: empty folder renders an empty group, not a crash.
  - Error: Covers AE4. Cancelled pick leaves empty state.
  - Integration: selecting a file calls HeadlessHost.open once.
- **Verification:** Placeholder editor shows opened path + text from the adapter mock.

### U6. Monaco WebView editor and save protocol

- **Goal:** Opened UTF-8 text edits in bundled Monaco and saves through HeadlessHost.
- **Requirements:** R5, R6, R7, R8, R10, R11. Covers F3, F4, F5.
- **Dependencies:** U5
- **Files:** `assets/monaco/`**, `src/ui/MonacoEditor.tsx`, `src/ui/monaco/protocol.ts`, `src/ui/monaco/__tests__/protocol.test.ts`, `android/app/src/main/assets/` (if assets copy is required), `package.json` (`monaco-editor@0.55.1`, `react-native-webview`)
- **Approach:**
  1. Bundle monaco into `android/app/src/main/assets`. Load local HTML. No CDN. Metro excludes monaco (KTD4).
  2. Protocol per KTD4. `src/ui` owns postMessage. HeadlessHost never imports the WebView. Apply text with Monaco model APIs, not HTML interpolation.
  3. Save: RN → `saveRequest` → WebView posts text only → HeadlessHost.write(host-selected URI) → `saveResult`. Ignore any URI field from the WebView.
  4. Dirty flag from WebView enables Save. Switch-file uses R8.
  5. If the WebView process dies, reload from SAF and show that unsaved edits were lost (R5). Do not add a RN draft store in this MVP.
- **Execution note:** Protocol unit tests first. Device IME/WebView smoke in U7.
- **Test scenarios:**
  - Happy path: Covers AE3. `load` then `saveRequest` yields the edited string to HeadlessHost.
  - Happy path: Covers AE8. Protocol and HTML do not reference `https://` CDN URLs.
  - Edge: Covers AE7. Dirty switch + discard does not call write.
  - Error: Covers R7. `saveResult` failure keeps dirty true.
  - Error: WebView `ready` never arriving surfaces a load error after timeout.
  - Error: `load` of strings containing HTML/`</script>` still round-trips as plain text in the protocol layer.
  - Error: a URI field in a WebView save payload is ignored; write uses the host-selected URI.
  - Error: simulated WebView reload while dirty surfaces loss and does not show Clean.
- **Verification:** Protocol tests pass. On-device edit/save works in U7.

### U7. Resume, errors, CI, docs, toolchain

- **Goal:** F2/AE2/AE5 work. Quality gates fail closed. Docs tell A2 what to install. Architecture matches this MVP.
- **Requirements:** R3, R4, R7, R9, R12, R14. Covers F2, AE2, AE5.
- **Dependencies:** U6
- **Files:** `.github/workflows/ci.yml`, `.github/workflows/quality.yml`, `.github/workflows/lint-pr-title.yml`, `.github/workflows/release_android.yml`, `package.json` scripts, `docs/ARCHITECTURE.md`, `docs/DEPENDENCY-ANALYSIS.md`, `copilot-instructions.md`, `README.md`, `src/services/__tests__/resume.test.ts`
- **Approach:**
  1. Resume: persisted URI + permission probe (AE2, AE5). Corrupt/missing URI → F1. Dirty + revoke keeps buffer (R4).
  2. Replace stub `ci.yml`. `lint`/`test` must be allowed to fail the job. PR title regex = Conventional Commits.
  3. Rewrite architecture/copilot docs for RN 0.87, Codegen TurboModules, no Expo Functions, EH deferred.
  4. README developer setup: Node 22.13+, JDK 17 (or template JDK), Android Studio with SDK 37 + NDK/CMake from the template, `ANDROID_HOME`, Watchman optional, emulator API 34+ or a physical device for SAF.
- **Test scenarios:**
  - Happy path: Covers AE2. Persisted URI + permission true restores tree.
  - Error: Covers AE5. Permission false on a clean editor clears workspace. Dirty + revoke keeps buffer and blocks Save.
  - Error: Covers AE6. Oversize/binary refuse.
  - Error: missing or malformed persisted URI lands on empty state without crash.
  - Integration: quality workflow runs `typecheck` and tests without `|| exit 0`.
- **Verification:** README lists the toolchain. `copilot-instructions.md` no longer claims Expo-module BRCore as the bridge. If docs are touched, fix the `copilot-instructions.md` path `docs/STYLEGUIDE.md` to `docs/STYLESGUIDE.md`.

---

## Verification Contract


| Gate                  | When                | Command / signal                               | Units      |
| --------------------- | ------------------- | ---------------------------------------------- | ---------- |
| Typecheck             | every unit after U1 | `npm run typecheck`                            | U1–U7      |
| Unit tests            | U2, U4–U7           | `npm test` (Jest; must be allowed to fail)     | U2, U4–U7  |
| Android debug APK     | U1, U2, U7          | `./gradlew :app:assembleDebug` from `android/` | U1, U2, U7 |
| Device/emulator smoke | U2, U7              | App launches; AE9 ping; AE1–AE4, AE6–AE8       | U2, U7     |
| SAF revoke            | U7                  | AE5 on emulator settings or a device           | U7         |
| PR title CI           | U7                  | Conventional Commits; not `[CORE]` tags        | U7         |
| Lint                  | U7 onward           | `npm run lint` fail-closed                     | U7         |


Do not use `npx expo prebuild`. Do not treat current `main` `npm test`/`lint` as a gate until U7 removes `exit 0`.

---

## Definition of Done

- All units U1–U7 merged on `feat/android-editor-mvp` (or stacked PRs from that branch). Abandoned Expo/PR #6 experiments are not in the diff.
- AE1–AE9 have a recorded result (pass or an explicit blocker in Risk Analysis).
- Version `1.133.0-r1` is consistent across config files.
- `docs/ARCHITECTURE.md` and `copilot-instructions.md` describe this MVP, not Expo JSI fiction.
- README tells A2 to install Android Studio and the RN 0.87 toolchain.
- No `vendor/vscode` source edits. BSL headers on new `src/` and `android/` sources.

## Implementation status

Shipped on `feat/android-editor-mvp`: bare RN 0.87 host, SAF folder, Monaco edit/save. Slices 002–004 extend this host.

---

## Alternative Approaches Considered

- **Flutter UI + FFI or WebView.** Rejected in session. Flutter cannot host VS Code TypeScript. It reintroduces the impedance mismatch the TDD used to reject Kotlin.
- **code-server in PRoot/WebView (Acode / Droid-VSCode path).** Ships a web IDE fast. It is not Headless Core and is outside product identity.
- **Metro-bundle full `vendor/vscode` workbench into Hermes.** Infeasible for EH (`child_process`, workers). Not the MVP.
- **Evolve PR #6’s android/ host.** Rejected. Untrusted dual C++ trees, Expo/RN hybrid, crash-loop history.
- **Keep Expo CNG for android/ generation.** Conflicts with copilot-instructions (no Expo Functions in the bridge) and with the settled bare-CLI host.

---

## System-Wide Impact

- **CI:** Workflows on `main` are stubs or Expo-shaped. U7 replaces them. Until then, green CI is meaningless.
- **Versioning:** Jump from claimed `1.107.1-r1` (unbacked by a submodule) to `1.133.0-r1`.
- **Docs vs code:** `docs/DEPENDENCY-ANALYSIS.md` froze RN 0.76; this plan supersedes it.
- **PR title bot:** Will fail Conventional Commit titles until U7. Title this work correctly anyway.
- **iOS:** Template `ios/` may appear. Do not add iOS jobs.
- **SAF URI lifecycle:** Take persistable permission on grant. Persist the URI string separately. Release the previous grant on re-pick. Probe on resume. Clear prefs on missing/malformed/unopenable URI.
- **WebView process:** Dirty text is not in Hermes. Death loses unsaved edits (R5). UI must say so.
- **Packaging:** Monaco lives in APK assets. Metro must not ship it as JS. Airplane-mode AE8 depends on that copy step.
- **Privacy:** User project files are untrusted input and must not appear in Logcat.

---

## Risk Analysis & Mitigation

- **Monaco on Android WebView.** Official monaco docs say it is not supported on mobile browsers. Mitigation: Chromium WebView, bundled assets, API 34+; if IME/touch fails, capture a device trace before changing architecture.
- **User file content in WebView.** HTML/JS in a chosen file must not execute. Mitigation: KTD4 structured messages + Monaco model APIs; U6 protocol tests with `</script>` payloads.
- **SAF confused deputy.** JS must not read/write URIs outside the granted tree. Mitigation: native child-of-tree check (U4).
- **Save-target confusion.** XSS must not pick the write URI. Mitigation: host-owned URI (KTD4).
- **Hermes vs Node.** Polyfill creep. Mitigation: KTD3 — adapters only, no workbench bundle.
- **Dirty buffer vs revoke / process death.** Mitigation: R4 keep-on-revoke; R5 accept loss on WebView death with visible notice.
- **Truncate-then-write tearing.** Mitigation: R6 flush/close before ok; document remaining SAF provider risk.
- **Stale tree / last-writer-wins.** Mitigation: refresh on foreground and after save; no file watcher in MVP.
- **SAF persistable URI limit / OEM quirks.** Mitigation: one workspace tree URI; AE5 path; probe on resume.
- **Log leakage.** Mitigation: never log file bodies.
- **Committed debug keystore (PR #6).** Mitigation: gitignore; generate locally.
- **AGP 9 / JDK mismatch.** Mitigation: start from the 0.87 template; U1 smoke before adapters.
- **Large `vendor/vscode` clone in CI.** Mitigation: shallow submodule at the tag; CI `submodules: true`.
- **PR #6 merge pressure.** Mitigation: new branch from `main`; cite PR only as failure catalog.

---

## Documentation / Operational Notes

**A2 must install (macOS)**

1. Node.js `>= 22.13.0` (nvm or official pkg).
2. Android Studio (current stable). SDK Manager: Android SDK Platform 37, Build-Tools 37, NDK and CMake versions the 0.87 template requests (CMake 3.30.5 if the template says so), Android SDK Command-line Tools.
3. JDK 17 (Temurin/Zulu) unless `android/` from the template documents a different JDK. Set `JAVA_HOME`.
4. `ANDROID_HOME` and `platform-tools` on `PATH` per [RN environment setup](https://reactnative.dev/docs/set-up-your-environment).
5. An emulator (API 34+) and, for realistic SAF, a physical device.
6. Watchman optional. Xcode is not required for this MVP.
7. Flipper is not the debugger path; use React Native DevTools (RN 0.87 removed standalone `react-devtools` WebSocket).

Android Studio is required. It is the supported way to install the SDK/NDK and to run Logcat/emulator. The app is still React Native, not an Android Studio/Kotlin UI project.

**Runtime**

- New Architecture is mandatory on 0.87 (TurboModules always on).
- `minSdk` follows the 0.87 template. Product testing target is API 34+.

---

## Sources & Research

- TDD: `TDD - BRcode.pdf`. Architecture intent: `docs/ARCHITECTURE.md`, `copilot-instructions.md`.
- Repo facts: `main` has no runnable `android/`, Expo-skewed BRCore, empty `ci.yml`, tests/lint `exit 0`. PR #6: [https://github.com/joaovcoelho/BRcode/pull/6](https://github.com/joaovcoelho/BRcode/pull/6) (untrusted).
- VS Code 1.133.0 (2026-08-12): [https://code.visualstudio.com/updates](https://code.visualstudio.com/updates) and [https://github.com/microsoft/vscode/releases](https://github.com/microsoft/vscode/releases)
- RN 0.87.0 (2026-08-10): [https://reactnative.dev/blog/2026/08/11/react-native-0.87](https://reactnative.dev/blog/2026/08/11/react-native-0.87) — Node 22.13+, Kotlin 2.2, compileSdk 37, AGP 9 opt-outs, Strict TypeScript API.
- C++ TurboModules: [https://reactnative.dev/docs/the-new-architecture/pure-cxx-modules](https://reactnative.dev/docs/the-new-architecture/pure-cxx-modules)
- monaco-editor 0.55.1: [https://microsoft.github.io/monaco-editor/](https://microsoft.github.io/monaco-editor/) (not officially mobile-supported).
- React pin: RN 0.87-stable tracks React 19.2.3; match the template exactly.
- No `docs/solutions/` learnings exist yet.

External research was load-bearing for version pins, Codegen vs PR #6 JNI, EH deferral, Monaco bundling, SAF persistable URIs, and the Android Studio toolchain.