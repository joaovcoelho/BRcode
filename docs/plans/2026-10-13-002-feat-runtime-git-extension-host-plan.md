---
title: BRcode Runtime, Git and Extension Host - Plan
type: feat
date: 2026-10-13
artifact_contract: ce-unified-plan/v1
artifact_readiness: implementation-ready
product_contract_source: ce-plan-bootstrap
execution: code
origin: docs/plans/2026-10-13-001-fix-mvp-rebuild-on-device-plan.md
---

# BRcode Runtime, Git and Extension Host - Plan

## Goal Capsule

- **Objective:** Finish the on-device MVP journey: a real terminal and Run, git with a commit flow, the vendor VS Code extension host with language features and extensions, and Node debugging. Then make every doc and progress receipt honest.
- **Authority:**
  1. `TDD - BRcode.pdf`.
  2. `docs/plans/BRcode_e2e/master-plan.md`: frozen C-* contracts and stop-the-line rules.
  3. The origin plan `docs/plans/2026-10-13-001-fix-mvp-rebuild-on-device-plan.md`. Its requirements, KTDs and scope boundaries carry forward unless restated here.
  4. This plan.
- **Branch:** `feat/android-runtime-ide`, cut from `main` after PR #8 merged origin-plan U1–U8. Commit and push after each verified unit. Never merge; the user merges.
- **Stop if:**
  - Work needs Expo, Flutter, the desktop workbench DOM as UI, the extension host on Hermes, `MANAGE_EXTERNAL_STORAGE`, or in-place `vendor/vscode` edits.
  - A C-* field would be renamed.
  - A unit cannot reach its emulator receipt.
- **Tail:** `ce-work`. Run `ce-code-review` at each phase boundary (B, C, D, final) and fix its findings before moving on. No AI attribution in commits or PR bodies.

---

## Product Contract

### Summary

Phase B ships a real PTY terminal with a foreground service, and Run on that PTY. Phase C ships local git and an SCM view that commits. Phase D swaps the hand-written extension shim for VS Code's own extension host, routes language features, extensions and output through it, and adds js-debug. Phase E makes the docs, receipts and the TDD addendum match what shipped. A short Phase A2 first clears the open review leftovers.

### Problem Frame

After PR #8, editing is safe and Node runs on the device. The rest of the MVP journey still fails on device:

- The terminal is still pipes to `/system/bin/sh`, with no `PATH`, resize or exit code.
- No git binary ships.
- The extension host is a 550-line shim, so real extensions can't run.
- Debug and Testing are canned responses.
- `progress.md` still claims gates that only Jest proved.

Spikes on this branch's history proved two paths:
- git 2.56.0 cross-compiles for bionic. It ran init, commit, log and a local clone on the emulator.
- The vendor `extensionHostProcess` boots on desktop Node 24 over the real protocol and activates `*` extensions.

### Requirements

Carried from the origin plan (same IDs, still open): R7 (only the extension-provided languages part; Monaco workers already cover TS/JS/JSON/CSS/HTML), R14 (bundled executables exec, Node limited by 16 KB alignment), R15–R22, R25.

New in this plan:

**Review leftovers**
- R26. `saveActive` behaviour for posix-direct saves and outside-workspace uris is covered by tests.
- R27. Hot-exit and config writes never queue behind a long mirror operation.
- R28. A new conflict copy never overwrites an existing `.brcode-conflict` file.
- R29. `EditorShell.tsx` shrinks with each touched concern (origin KTD15). Shared modal scaffolding and the workspace-relative path helper exist once.

**Extension host placement**
- R30. Installed extensions live in app storage (`filesDir/extensions`), never inside the user's workspace folder.
- R31. App boot never blocks on extension host startup. A start that takes longer than 15 s marks the host crashed, with a Restart action.

**Docs**
- R32. README, `docs/ARCHITECTURE.md`, `CLAUDE.md`, `copilot-instructions.md` and the master-plan ceilings describe the shipped system.
- R33. `docs/TDD-ADDENDUM-2026.md` records how the system diverges from the TDD and why. The PDF itself is unchanged.

### Scope Boundaries

Carried from the origin plan: no VS Code pin bump, no Waves 9–10, iOS, Remote-SSH, marketplace HTTP or full VT100 emulation, no hooks or shebang scripts (W^X), and no extensions that exec bundled native binaries.

#### Deferred to Follow-Up Work

Carried from the origin plan:
- monaco-editor 0.57.
- git push/pull/clone over HTTPS.
- The vscode.git extension as the SCM engine.
- typescript-language-features plus tsserver.
- Real webview and testing APIs (G-WV, G-TEST).
- Debuggers contributed by extensions.
- An exec shim or proot.
- Python.
- A 16 KB-aligned Node build.

New in this plan:
- ripgrep for `workspace.findFiles` and extension text search. The 55 MB desktop rg build is excluded, and a bionic rg comes later.
- Running the Kotlin unit tests on a JVM matrix beyond CI's single run.

---

## Planning Contract

### Key Technical Decisions

Carried from the origin plan, unchanged:
- KTD3: executables live in `jniLibs` with a `filesDir/bin` farm.
- KTD4: manifest-safe mirror.
- KTD5: JNI forkpty.
- KTD6: line-mode terminal.
- KTD7: git CLI env.
- KTD8: sidecar plus vendor extension host.
- KTD9: split IntelliSense ownership.
- KTD10: standalone js-debug.
- KTD11: ConfigFs persistence.
- KTD16: emulator receipts.

They are restated here only where this plan adds something.

