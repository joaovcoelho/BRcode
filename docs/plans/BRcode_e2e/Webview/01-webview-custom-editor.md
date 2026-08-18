---
title: "Webview and custom editor host"
type: feat
date: 2026-08-17
origin: docs/plans/BRcode_e2e/master-plan.md
artifact_readiness: high-level
wave: 7
plan_id: Webview/01-webview-custom-editor
---

# Webview and custom editor host

## Goal

A commuting developer can run a fixture extension that opens a **second** Android WebView (not Monaco): a webview panel renders rewritten local HTML and `postMessage` round-trips; a contributed custom editor can open a matching file the same way. No arbitrary internet without a user gesture. Additive on the RN 0.87 host: Monaco remains the text editor.

## Authority

`docs/plans/BRcode_e2e/master-plan.md`. Do not invent wire formats. Reuse `vendor/vscode` services via InstantiationService injection. UI must not import `vs/*`.

## Depends on

- `Core/06-extension-host.md` Done (`G-EH`). `MainThreadWebviews*` were `NotImplemented`; this plan fills them.
- `UI/02-editor-surface.md` Done (`G-EDITOR`). Monaco is WebView **#1**; this plan must not overload that instance or change `C-EDITOR` messages.
- `Workspace/01-explorer-editors.md` Done. Custom editors occupy an editor tab/group via existing workspace identity, not a new tab DTO.
- `UI/01-portrait-workbench.md` Done (`G-LAYOUT`). Panel / editor parts already exist.
- `Native/02-saf-posix-mirror.md` Done (`G-MIRROR`). Webview local roots resolve under `posixRoot` / extension `location`.
- Contracts consumed: `C-EH`, `C-EXT` (`ExtensionDTO.location` for local assets), `C-URI`, `C-FILE` (custom editor resource), `C-EDITOR` (do not extend), `C-CMD` (`vscode.open` / custom editor commands).

Runs **in parallel** with `Extensions/01-management.md` and `Extensions/02-contributes.md`. Fixture may be a vsix from 01; `contributes.customEditors` is a vscode kind 02 must not invent — this leaf is the host.

## Inputs

- `C-EH` `ExtHostStatusDTO.state === "ready"`. RPC: existing `extHostWebview*` / `mainThreadWebview*` / `extHostCustomEditors` — no second protocol.
- `C-EXT` `ExtensionDTO.location` (`file://`) — HTML and scripts load from the unpacked extension, rewritten to local origins.
- `C-URI` `posixRoot`; custom editor `uri` is a workspace file (`file:` or Host-canonical). Child-of-tree stays.
- `C-FILE` `read`/`write` for custom text/non-text resources the custom editor asks the Host to persist through vscode custom editor APIs (still C-FILE, not a new blob DTO).
- `C-CMD` to open a custom editor or webview panel from the palette.
- User gesture (tap) is required before any non-local network. Default load is `file://` or `https://localhost` with an asset interceptor.

## Outputs

Produces **`C-WV`**. Downstream plans may depend only on:

```
WebviewDTO { id, title, html }   // html already rewritten to local origins
```

`postMessage` round-trip is the existing vscode webview messaging on EH RPC, not a new Host DTO. Custom editors reuse `WebviewDTO` plus C-FILE resource identity. Do not add origin, CSP, or message-payload types to the Host API.

## Vendor sources

