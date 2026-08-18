---
title: "Git SCM view"
type: feat
date: 2026-08-17
origin: docs/plans/BRcode_e2e/master-plan.md
artifact_readiness: high-level
wave: 6
plan_id: SCM/01-git
---

# Git SCM view

## Goal

A commuting developer opens a folder whose `posixRoot` is a git repo (or runs init), edits a file, and sees that change in the portrait SCM activity with branch, ahead/behind, and a typed error if `git` is missing — without a laptop, and without a second git protocol. Additive on the current RN 0.87 host: Monaco save still writes through C-FILE; the SCM drawer is a new consumer of Host DTOs.

## Authority

`docs/plans/BRcode_e2e/master-plan.md`. Do not invent wire formats. Reuse `vendor/vscode` services via InstantiationService injection. UI must not import `vs/*`.

## Depends on

- `Core/06-extension-host.md` Done (`G-EH`). The built-in git extension runs in the Node sidecar.
- `Native/02-saf-posix-mirror.md` Done (`G-MIRROR`). Git cwd is always `posixRoot`.
- `Native/03-pty.md` then `Terminal/01-integrated-terminal.md` Done (`G-PTY`). `git` is on PATH in the sidecar / PTY environment.
- `UI/01-portrait-workbench.md` Done (`G-LAYOUT`). `ActivityId` includes `"scm"`.
- `UI/03-activity-sidebar.md` Done. SCM list renders in the sidebar drawer.
- `Core/02-uri-workspace.md` (`G-URI`), `Core/04-commands-context.md` (`G-CMD`), `Native/01-jsi-surface.md` (`G-JSI`).
- Contracts consumed: `C-EH`, `C-URI`, `C-MIRROR`, `C-TERM`, `C-CMD`, `C-FILE`, `C-UI-LAYOUT`, `C-NATIVE` (`NativeBRCoreProc.which` / `execFile` as Host health check only — EH still shells out to `git`).

## Inputs

- `C-URI` `WorkspaceIdentity.posixRoot` — git working tree / cwd. `folders[0].uri` is display-only; never pass a `brcode-saf:` URI to `git`.
- `C-EH` `ExtHostStatusDTO.state === "ready"`; `ExtHostStartDTO.posixRoot` and sidecar `execPath`. Git activation is the vscode git extension, not a Host rewrite.
- `C-TERM` environment: `PtySpawnDTO.cwd` and `env` share the same PATH that must resolve `git`.
- `C-FILE` `FileEntryDTO.uri` after save — the path that must appear in `ScmChangeDTO.uri`.
- `C-CMD` `executeCommand` for git actions (`git.refresh`, stage, commit, and init as contributed ids). No parallel command table.
- `C-NATIVE` `NativeBRCoreProc.which("git")` — optional Host probe; absence must surface as `ScmStateDTO.error`, not a crash.
- `C-UI-LAYOUT` `LayoutDTO.activeActivity === "scm"` — when to show the SCM sidebar.

## Outputs

Produces **`C-SCM`**. Downstream UI and status bar may depend only on:

```
ScmChangeDTO { uri, status }   // status: "M"|"A"|"D"|"U"|"?"|"C"|"R"
ScmStateDTO { branch, ahead, behind, changes, error? }
```

Do not add commit, remotes, or diff DTOs. Stage/commit/diff open via `C-CMD` and existing editor/file APIs. `contrib/scm` / `contrib/git` stay inside Core; the Host publishes `ScmStateDTO` only.

## Vendor sources

- `vendor/vscode/extensions/git/` — real git binary via the built-in extension (`git.ts`, `commands.ts`). Depends on `vendor/vscode/extensions/git-base/`.
- `vendor/vscode/src/vs/workbench/contrib/scm/common/scm.ts` — `ISCMService` (VIEWLET_ID `workbench.view.scm`).
- `vendor/vscode/src/vs/workbench/contrib/git/` — `IGitService` registration (`browser/git.contributions.ts`).
- `vendor/vscode/src/vs/workbench/contrib/timeline/` and `contrib/localHistory/` — same activity if cheap; no new Host fields.
- `vendor/vscode/src/vs/workbench/api/browser/mainThreadGitExtensionService.ts`

Inject Android cwd/`PATH` at InstantiationService boot. Do not fork these files. A `patches/*.patch` is allowed only if a constructor is sealed — name the file and why.

## Acceptance criteria

1. **Given** a folder open with `posixRoot` a git work tree, **When** A1 edits and saves a tracked file, **Then** `ScmStateDTO.changes` contains that `uri` with status `"M"` (or `"?"` if untracked).
2. **Given** `posixRoot` is not a repo, **When** A1 runs git init via `C-CMD`, **Then** `ScmStateDTO.branch` is non-null and a later edit appears in `changes`.
3. **Given** portrait, burger/activity `"scm"`, **When** A1 opens SCM, **Then** the sidebar lists `changes` with 44 dp rows; the editor stays full width when the drawer is closed.
4. **Given** no `git` on sidecar PATH, **When** SCM loads, **Then** `ScmStateDTO.error` is set, `changes` is empty, and the app does not crash (failure path).
5. **Given** a dirty Monaco buffer, **When** A1 views SCM, **Then** C-FILE save and last-folder resume still work; git never writes outside `posixRoot`.

## Examples of done

- UI: portrait emulator, activity **scm** selected; sidebar shows branch name and one modified file; status bar can show `ScmStateDTO.branch`.
- API: after save, Host emits `ScmStateDTO` like `{ "branch": "main", "ahead": 0, "behind": 0, "changes": [{ "uri": "file:///…/posixRoot/foo.ts", "status": "M" }] }`.
- Native: `which git` succeeds in the sidecar env; `git -C "$posixRoot" status` agrees with `changes`. If missing, log + `error` string, no process.

## Definition of done

- [ ] Acceptance criteria pass
- [ ] Published outputs match `C-SCM` (no silent field rename)
- [ ] Jest or emulator signal named in **Measurement**
- [ ] README/ARCHITECTURE one-line update only if a user-visible capability shipped
- [ ] `vendor/vscode` unchanged except via `patches/`

## Measurement

| Gate ID | Signal | Passes when |
| --- | --- | --- |
| G-SCM | Emulator API 34+: init or open repo under `posixRoot`; edit+save; SCM view | `ScmStateDTO.changes` lists the file; `git status` agrees |
| G-SCM | Jest: Host maps `ISCMService` resources → `ScmStateDTO` | Fixture repo yields one `ScmChangeDTO`; missing git sets `error` |

## Integration gate (what the next plan may assume)

- `C-SCM` is the only UI-facing git wire. `ActivityId` `"scm"` shows `ScmStateDTO`.
- Git cwd is `posixRoot`. Child-of-tree checks stay. `git` is the real binary (D5).
- Stage/commit remain `C-CMD` wrappers around `extensions/git`. Wave 7+ must not invent a second SCM protocol.
- Timeline / localHistory may be incomplete; `ScmStateDTO` is sufficient for G-SCM.

## Out of scope

Merge / multi-diff (`Wave 9`). GitHub PRs, clone-from-URL UX, credential helpers beyond vscode git askpass. Marketplace (`Extensions/01`). Debug (`Debug/01-debug-session.md`). SSH remotes (D7, out). Settings Sync (Wave 10).

## Stop if

Stack change (Expo, Flutter, embedding the desktop workbench DOM), or editing `vendor/vscode` in-tree instead of injection/`patches/`. Stop if someone reimplements git in TypeScript/Kotlin, or runs `git` against `brcode-saf:` / SAF URIs instead of `posixRoot`.