- KTD1. **Vendor extension host, staged last.** (session-settled: user-directed — chosen over hardening the hand-written shim or deferring the extension host: real extensions must load.)
- KTD2. **git is a bundled native binary, local-only.** It is git 2.56.0 built with NDK r27, `NO_CURL NO_OPENSSL`, 16 KB-aligned, shipped as `libgit.so`. (session-settled: user-directed — chosen over isomorphic-git or libgit2 via JNI: real git CLI in the terminal.)
- KTD17. **git binaries come from the private release; the source offer must be public.** The build script is reproducible and byte-identical. `scripts/fetch-android-git.js` uses a local `build/android-git/out` first. Otherwise it downloads release `android-git-2.56.0` through `gh release download`, or the GitHub API with `GITHUB_TOKEN` in CI, and verifies the pinned sha256. CI passes `GITHUB_TOKEN` to the fetch step. The GPLv2 source offer (tarball, `android-compat.h`, build script) must be readable anonymously. The repo is private, so U4 asks the user before creating any public mirror, and the APK is not distributed until that offer resolves.
- KTD18. **`process.platform` is normalised to `linux` for vendor code.**
  - The sidecar spawns the vendor host through a tiny preload loaded with `node --require`. The preload (`.cjs`, since the bundle dir is `"type":"module"`) redefines `process.platform` and `os.platform()` as `'linux'` before any vendor module loads, and records the real value as `BRCODE_REAL_PLATFORM=android`.
  - Rationale: VS Code branches on `isLinux`/`isMacintosh`/`isWindows`, and `android` matches none of them. Bionic is Linux for every path VS Code takes. Patching vendor code is forbidden, and a preload is injection, not a patch.
- KTD19. **The sidecar is bundled from vendor source.** esbuild compiles `src/sidecar/` against `vendor/vscode/src`, so the u8 RPC id table always matches the host built from the same pin. Native addons are replaced by JS shims: `@vscode/spdlog` becomes a JS file logger. The build fails on any `.node` file. Only imported packages are copied.
- KTD20. **Output channels are tailed from log files.** The extension host writes channel text through the logger to files under its logs dir. The sidecar records each file on `$register` and tails it on `$update`.
- KTD21. **Separate native executor for small text I/O.** `posixReadText`/`posixWriteTextAtomic` (hot exit, config) get their own single-thread executor, apart from the mirror executor (R27).
- KTD22. **Extensions and extension state live in app storage.** `extensionsDir = filesDir/extensions`, and global storage, workspace storage and logs live under `filesDir/eh/` (R30). The mirror never sees them.
- KTD24. **SessionService holders.** The foreground service runs while any PTY session, the sidecar, or a debug session is alive, and stops when the last one ends (origin KTD5).
- KTD25. **Bundled JS trees are extracted to `filesDir` by stamp.** Node cannot read APK assets. `NativeBRCoreProcModule` recursively extracts `assets/eh` to `filesDir/eh/dist` and `assets/js-debug` to `filesDir/eh/js-debug`, using the existing install stamp. The extension host start timeout begins after extraction.
- KTD26. **Proc gets an additive `env` map.** `execFile` and `spawn` accept an optional env map that `withExecEnv` merges, so git (gitEnv) and the sidecar (`TMPDIR=cacheDir`, `XDG_RUNTIME_DIR=filesDir/eh/run`, `HOME=filesDir/home`) get the same environment as the PTY.
- KTD27. **Disabling an activated extension restarts the extension host.** Vendor code cannot unload an extension once activation starts. Install uses `$deltaExtensions` with no restart. Disable or uninstall of an activated extension restarts the host through the R31 path. An extension that never activated is removed through `$deltaExtensions`.
- KTD23. **A command-end marker drives the POSIX-scoped sync.** The default `mkshrc` prompt emits OSC 633;D. The terminal renderer strips it and calls `syncPosix()` for the session's workspace, debounced to 1 s.

### High-Level Technical Design

Process topology after Phase D:

```mermaid
flowchart TB
  UI[Hermes UI src/ui] --> HOST[Hermes host src/host + src/core]
  HOST -->|C-EDITOR| MON[WebView Monaco + workers]
  HOST -->|TurboModules| NAT[Kotlin/C++: FS mirror, Proc, PTY forkpty, App, SessionService]
  HOST -->|NDJSON stdio| SIDE[Node sidecar src/sidecar]
  SIDE -->|unix socket PersistentProtocol + RPCProtocol| EH[Node vendor extensionHostProcess, platform preload]
  EH --> EXT[filesDir/extensions]
  SIDE -->|DAP TCP localhost| DBG[js-debug dapDebugServer]
  DBG --> PROG[debuggee node]
  NAT -->|exec via filesDir/bin| BIN[libnode.so, libgit.so]
  NAT -->|PTY| SH[/system/bin/sh + mkshrc OSC 633]
```

Extension host lifecycle seen by Hermes:

```mermaid
stateDiagram-v2
  [*] --> stopped
  stopped --> starting: open folder (non-blocking)
  starting --> ready: Initialized + initializeWorkspace done
  starting --> crashed: 15 s timeout or exit
  ready --> crashed: process exit
  crashed --> starting: auto restart (max 3) or user Restart
  ready --> stopped: close folder / switch workspace
```

Phase order. Phase D starts after the Phase C review, because there is one emulator and units run in sequence:

```mermaid
flowchart TB
  A2[Phase A2: U1 leftovers] --> B[Phase B: U2 PTY, U3 Run]
  B --> C[Phase C: U4 git packaging, U5 SCM]
  B --> D[Phase D: U6 EH + sidecar, U7 languages, U8 extensions, U9 debug]
  C --> D
  D --> E
  B -.->|throwaway device probe| P[EH boot probe on brcode34][Phase E: U10 docs + receipts + fakes]
```

