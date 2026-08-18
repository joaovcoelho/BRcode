---
title: "Tasks from tasks.json"
type: feat
date: 2026-08-17
origin: docs/plans/BRcode_e2e/master-plan.md
artifact_readiness: high-level
wave: 8
plan_id: Automation/01-tasks
---

# Tasks from tasks.json

## Goal

A commuting developer opens a folder whose `posixRoot` contains `.vscode/tasks.json`, picks a task from the portrait palette (or a panel action), and sees that task run in the integrated terminal. The engine is VS Code `contrib/tasks`. Execution is C-TERM. Additive on the RN 0.87 host.

## Authority

`docs/plans/BRcode_e2e/master-plan.md`. Do not invent wire formats. Reuse `vendor/vscode` services via InstantiationService injection. UI must not import `vs/*`.

## Depends on

- `Core/01-host-kernel.md` (G-HOST-BOOT)
- `Core/04-commands-context.md` (G-CMD)
- `Core/05-configuration-storage.md` (G-CFG)
- `Core/06-extension-host.md` (G-EH)
- `Native/03-pty.md` then `Terminal/01-integrated-terminal.md` (G-PTY)
- `UI/04-panel.md` (panel is the output surface)
- Contracts consumed: `C-HOST`, `C-URI`, `C-CMD`, `C-CFG`, `C-EH`, `C-TERM`

## Inputs

**C-URI** — `WorkspaceIdentity.posixRoot` is the workspace folder. Tasks contrib reads `.vscode/tasks.json` from that folder (VS Code path, not a BRcode-invented file).

**C-TERM** — `PtySpawnDTO { cwd, cols, rows, env, shell }` and `TerminalSessionDTO { id, title, cwd }`. Shell / process tasks spawn through this PTY, cwd = `posixRoot` (or a subdir the task names). `PtyEvent` data is what the panel already shows.

**C-EH** — `ExtHostStatusDTO.state === "ready"`. Fill `MainThreadTask` (existing `extHost.protocol.ts` customer). Unimplemented customers stay typed `NotImplemented`; this plan owns the task customer.

**C-CMD** — `executeCommand` / `listCommands`. Palette is a view over commands. Register the usual task commands (`workbench.action.tasks.runTask` and kin) on C-CMD. No second command table.

**C-CFG** — `getConfiguration` for task settings the contrib already defines. Do not add keys.

## Outputs

**Produces C-TASK.** Host API the UI may see:

```
TaskDTO { id: string, label: string, type: string, source: string }
```

Map from `ITaskService` (workspace `tasks.json` + extension providers) onto `TaskDTO` only. Do not publish VS Code `ITaskDTO` / `shared/tasks.ts` to `src/ui`.

Gate **G-TASK**: run a `tasks.json` echo task; output appears in the panel.

This plan does not extend C-TERM, C-EH, or C-CMD.

## Vendor sources

Wrap, do not fork:

- `vendor/vscode/src/vs/workbench/contrib/tasks/common/taskService.ts` (`ITaskService`)
- `vendor/vscode/src/vs/workbench/contrib/tasks/common/taskConfiguration.ts`
- `vendor/vscode/src/vs/workbench/contrib/tasks/common/jsonSchema_v2.ts`
- `vendor/vscode/src/vs/workbench/contrib/tasks/common/tasks.ts`
- `vendor/vscode/src/vs/workbench/contrib/tasks/browser/task.contribution.ts`
- `vendor/vscode/src/vs/workbench/contrib/tasks/browser/terminalTaskSystem.ts` (must use C-TERM, not Electron)
- `vendor/vscode/src/vs/workbench/api/browser/mainThreadTask.ts`
- `vendor/vscode/src/vs/workbench/api/common/extHostTask.ts`

Injection: Android `ITaskService` / task system on InstantiationService. A `patches/*.patch` only if a constructor is sealed; name the file and why. Do not embed the desktop tasks view DOM.

## Acceptance criteria

1. **Given** a folder whose `posixRoot` has `.vscode/tasks.json` with a shell task `echo hi`, **When** A1 runs it from the portrait palette, **Then** a C-TERM session in the panel prints `hi` (not the Wave 0 `sh -c` probe).
2. **Given** G-EH is ready and a fixture extension contributes a task, **When** A1 lists tasks, **Then** that task appears as `TaskDTO` with `source` identifying the extension, and running it still uses C-TERM.
3. **Given** no `.vscode/tasks.json` and no contributed tasks, **When** A1 invokes Run Task, **Then** the UI says there are no tasks; the app does not crash.
4. **Given** malformed `tasks.json`, **When** A1 opens the folder or Run Task, **Then** a readable error is shown and no PTY is left orphaned.
5. **Given** portrait 360–430 dp, **When** A1 runs a task one-handed, **Then** hit targets are ≥ 44 dp; editor stays full width while the burger is closed; panel is the bottom sheet from `UI/04-panel.md`.

## Examples of done

- **UI:** Palette → Run Task → label `echo`. Panel terminal shows `hi`. Status / session title is the task label. Landscape is the same parts, not a second UI.
- **API:** Host lists `{ "id": "<stable>", "label": "echo", "type": "shell", "source": "workspace" }`. `executeCommand("workbench.action.tasks.runTask", …)` returns without inventing extra fields.
- **Native:** One C-TERM process under `posixRoot`; `PtyEvent` `data` contains `hi`; exit code follows the echo. Log: task system used the injected terminal task system, not `NativeBRCoreFS` `sh -c`.

## Definition of done

- [ ] Acceptance criteria pass
- [ ] Published outputs match C-TASK (`TaskDTO` fields only; no silent rename)
- [ ] Jest or emulator signal named in **Measurement**
- [ ] README/ARCHITECTURE one-line update only if a user-visible capability shipped
- [ ] `vendor/vscode` unchanged except via `patches/`

## Measurement

| Gate ID | Signal | Passes when |
| --- | --- | --- |
| G-TASK | Jest: parse fixture `.vscode/tasks.json` → `TaskDTO` | `label`/`type`/`source` match the file; no extra fields required |
| G-TASK | Emulator API 34+: Run Task on echo | Panel shows `hi`; PTY is C-TERM (G-PTY still true) |

Regression: open folder, edit, save, resume last folder, palette dismiss (scrim / Escape / back).

## Integration gate (what the next plan may assume)

- `ITaskService` is registered; workspace `.vscode/tasks.json` (schema v2) is the workspace source.
- UI lists/runs tasks only as `TaskDTO` + C-CMD.
- Task processes are C-TERM sessions in the panel. No second spawn path.
- `MainThreadTask` is implemented; extension-provided tasks work when G-EH is ready.
- Problem matchers may be incomplete; G-TASK does not require them.

## Out of scope

- Test explorer (`Automation/02-testing.md`)
- Settings / themes UI (`Preferences/01-settings-themes.md`)
- npm/gulp auto-detect beyond what tasks contrib already does for G-TASK
- Compound tasks, background watchers, and full problem-matcher UX (later; no new DTO)
- Remote / SSH tasks (out of product; D7)
- Notebooks, chat, iOS

## Stop if

Stack change (Expo, Flutter, embedding `workbench.desktop.main` / desktop tasks DOM), running EH on Hermes, `MANAGE_EXTERNAL_STORAGE` as the file model, or editing `vendor/vscode` in-tree instead of injection/`patches/`.