- `vendor/vscode/src/vs/workbench/contrib/webview/common/webview.ts`
- `vendor/vscode/src/vs/workbench/contrib/webview/browser/webview.ts`, `webviewService.ts`, `resourceLoading.ts`
- `vendor/vscode/src/vs/workbench/contrib/webviewPanel/browser/` — `webviewPanel.contribution.ts`, `webviewEditor.ts`
- `vendor/vscode/src/vs/workbench/contrib/webviewView/browser/webviewViewService.ts`
- `vendor/vscode/src/vs/workbench/contrib/customEditor/common/customEditor.ts`, `extensionPoint.ts`
- `vendor/vscode/src/vs/workbench/contrib/customEditor/browser/customEditors.ts`
- `vendor/vscode/src/vs/workbench/api/browser/mainThreadWebviews.ts`, `mainThreadWebviewPanels.ts`, `mainThreadWebviewViews.ts`, `mainThreadWebviewManager.ts`
- `vendor/vscode/src/vs/workbench/api/common/extHostWebview.ts`, `extHostWebviewPanels.ts`, `extHostCustomEditors.ts`

RN hosts a second Chromium WebView. Do not embed `workbench.html`. Inject; patch only if a constructor is sealed.

## Acceptance criteria

1. **Given** EH ready and a fixture extension, **When** it opens a webview panel, **Then** a second WebView shows `WebviewDTO.html` (local origin) and `postMessage` round-trips (G-WV).
2. **Given** `contributes.customEditors` for a fixture file type, **When** A1 opens that file, **Then** the custom editor WebView loads instead of Monaco; save still goes through C-FILE when the extension persists.
3. **Given** portrait, **When** a webview/custom editor is focused, **Then** it is usable one-handed; Monaco protocol v2 is unchanged; closing the tab disposes `WebviewDTO.id`.
4. **Given** HTML that references a remote `https://` (non-localhost) resource, **When** it loads without a tap, **Then** that request is blocked; a user gesture may open via existing opener / `openExternal` (failure path / fail closed).
5. **Given** a webview open, **When** A1 edits another text tab, **Then** C-EDITOR load/save/IME and last-folder resume still work.

## Examples of done

- UI: two WebViews in process — Monaco on a `.ts` tab, fixture panel/custom editor on another; portrait, no desktop workbench DOM.
- API: `{ "id": "wv1", "title": "Fixture", "html": "<!doctype html>…" }` with rewritten local URLs; EH `postMessage` echo returns to the extension.
- Native: interceptor serves extension files from `ExtensionDTO.location`; net log shows no unsolicited third-party requests.

## Definition of done

- [ ] Acceptance criteria pass
- [ ] Published outputs match `C-WV` (no silent field rename)
- [ ] Jest or emulator signal named in **Measurement**
- [ ] README/ARCHITECTURE one-line update only if a user-visible capability shipped
- [ ] `vendor/vscode` unchanged except via `patches/`

## Measurement

| Gate ID | Signal | Passes when |
| --- | --- | --- |
| G-WV | Emulator API 34+: fixture extension opens a webview panel | HTML renders; `postMessage` round-trips |
| G-WV | Jest or emulator: custom editor + blocked remote | Matching file opens in the second WebView; unsolicited net is denied |

## Integration gate (what the next plan may assume)

- WebView **#2** exists. `C-WV` is the Host snapshot (`id`, `title`, `html`). Messaging stays EH RPC.
- Monaco / `C-EDITOR` unchanged. Custom editors do not steal UTF-8 text files unless `contributes.customEditors` matches.
- No arbitrary internet without gesture. Asset interceptor is local-only by default (`file://` or `https://localhost`).
- Wave 8 tasks/testing must not spin extra WebViews for output; notebooks (Wave 9) may add renderers later using this host.

## Out of scope

Arbitrary browsing, remote resource loading as default. Notebook / interactive / Markdown preview as a product (Wave 9 / existing markdown contrib unless already a custom editor). Chat webviews (Wave 10). Overlaying Monaco in this second view. Marketplace (`Extensions/01`). New contribute kinds (`Extensions/02`).

## Stop if

Stack change (Expo, Flutter, embedding the desktop workbench DOM), or editing `vendor/vscode` in-tree instead of injection/`patches/`. Stop if webview HTML is loaded from the open internet by default, if Monaco is reused as the extension webview, or if a second messaging protocol is invented beside vscode webview RPC / `C-WV`.