### Assumptions

- `cursor-agent` is the only cross-model reviewer available, and its current CLI rejects `--add-dir`. At phase reviews the adversarial lens therefore runs in-process when the peer fails to start.
- On the emulator `git`, `node` and `sh` all run under the app uid, so they share the same phantom-process budget (KTD24).
- `/bin` links to `/system/bin` on API 34+. Node's `shell:true` under the platform preload resolves to `/bin/sh` there. Some OEM ROMs may lack the link, and U6 records it as a residual risk.

---

## Revision 2026-10-18: mobile and agentic scope

João set the goal on 2026-10-18: a very good mobile and agentic experience, bringing VS Code's frequently used features rather than all of them. Decisions are in `docs/tickets/BRCODE-MVP/decisions-log.md` (local). Effect on the units below:

| Unit | Change |
|---|---|
| U6 | Add hardening: the extension host sees only the open workspace; workspace trust gates code-running extensions. Main-thread services kept: commands, documents, language features, diagnostics, output, configuration, SCM, terminal, chat and language models, comments. Not built: notebooks, debug, Live Share, layout customization; test explorer, timeline and webviews later. Unbuilt services log and report "not supported in BRcode". |
| U7 | Unchanged; output channels stay minimal (plain text). |
| U8 | Add an install-time warning for extensions with a `main`, verified Open VSX downloads and a responsibility disclaimer. NLS per-locale fallback deferred (English placeholders resolved); multi-language support is a tracked future requirement. |
| U8b | New: Open VSX marketplace (search, detail page with README, sha256-verified install, update check on open, consent-gated network). |
| U9 | Deferred (optional, after the T units). |
| U10 | Adds the legal docs (T6). |

New units, in order after U8: T1 Termux `terminal-emulator` + `terminal-view` (Apache-2.0) replacing the line-mode renderer; T2 CLI toolbox (`rg`, `gh`, `curl`, `openssh`, `jq`, archive tools, `make`) and git rebuilt with curl + OpenSSL for HTTPS remotes; T3 agent TUIs (Claude Code, Codex, Antigravity `agy`), keys in the Android Keystore, agent edits reviewed in Source Control; T4 offline-first network policy (`INTERNET` stays declared because it also gates `localhost`; BRcode asks once per online feature; settings state that child processes cannot be blocked without a VPN filter, an Android design limit); T5 mobile UX polish (landscape for tablets, external displays and hardware keyboards); T6 legal (first-launch terms, README no-warranty disclaimer, extension disclaimer); T7 release pipeline; T8 real-phone pass (HyperOS 2, Android 14) plus API 31 and 36 emulators. Future: tunnels and remote SSH.

Platform: minSdk 31 (Android 12), main target Android 14 (API 34), targetSdk 36. A Device Check covers API 31 to 36 needs (shipped in Phase C).

## Implementation Units

| U-ID | Title | Key files | Depends on |
|---|---|---|---|
| U1 | Review leftovers | `src/host/workingCopy.ts` tests, `NativeBRCoreFSModule.kt`, `src/host/mirror.ts`, `src/ui/overlays/CardModal.tsx`, `src/host/workspace.ts` | — |
| U2 | Real PTY, SessionService, terminal UI | `android/app/src/main/jni/pty.cpp`, `NativeBRCorePtyModule.kt`, `SessionService.kt`, `src/host/pty.ts`, `src/ui/terminal.ts`, `src/ui/TerminalView.tsx`, `src/ui/ExtraKeys.tsx` | U1 |
| U3 | Run and tasks on the PTY | `src/host/run.ts`, `src/host/tasks.ts` | U2 |
| U4 | git packaging and env | `scripts/build-android-git.sh`, `scripts/fetch-android-git.js`, `src/host/gitEnv.ts`, `.github/workflows/ci.yml`, `NOTICE.txt` | U2 |
| U5 | SCM view | `src/host/scm.ts`, `src/ui/ScmView.tsx`, `src/ui/monaco/protocol.ts`, `scripts/copy-monaco.js` | U4 |
| U6 | Vendor extension host and sidecar | `scripts/build-eh.js`, `scripts/eh-shims/`, `src/sidecar/*`, `src/core/extHost.ts` | U3 |
| U7 | Languages, documents, diagnostics, output | `src/sidecar/mainThread/*`, `src/host/languageFeatures.ts`, `scripts/copy-monaco.js` | U6 |
| U8 | Extensions lifecycle; delete the shim | `src/host/extensions.ts`, `src/sidecar/extensions.ts`, `src/host/snippets.ts`, `src/ui/ExtensionsView.tsx`, `src/host/eh-bootstrap.js` (delete) | U7 |
| U9 | Node debugging via js-debug | `scripts/fetch-js-debug.js`, `src/sidecar/dap.ts`, `src/host/debug.ts`, `src/ui/DebugView.tsx` | U6 |
| U10 | Fakes removed, docs, receipts, TDD addendum | `src/host/testing.ts`, `src/host/webview.ts`, docs | U1–U9 |

### U1. Review leftovers

- **Goal:** Close the Phase A review items that remain open.
- **Requirements:** R26, R27, R28, R29.
- **Dependencies:** none.
- **Files:**
  - `src/host/__tests__/workingCopy.test.ts`
  - `android/app/src/main/java/com/brcode/app/NativeBRCoreFSModule.kt`
  - `src/host/mirror.ts`, `src/host/__tests__/mirror.test.ts`
  - `src/host/workspace.ts`, `src/host/hotExit.ts`, `src/host/workingCopy.ts`
  - `src/ui/overlays/CardModal.tsx` (new), `src/ui/EditorShell.tsx`, `src/ui/overlays/Palette.tsx`, `src/ui/SyncStatus.tsx`
