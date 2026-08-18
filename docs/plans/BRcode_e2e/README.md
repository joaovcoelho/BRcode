# BRcode E2E plans

Full-IDE dispatch tree. **Read `master-plan.md` first.** Track gate status in [`progress.md`](./progress.md).

| Path | Role |
| --- | --- |
| `master-plan.md` | Product intent, architecture, **frozen contracts**, wave order |
| `_plan-template.md` | Shape of every leaf |
| `Core/` … `Release/` | One leaf = one agent run |

## How to run a leaf

1. Confirm the leaf's wave and **Depends on** gates in the master plan.
2. Execute only that leaf. Do not invent DTOs; use the contract IDs.
3. Prove the leaf's Measurement gate.
4. Leave `vendor/vscode` untouched except via `patches/`.

## Wave cheat sheet

0 shipped · 1 host kernel · 2 mirror + portrait chrome · 3 workspace · 4 extension host · 5 languages + PTY · 6 git + debug · 7 extensions + webview · 8 tasks/settings/release · 9+ notebooks/AI deferred

## Leaf index

| Wave | Plan |
| --- | --- |
| 1 | `Core/01-host-kernel.md` |
| 1 | `Core/02-uri-workspace.md` |
| 1 | `Core/03-file-service.md` |
| 1 | `Core/04-commands-context.md` |
| 1 | `Core/05-configuration-storage.md` |
| 1 | `Native/01-jsi-surface.md` |
| 2 | `Native/02-saf-posix-mirror.md` |
| 2 | `UI/01-portrait-workbench.md` |
| 2 | `UI/02-editor-surface.md` |
| 2 | `UI/03-activity-sidebar.md` |
| 2 | `UI/04-panel.md` |
| 2 | `UI/05-overlays.md` |
| 3 | `Workspace/01-explorer-editors.md` |
| 3 | `Workspace/02-working-copy.md` |
| 3 | `Workspace/03-search.md` |
| 4 | `Core/06-extension-host.md` |
| 5 | `Native/03-pty.md` |
| 5 | `Terminal/01-integrated-terminal.md` |
| 5 | `Languages/01-language-features.md` |
| 5 | `Languages/02-diagnostics-output.md` |
| 6 | `SCM/01-git.md` |
| 6 | `Debug/01-debug-session.md` |
| 7 | `Extensions/01-management.md` |
| 7 | `Extensions/02-contributes.md` |
| 7 | `Webview/01-webview-custom-editor.md` |
| 8 | `Automation/01-tasks.md` |
| 8 | `Automation/02-testing.md` |
| 8 | `Preferences/01-settings-themes.md` |
| 8 | `Release/01-vendor-and-privacy.md` |
