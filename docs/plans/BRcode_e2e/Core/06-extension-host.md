---
title: "Extension Host sidecar"
type: feat
date: 2026-08-17
origin: docs/plans/BRcode_e2e/master-plan.md
artifact_readiness: high-level
wave: 4
plan_id: Core/06-extension-host
---

# Extension Host sidecar

## Goal

On a portrait Android phone, a **Node** sidecar (not Hermes) starts, completes VS Code’s existing RPC handshake, and reaches **C-EH** `ExtHostStatusDTO.state === "ready"`. A no-op built-in extension activates. Language/debug/install UI wait for later waves; unimplemented `MainThread*` customers reject typed `NotImplemented`.

## Authority

`docs/plans/BRcode_e2e/master-plan.md`. Do not invent wire formats. Reuse `vendor/vscode` services via InstantiationService injection. UI must not import `vs/*`. Decision **D1**: Node sidecar, not Hermes (`child_process`).

## Depends on

- Wave 1 exit: **G-HOST-BOOT**, **G-URI**, **G-FILE**, **G-CMD**, **G-CFG**, **G-JSI**.
- Wave 2–3: **G-MIRROR** (`Native/02`) so `posixRoot` is a real cwd; workbench/search not required to spawn EH.
- Consumes **C-HOST**, **C-URI** (`posixRoot`), **C-FILE**, **C-CMD**, **C-CFG**, **C-MIRROR**, **C-NATIVE** (`execPath` for the node binary).

## Inputs

**C-EH** start/status (registry only):

```
ExtHostStartDTO { posixRoot, execPath, quality: "stable", extensionsDir }
ExtHostState = "stopped" | "starting" | "ready" | "crashed"
ExtHostStatusDTO { state, protocol: "vscode-ext-host", pid?, lastError? }
```

`extensionsDir` is `file://` … `/.brcode/ext` under `posixRoot`. `quality` is `"stable"`. Transport is **existing** RPC — do not add a second protocol.

Internal init already defined by vendor `IExtensionHostInitData` in `extensionHostProtocol.ts`. Map Host DTOs onto that; do not invent sibling wire fields.

## Outputs

Produces **C-EH**. Hermes main thread owns `MainThread*` customers from `extHost.protocol.ts`. Wave 4 fills handshake + activation (extension service, console, commands/config/documents stubs as required for a no-op activate). Every other named customer **rejects with typed `NotImplemented`** so extensions fail clearly. Feature waves own filling: files (`MainThreadFileSystem` → **C-FILE**), window, diagnostics, terminals, debug, webview, etc.

Host API for UI: start/stop + `ExtHostStatusDTO`. UI does not import `vs/*` or speak RPC.

## Vendor sources

Reuse; inject Android process spawn; **never** polyfill Node on Hermes:

- `vendor/vscode/src/vs/workbench/services/extensions/common/rpcProtocol.ts`
- `vendor/vscode/src/vs/workbench/api/common/extHost.protocol.ts`
- `vendor/vscode/src/vs/workbench/services/extensions/common/extensionHostProtocol.ts`
- `vendor/vscode/src/vs/workbench/services/extensions/common/proxyIdentifier.ts`
- `vendor/vscode/src/vs/workbench/services/extensions/common/extHostCustomers.ts`
- `vendor/vscode/src/vs/workbench/services/extensions/common/abstractExtensionService.ts`
- `vendor/vscode/src/vs/workbench/services/extensions/common/extensionHostManager.ts`
- `vendor/vscode/src/vs/workbench/services/extensions/common/extensions.ts` (`IExtensionService`, `IExtensionHost`)
- `vendor/vscode/src/vs/workbench/api/node/extensionHostProcess.ts` (sidecar entry)
- `vendor/vscode/src/vs/workbench/api/node/extHostExtensionService.ts`
- `vendor/vscode/src/vs/workbench/api/common/extHost.api.impl.ts`
- `vendor/vscode/src/vs/workbench/api/browser/extensionHost.contribution.ts`
- `vendor/vscode/src/vs/workbench/api/browser/mainThreadExtensionService.ts`
- `vendor/vscode/src/vs/workbench/api/browser/mainThreadCommands.ts`
- `vendor/vscode/src/vs/workbench/api/browser/mainThreadFileSystem.ts`
- `vendor/vscode/src/vs/platform/extensions/common/`
- `vendor/vscode/src/vs/base/parts/ipc/` (existing IPC; stdio or local socket — no new framing)

## Acceptance criteria

1. **Given** an open folder with `posixRoot`, **when** Host starts EH with `ExtHostStartDTO`, **then** a Node process runs (`pid` set), `protocol` is `"vscode-ext-host"`, state becomes `"ready"` (not Hermes).
2. **Given** ready, **when** a no-op built-in extension is present under `extensionsDir`, **then** it activates (log / `IExtensionService`).
3. **Given** an extension calling an unimplemented `MainThread*` method, **when** RPC arrives, **then** the customer rejects typed `NotImplemented` (`lastError` may surface; process need not crash).
4. **Given** sidecar crash, **when** the Node process exits, **then** state is `"crashed"` and UI chrome (portrait editor) stays up.
5. **Given** no Node `execPath`, **when** start is attempted, **then** state stays `"stopped"` / fails closed with `lastError`; no Hermes fallback.

## Examples of done

- **UI:** Portrait editor unchanged; no extension activity view yet (`Extensions/01`). Status may show EH ready in the existing status bar only if cheap.
- **API:** `ExtHostStatusDTO` `{ "state": "ready", "protocol": "vscode-ext-host", "pid": <n> }`.
- **Native:** `ps` shows a `node` sidecar; log: RPC handshake complete + no-op activate.

## Definition of done

- [ ] Acceptance criteria pass
- [ ] Published outputs match **C-EH** (no second protocol)
- [ ] Jest or emulator signal named in **Measurement**
- [ ] README/ARCHITECTURE one-line update only if a user-visible capability shipped
- [ ] `vendor/vscode` unchanged except via `patches/`

## Measurement

| Gate ID | Signal | Passes when |
| --- | --- | --- |
| G-EH | Emulator sidecar + RPC log; Jest handshake mock if process-less | Sidecar starts; RPC handshake completes; `state === "ready"`; no-op built-in activates |

## Integration gate (what the next plan may assume)

- EH is a Node sidecar on VS Code RPC. `Languages/*`, `Debug/01`, `Extensions/*`, `Webview/01`, `Automation/*` fill `MainThread*` customers; they do not start a second host.
- `workspace.fs` will go `MainThreadFileSystem` → **C-FILE**. Commands → **C-CMD**.
- Unimplemented customers stay `NotImplemented` until their wave.

## Out of scope

LSP feature UI (`Languages/01`). Diagnostics (`Languages/02`). Debug (`Debug/01`). Marketplace / `.vsix` install (`Extensions/01`). `contributes` (`Extensions/02`). Webview (`Webview/01`). PTY (`Native/03`). Chat/MCP (Wave 10). Running EH inside Hermes.

## Stop if

Expo/Flutter; embedding `workbench.desktop.main` as UI; editing `vendor/vscode` in-tree; running EH on Hermes by polyfilling Node; inventing a second RPC; UI importing `vs/*`.