- **Approach:**
  1. Add the two `saveActive` tests: a posix-direct save clears dirty without calling `syncFile`, and a uri outside the root throws and stays dirty.
  2. Give text I/O its own executor in Kotlin (KTD21).
  3. Conflict copies get a unique name (`name.brcode-conflict`, then `name.brcode-conflict-2`, …).
  4. Add `relativeToWorkspace(identity, uri)` in `workspace.ts` and replace the four copies.
  5. Add `CardModal` over `SafeModal` and use it in Quick Open, Name, Settings, VSIX, Task, Palette and SyncStatus. `EditorShell.tsx` must end smaller than it started.
- **Test scenarios:**
  - A posix-direct save clears dirty with zero `syncFile` calls.
  - Saving a uri outside the workspace throws "outside the workspace" and stays dirty.
  - A second conflict on `a.txt` creates `a.txt.brcode-conflict-2` and leaves the first copy intact.
  - `relativeToWorkspace` returns null outside the root, and the relative path for both SAF and `file://` uris inside it.
  - Each `CardModal` user still opens, closes on the scrim and Escape, and scrolls.
- **Verification:**
  - Jest is green, and `EditorShell.tsx` has fewer lines than at the start of the unit.
  - Device smoke passes.
  - On device, a hot-exit write while a full sync of a large folder runs still lands within 1 s.

### U2. Real PTY, SessionService, terminal UI

- **Goal:** An interactive shell in the workspace that survives backgrounding.
- **Requirements:** R15, R18 (shell part).
- **Dependencies:** U1.
- **Files:**
  - Native: `android/app/src/main/jni/pty.cpp` (new), `android/app/src/main/jni/CMakeLists.txt`, `android/app/src/main/java/com/brcode/app/NativeBRCorePtyModule.kt`, `android/app/src/main/java/com/brcode/app/SessionService.kt` (new), `android/app/src/main/AndroidManifest.xml`, `specs/NativeBRCorePty.ts`
  - Host: `src/host/pty.ts`, `src/host/mirror.ts` (caller only)
  - UI: `src/ui/terminal.ts`, `src/ui/TerminalView.tsx` (extracted), `src/ui/ExtraKeys.tsx`
  - `NOTICE.txt`, `scripts/device-smoke.d/10-terminal.sh` (new)
  - Tests: `src/host/__tests__/pty.test.ts`, `src/ui/__tests__/terminal.test.ts`
- **Approach:**
  1. JNI `spawn`, `resize` and `waitFor` per origin KTD5. The child unblocks signals, calls `setsid`, closes fds, then `clearenv` and `execvp`. Add Termux `termux.c` attribution (Apache-2.0).
  2. Kotlin runs a waiter thread per session and reports `{type:'exit', code}` through `read`.
  3. `SessionService` is a `specialUse` foreground service with the holder model in KTD24. Declare it in the manifest with `FOREGROUND_SERVICE`, `FOREGROUND_SERVICE_SPECIAL_USE`, `POST_NOTIFICATIONS` and the subtype property. Request `POST_NOTIFICATIONS` at runtime on API 33+ before the first session. The service still starts if the user denies it.
  4. The env carries `PATH=filesDir/bin:/system/bin`, `HOME`, `TMPDIR`, `LD_LIBRARY_PATH` and `ENV=filesDir/etc/mkshrc`. The default mkshrc ships as an asset that `prepareBin` copies on stamp change, and it emits OSC 633;D (KTD23).
  5. The line-mode renderer follows origin KTD6:
     - It strips ANSI codes, handles `\r` and `\b`, and keeps 5000 lines of scrollback.
     - Output is selectable, and auto-scroll pauses while the user scrolls up.
  6. The extra-keys row gets a terminal mode: sticky Ctrl, `^C`, `^D`, and arrows as escape sequences.
- **Execution note:** Prove `pwd`, `echo`, Ctrl-C and `exit 3` on the device before polishing the renderer.
- **Test scenarios:**
  - The ANSI stripper removes SGR and cursor codes, applies `\r` overwrite, and handles `\b`.
  - The scrollback caps at 5000 lines.
  - An exit event marks the session exited with its code.
  - The env has `PATH` starting with `filesDir/bin`, plus `HOME`, `TMPDIR` and `LD_LIBRARY_PATH`.
  - The OSC 633;D marker is stripped and fires one debounced `syncPosix`.
  - Terminal-mode keys: ArrowUp writes `\x1b[A`, `^C` writes `\x03`, Ctrl+`d` writes `\x04`.
- **Verification:** On device:
  - `pwd` shows the workspace dir, and `node -e "console.log(1+1)"` prints 2.
  - `sleep 100` then `^C` returns to the prompt, and `exit 3` reports 3.
  - Rotating the device changes `stty size`.
  - Backgrounding for 60 s keeps the session alive, with the notification shown.
  - `echo x > new.txt` makes the file appear in the Files app without exiting the shell.
  - The journey is scripted in `device-smoke.d/10-terminal.sh`.

### U3. Run and tasks on the PTY

- **Goal:** Run executes the active file.
- **Requirements:** R16.
- **Dependencies:** U2.
- **Files:** `src/host/run.ts`, `src/host/tasks.ts`, `src/ui/EditorShell.tsx`, `src/host/__tests__/run.test.ts`, `src/host/__tests__/tasks.test.ts`, `scripts/device-smoke.d/20-run.sh` (new)
- **Approach:**
  1. Run saves first: the file goes to POSIX, then SAF (origin KTD4).
  2. It disposes any existing "Run" PTY session, spawns a fresh one, writes `node <rel>`, and opens the panel without covering the editor.
  3. Unsupported files show a message naming the supported types.
  4. `tasks.json` shell tasks run in a PTY session, and their exit triggers `syncPosix`.
- **Test scenarios:**
  - Run on `src/index.ts` writes `node src/index.ts\n` with cwd = `posixRoot`.
  - Run on `main.py` shows the unsupported-type message and spawns nothing.
  - Run while the previous Run session is alive kills it and starts a new session.
  - A task exit triggers `syncPosix`.
- **Verification:**
  - On device, Run on `demo/src/index.ts` prints the greeting in the panel.
  - Phase B closes with a throwaway probe: the spike's `build-eh` output, pushed to the device and run under the platform preload, reaches Initialized. Nothing from the probe is committed. If it fails, Phase D's approach is revisited before Phase C ends.

### U4. git packaging and env

- **Goal:** `git` works on the device and in CI builds.
- **Requirements:** R14, R18.
- **Dependencies:** U2.
- **Files:**
  - Scripts: `scripts/build-android-git.sh`, `scripts/fetch-android-git.js` (both from the spike), `package.json` (`preandroid`)
  - Native: `specs/NativeBRCoreProc.ts`, `android/app/src/main/java/com/brcode/app/NativeBRCoreProcModule.kt` (KTD26 env map)
  - `src/host/gitEnv.ts` (new), `src/host/pty.ts`, `src/host/scm.ts`, `.github/workflows/ci.yml`, `NOTICE.txt`
  - Tests: `src/host/__tests__/gitEnv.test.ts`
- **Approach:**
  1. Commit the spike scripts.
  2. The fetch script follows KTD17: use the local build output, otherwise `gh release download` or the API with `GITHUB_TOKEN`. It verifies the sha256 and 16 KB alignment, and fails on mismatch.
  3. CI runs the fetch with `GITHUB_TOKEN` before `assembleDebug`.
  4. `gitEnv` follows origin KTD7 and is merged into both the Proc env (KTD26) and the PTY env.
  5. NOTICE carries the GPLv2 source offer at a publicly readable URL (KTD17).
- **Execution note:** Mostly packaging. Prove it with `git --version` and a commit in the terminal on the device.
- **Test scenarios:**
  - `gitEnv` sets `GIT_EXEC_PATH`, `GIT_CONFIG_NOSYSTEM`, `GIT_TEMPLATE_DIR`, `GIT_PAGER=cat`, `GIT_EDITOR=true` and `HOME`.
  - The PTY env includes every `gitEnv` key.
  - Every `scm.ts` Proc call passes every `gitEnv` key.
  - The fetch rejects a sha256 mismatch.
- **Verification:**
  - On device, `git init`, `add` and `commit` succeed in the terminal, and `git log` shows the commit.
  - The CI `assembleDebug` APK contains `lib/*/libgit.so`.
  - The NOTICE source-offer URL returns HTTP 200 to an anonymous request.

### U5. SCM view

- **Goal:** Commit from the UI.
- **Requirements:** R17.
- **Dependencies:** U4.
- **Files:**
  - Host: `src/host/scm.ts`
  - UI: `src/ui/ScmView.tsx` (extracted), `src/ui/useEditorTabs.ts`, `src/ui/layout.ts` (Back order: diff tab)
  - WebView: `src/ui/monaco/protocol.ts`, `scripts/copy-monaco.js`
  - Tests: `src/host/__tests__/scm.test.ts`, `src/ui/__tests__/scm.test.tsx`, `scripts/device-smoke.d/30-scm.sh` (new)
- **Approach:**
  1. Parse `git status --porcelain=v2 --branch` into `ScmStateDTO`.
  2. Implement stage, unstage, discard, commit, diff and log. Typed errors: `NO_REPO`, `NEEDS_IDENTITY`, `UNBORN_HEAD`.
  3. Discard asks for confirmation first. The diff opens as an inline Monaco diff in a transient tab that Back closes.
  4. The view states follow origin U12 step 6.
  5. Run `syncPosix` after each mutating operation.
- **Test scenarios:**
  - Porcelain v2 with a branch, ahead/behind counts, and staged and unstaged entries maps correctly.
  - `commit('')` is rejected before git runs.
  - A missing identity gives `NEEDS_IDENTITY`.
  - An untracked file or an unborn HEAD gives a diff with an empty original.
  - "not a git repository" maps to `NO_REPO`, and Initialize runs `git init`.
  - Discard makes no git call until confirmed.
  - Integration: against a real temp repo with desktop git in Jest, stage, commit and log return the subject.
- **Verification:**
  - On device, editing README then staging and committing "docs" shows "docs" in the log.
  - `.git` exists in the SAF folder.
  - Discard asks before reverting.

### U6. Vendor extension host and sidecar

- **Goal:** The real `extensionHostProcess` runs on the device behind the sidecar.
- **Requirements:** R19, R30, R31.
- **Dependencies:** U3.
- **Files:**
  - Build: `scripts/build-eh.js`, `scripts/eh-shims/@vscode/spdlog/*`, `scripts/eh-preload.cjs` (new, authored source, copied into `assets/eh` by `build-eh.js`), `package.json`, `jest.config.js`, `.github/workflows/ci.yml`
  - Native: `NativeBRCoreProcModule.kt` (KTD25 tree extraction, KTD26 env), `SessionService.kt` (sidecar holder)
  - Sidecar: `src/sidecar/main.ts`, `src/sidecar/protocol.ts`, `src/sidecar/mainThread/stubs.ts`
  - Host: `src/core/extHost.ts`, `src/host/extHost.ts`, `src/ui/EditorShell.tsx`
  - `NOTICE.txt`
  - Tests: `src/sidecar/__tests__/handshake.test.ts`, `src/host/__tests__/extHost.test.ts`, `scripts/device-smoke.d/40-eh.sh` (new)
- **Approach:**
  1. Commit the spike scripts and fix the `Buffer` lint error in the shim.
  2. `build-eh.js` writes the reh layout to `assets/eh` and bundles the sidecar per KTD19. It also writes the platform preload (KTD18) and its `--require`.
  3. The sidecar runs the handshake, then initializes configuration and workspace. Stubs include `$getInitialState → {isFocused:true,isActive:true}` and `$getTools → []`.
  4. Extensions and state go under `filesDir` (KTD22).
  5. The Hermes `extHost.ts` spawns the sidecar with the KTD26 env, after KTD25 extraction, without blocking boot. It has a 15 s start timeout, auto-restarts at most 3 times, and offers a Restart action (R31). The sidecar holds `SessionService` (KTD24).
  6. CI:
     - The integration tests in `src/sidecar/__tests__` skip with an explicit message when `vendor/vscode/out-brcode-eh` is absent, as in the Node 22 quality job.
     - The Android job (Node 24) apt-installs `libkrb5-dev libxkbfile-dev`, installs vendor root, `build/` and `remote/`, and runs `build-eh` and `fetch-js-debug`. It then runs `npx jest src/sidecar`.
     - The three vendor `node_modules` dirs are cached by lockfile.
- **Execution note:** Test-first. A desktop Node integration test boots the sidecar and the vendor host and activates the fixture extension before any device work.
- **Test scenarios:**
  - Integration: desktop Node reaches `ready`, the fixture `*` extension activates, and its command shows up in the registry.
  - Integration: under the preload, `process.platform` reads `linux` inside the host and `BRCODE_REAL_PLATFORM` is `android`.
  - A missing `assets/eh` gives `crashed` with a `lastError` naming the path.
  - A host that never sends Initialized gives `crashed` after 15 s, and boot is not blocked.
  - `build-eh.js` fails when a `.node` file is present.
  - The extensions dir resolves under `filesDir/extensions`, not the workspace.
  - Under the preload, `os.platform()` also returns `linux`.
  - The sidecar's IPC socket path lives under `filesDir` (or `XDG_RUNTIME_DIR`), never `/tmp`.
- **Verification:**
  - On device, logcat shows the sidecar reaching `ready`, and the fixture command runs from the palette.
  - No `.brcode/ext` appears in the SAF folder.
  - Backgrounding for 60 s with no terminal open leaves the sidecar `ready` on return.
  - The receipt records the measured cold and warm time to `ready`. The 15 s timeout stays only if the cold start is under 7.5 s. Otherwise the timeout is raised to at least twice the cold start.

### U7. Languages, documents, diagnostics, output

- **Goal:** Extension features reach the editor and the panel.
- **Requirements:** R7, R20.
- **Dependencies:** U6.
- **Files:**
  - Sidecar: `src/sidecar/mainThread/documents.ts`, `languageFeatures.ts`, `diagnostics.ts`, `output.ts`, `commands.ts`
  - Host: `src/host/languageFeatures.ts`, `src/host/markers.ts`, `src/host/output.ts`
  - WebView: `scripts/copy-monaco.js`
  - Tests: `src/sidecar/__tests__/languageFeatures.test.ts`, `src/host/__tests__/languageFeatures.test.ts`
- **Approach:**
  1. Documents and editors are synced from the versioned `bufferText` stream, with a flush before each request (origin KTD9).
  2. Record `$register*Support` handles and score them with vendor `languageSelector.score`.
  3. Expose completion, hover and definition over NDJSON.
  4. Forward `$changeMany` diagnostics to markers.
  5. Output channels are tailed from their log files (KTD20).
  6. Monaco providers merge worker results with extension host results.
- **Test scenarios:**
  - Integration: a fixture completion provider for `plaintext` answers on a `.txt` document.
  - Integration: a completion right after typing `.` sees the `.` at the request's `versionId`.
  - Integration: fixture diagnostics arrive as `MarkerDTO` with the right line and severity.
  - Integration: a fixture `appendLine('hi')` shows `hi` in output channel X, using the shimmed layout.
  - A throwing provider returns empty within 2 s.
- **Verification:** On device, a fixture `.vsix` completes in a `.txt` file, and its diagnostics show in Problems.

### U8. Extensions lifecycle; delete the shim

- **Goal:** Install, persist, enable and disable real extensions.
- **Requirements:** R19, R21.
- **Dependencies:** U7.
- **Files:**
  - Host: `src/host/extensions.ts`, `src/host/vsix-unpack.js`, `src/host/snippets.ts`, `src/host/languageFeatures.ts`, `src/host/eh-bootstrap.js` (delete), `scripts/copy-eh-bootstrap.js` (repurposed to copy only `vsix-unpack.js`), `NativeBRCoreProcModule.kt` (`SCRIPTS` list)
  - Sidecar: `src/sidecar/extensions.ts`
  - UI: `src/ui/ExtensionsView.tsx` (extracted)
  - Tests: `src/host/__tests__/extensions.test.ts`, `src/sidecar/__tests__/extensions.test.ts`, `src/host/__tests__/snippets.test.ts`, `scripts/device-smoke.d/50-ext.sh` (new)
- **Approach:**
  1. Unpack into `filesDir/extensions` with Node.
  2. Add implicit activation events and NLS through the vendor helpers.
  3. Install with `$deltaExtensions`, with no restart. Disable and uninstall follow KTD27.
  4. Persist the registry and enablement.
  5. Load `contributes.snippets` from enabled manifests.
  6. Extensions view:
     - Install from VSIX through the document picker.
     - Enable, disable and uninstall per extension.
     - Progress and error banners.
  7. Delete the shim.
- **Test scenarios:**
  - An installed fixture `.vsix` lists as enabled and survives a re-boot.
  - Disabling the activated `*` fixture restarts the extension host, and its command is gone afterwards.
  - Disabling a never-activated extension removes it through `$deltaExtensions` with no restart.
  - A corrupt `.vsix` gives a typed error and leaves no partial dir.
  - `%displayName%` resolves through NLS.
  - Python snippets from an enabled extension complete in `.py` and vanish when it is disabled.
  - Uninstall removes the dir and the registry entry.
- **Verification:**
  - On device, installing a real Open VSX snippets `.vsix` from Downloads makes its snippets complete in `main.py`.
  - A real Open VSX extension with a `main` entry, and no native binaries or ripgrep dependency, activates on device. Its contributed command or provider works.
  - The receipt names both extensions.

### U8b. Marketplace (Open VSX)

- **Goal:** Find, inspect, install and update extensions from Open VSX inside BRcode, the way VSCodium, Cursor and Theia do.
- **Requirements:** R19, R21; revision 2026-10-18 (U8 hardening, T4 offline-first, T6 extension disclaimer).
- **Dependencies:** U8 (VSIX install, enable/disable, registry, install-time warning).
- **Files:**
  - Host: `src/host/marketplace.ts` (new: Open VSX client, sha256 check, update check), `src/host/extensions.ts` (install from a downloaded VSIX reuses the U8 path)
  - UI: `src/ui/ExtensionsView.tsx` (search, Installed tab), `src/ui/ExtensionDetail.tsx` (new: README, version, license, versions, Install/Update/Uninstall)
  - Tests: `src/host/__tests__/marketplace.test.ts`, `src/ui/__tests__/ExtensionsView.test.tsx`, `scripts/device-smoke.d/85-marketplace.sh` (new)
- **Approach:**
  1. Client for the public Open VSX API: search (`/api/-/search` with query, sort by relevance or downloads, paging), metadata (`/api/{namespace}/{name}`: icon, publisher, `verified`, version, license, download count, file links for README, VSIX and sha256), and versions.
  2. Install downloads the VSIX to app cache, checks it against the published sha256, then hands it to the U8 install path; a mismatch deletes the download and reports a typed error.
  3. The U8 install-time warning (extension has a `main`) and the TERMS.md section 4 disclaimer show before install; unverified publishers get an extra line.
  4. Network is consent-gated per T4: the first online use asks once; declined means the view shows the Installed tab only. No background traffic: the update check runs only when the view opens.
  5. README renders as markdown with remote images off by default (privacy; one tap loads them).
- **Defaults decided (2026-10-18, user away):** registry `https://open-vsx.org` with a settings override for self-hosted registries; sort by relevance; 20 results per page; no auto-update, only an Update button.
- **Test scenarios:**
  - Search maps an Open VSX response to rows with icon, name, publisher, downloads and the verified flag.
  - A detail response maps README, version, license and the versions list.
  - Install with a matching sha256 calls the U8 install path once.
  - Install with a mismatching sha256 deletes the download, installs nothing, and returns a typed error.
  - Offline or HTTP failure shows an error banner and leaves the Installed tab usable.
  - With consent not granted, no request is made.
  - An installed extension with a newer registry version shows Update; the same version shows nothing.
  - An extension with a `main` shows the warning before install; a snippets-only one does not.
- **Verification:**
  - On AVD brcode34, search "python snippets", open a result, see the README, install it, and its snippets complete in `main.py`.
  - The installed tab lists it; reopening the view offers no update for the same version.
  - Declining consent leaves search disabled and makes no network request (logcat shows none).
- **Commands the implementation needs (none requires approval):** `npm test`, `npm run typecheck`, `npm run lint`, `node scripts/build-eh.js --android`, `./gradlew :app:assembleDebug :app:testDebugUnitTest :app:lintDebug`, `bash scripts/device-smoke.sh --no-build`, `adb` and `curl` (read-only registry fetches), `git add`/`git commit`/`git push` of the feature branch. Not used: force push, push to main, `gh release`, `gh repo edit/delete`, `git clean`, `git reset`, `git stash drop`.

### U9. Node debugging via js-debug

- **Goal:** Breakpoint debugging of the active JS/TS file.
- **Requirements:** R22.
- **Dependencies:** U6.
- **Files:**
  - `scripts/fetch-js-debug.js` (new), `src/sidecar/dap.ts` (new), `src/host/debug.ts`, `src/ui/DebugView.tsx` (extracted), `NativeBRCoreProcModule.kt` (KTD25 extraction of `assets/js-debug`), `SessionService.kt` (debug holder)
  - Tests: `src/sidecar/__tests__/dap.test.ts`, `src/host/__tests__/debug.test.ts`, `scripts/device-smoke.d/60-debug.sh` (new)
- **Approach:** Follow origin U16 Approach 1–9. `runtimeExecutable` is `filesDir/bin/node`.
- **Execution note:** Prove it first with a desktop integration test against a real `node` debuggee.
- **Test scenarios:**
  - Integration: a breakpoint on line 3 stops with `line === 3` and a top-frame variable `u`.
  - Integration: continue runs to the exit.
  - A missing program gives a typed error and no stop.
  - A breakpoint toggle while running re-sends `setBreakpoints`.
  - Debug on `main.py` shows the unsupported-type message.
- **Verification:** On device, a breakpoint in `demo/src/index.ts` highlights the line and shows `u`, and Continue finishes with output in the panel.

### U10. Fakes removed, docs, receipts, TDD addendum

- **Goal:** Everything the repo claims is true.
- **Requirements:** R25, R32, R33.
- **Dependencies:** U1–U9.
- **Files:**
  - Code: `src/host/testing.ts`, `src/host/webview.ts` and their tests
  - Docs: `docs/plans/BRcode_e2e/progress.md`, `docs/plans/BRcode_e2e/master-plan.md`, `docs/ARCHITECTURE.md`, `docs/TDD-ADDENDUM-2026.md` (new), `README.md`, `CLAUDE.md`, `copilot-instructions.md`
  - `scripts/device-smoke.sh`
- **Approach:**
  1. Remove the label-based test heuristic and the local-queue webview `postMessage`. Both report "not yet supported".
  2. Rewrite `progress.md` with per-gate receipts: date, AVD, result, and screenshot and logcat paths. Mark G-WV and G-TEST deferred.
  3. Update the master-plan ceilings to what actually shipped.
  4. Update README, ARCHITECTURE, CLAUDE.md and copilot-instructions. Drop the Expo and `src/services` guidance.
  5. Write the TDD addendum per R33:
     - The two runtimes.
     - W^X, the SAF mirror, phantom processes and 16 KB pages.
     - Bundle-time injection instead of patch-package.
     - The vendor bump cadence, gated by the extension host handshake test.
     - The distribution channel.
     - Third-party licenses.
     - An extension threat model.
     - What this means for iOS.
  6. The full smoke run executes every `device-smoke.d` step.
- **Test scenarios:**
  - Testing reports unavailable, with no fake pass or fail.
  - Webview `postMessage` without a sidecar route does not report success.
- **Verification:**
  - Every `done` gate in `progress.md` has a dated emulator receipt.
  - The full `device-smoke.sh` passes on `brcode34`.

---

## System-Wide Impact

- **APK size:** grows by git (about 4 MB per ABI), the extension host bundle (about 7–9 MB) and js-debug (about 10 MB). Watch it per phase.
- **Processes:** the sidecar, the extension host, the debuggee, the shell and git all count toward Android 12+ phantom limits. `SessionService` covers them through the KTD24 holders.
- **Licenses:** git GPLv2 (source offer), Termux `termux.c` Apache-2.0, js-debug MIT, and the vendor runtime modules MIT. All go in NOTICE.
- **CI:** needs `GITHUB_TOKEN` for the git fetch. The quality job stays on Node 22 and skips the sidecar integration tests explicitly. The Android job runs on Node 24, builds the extension host, and runs `npx jest src/sidecar`, which is the vendor-bump handshake gate (U6 step 6).

## Risks & Dependencies

| Risk | Mitigation |
|---|---|
| The platform preload misses a code path that reads `os.platform()` | U6 also overrides `os.platform`. The handshake test asserts both. |
| Vendor `npm ci` time, size and native build deps in CI | apt-install `libkrb5-dev libxkbfile-dev`. Install root, `build/` and `remote/`. Cache all three `node_modules` dirs by lockfile. |
| The 15 s extension host timeout is too short on a real device | U6 measures the cold start and adjusts the timeout from that number. |
| js-debug bootloader under the `filesDir/bin` symlink | Desktop integration first. On device, pass `runtimeExecutable` explicitly. |
| Phantom-process kills on real devices with aggressive OEMs | SessionService is in place. Document the limit in the addendum. |
| The cross-model reviewer CLI is incompatible | The in-process adversarial fallback runs at each phase review. |

---

## Verification Contract

| Gate | Command / action | Applies to |
|---|---|---|
| Types | `npm run typecheck` | every unit |
| Tests | `npm test` (Jest). The `src/sidecar/__tests__` integration tests run where the extension host is built: locally after `build-eh`, and in the CI Android job | every unit |
| Lint | `npm run lint` | every unit |
| Build | `cd android && ./gradlew :app:assembleDebug :app:testDebugUnitTest` with `JAVA_HOME=/opt/homebrew/opt/openjdk@17` | units touching native, assets or deps |
| Device | `scripts/device-smoke.sh` on AVD `brcode34` plus the unit's `device-smoke.d` step, with screenshots and logcat under `build/device-smoke/` | every unit |
| Phase review | `ce-code-review` at the end of phases B, C and D and at the end, with findings fixed | phase boundaries |

## Definition of Done

- Every unit's Verification passes on `brcode34`, and each phase review's findings are fixed or recorded as residual.
- One emulator session completes the full journey: open folder, IntelliSense, terminal command, Run, commit, debug stop, and installing a snippets `.vsix` plus a code extension that activates. `progress.md` records it with a dated receipt.
- No fake implementations remain: the extension host shim, the debug fixture, the testing heuristic and the webview queue are gone or report "not yet supported".
- Docs and the TDD addendum match the shipped system. The PDF is unchanged.
- Every commit and PR body is free of attribution. Every unit is pushed to `feat/android-runtime-ide`. Nothing is merged.
- Dead-end and experimental code is removed. New files carry the BSL header.
