/*
 * Copyright (c) 2026 João Vitor Coelho
 * Licensed under the Business Source License 1.1 (BSL 1.1).
 * See LICENSE file in the project root for details.
 */

import {getServices} from '../core';
import {contributeCommand} from '../core/commands';
import {getPublishedIdentity} from '../core/workspace';
import {
  IExtHostService,
  type ExtHostSpawnAdapter,
  type ExtHostStartDTO,
  type ExtHostState,
  type ExtHostStatusDTO,
  type SidecarHooks,
} from '../core/extHost';
import {openExternal} from './app';
import {authConsent, authContinue, authDeviceCode} from './auth';
import {clipboardRead, clipboardWrite} from './clipboard';
import {isUserSettingsUri, storageGet, storageSet} from './configuration';
import {receiveExtensionThemes} from './extensionThemes';
import {getBuildOverrides} from './glibcBuilds';
import {handleWebviewEvent, resetExtWebviews} from './extWebviews';
import {handleTreeViewEvent, resetTreeViews} from './extTreeViews';
import {setMarkers} from './markers';
import {appendOutput} from './output';
import {onTextSearchMessage} from './search';
import {secretDelete, secretGet, secretKeys, secretSet} from './secrets';
import {clearProgress, clearPrompts, inputBox, progress, quickPick, type QuickInputEvent} from './quickInput';
import {showMessage} from './messages';
import {handleStatusEvent, resetStatusEntries} from './statusEntries';
import {setContextRequest, workbenchCommand} from './workbench';

export type {
  ExtHostSpawnAdapter,
  ExtHostStartDTO,
  ExtHostState,
  ExtHostStatusDTO,
  SidecarHooks,
};

export const RESTART_EXT_HOST_COMMAND_ID = 'workbench.action.restartExtensionHost';
export const EXT_HOST_STATUS_COMMAND_ID = 'brcode.extensionHost.showStatus';
export const TRUST_WORKSPACE_COMMAND_ID = 'brcode.workspace.trust';
export const RESTRICT_WORKSPACE_COMMAND_ID = 'brcode.workspace.restrict';

const TRUST_KEY = 'workspace.trust';

/** Trust is stored per posixRoot in app storage; a folder starts untrusted (restricted mode). */
export function isWorkspaceTrusted(posixRoot: string): boolean {
  let bag;
  try {
    bag = storageGet(TRUST_KEY, 'app');
  } catch {
    return false; // no configuration service (unit tests): fail closed
  }
  return bag !== null && typeof bag === 'object' && !Array.isArray(bag) && bag[posixRoot] === true;
}

export async function setWorkspaceTrust(trusted: boolean): Promise<ExtHostStatusDTO> {
  const posixRoot = getPublishedIdentity()?.posixRoot;
  if (!posixRoot) {
    throw new Error('no workspace');
  }
  const raw = storageGet(TRUST_KEY, 'app');
  const bag = raw !== null && typeof raw === 'object' && !Array.isArray(raw) ? {...raw} : {};
  if (trusted) {
    bag[posixRoot] = true;
  } else {
    delete bag[posixRoot];
  }
  await storageSet(TRUST_KEY, bag, 'app');
  return restartExtHost();
}

const readyListeners = new Set<() => void>();

/** Runs each time a start finishes with a ready host (first boot and every restart). */
export function onExtHostReady(fn: () => void): () => void {
  readyListeners.add(fn);
  return () => readyListeners.delete(fn);
}

export function onExtHostStatus(fn: (status: ExtHostStatusDTO) => void): () => void {
  return getServices().get(IExtHostService).onStatus(fn);
}

export async function startExtHost(dto?: Partial<ExtHostStartDTO>): Promise<ExtHostStatusDTO> {
  let disabled = dto?.disabledExtensionIds;
  if (!disabled) {
    try {
      disabled = require('./extensions').listDisabledExtensionIds() as string[];
    } catch {
      disabled = [];
    }
  }
  const posixRoot = dto?.posixRoot ?? getPublishedIdentity()?.posixRoot;
  const trusted = dto?.trusted ?? (posixRoot ? isWorkspaceTrusted(posixRoot) : false);
  const status = await getServices().get(IExtHostService).start({urlRewrites: getBuildOverrides(), ...dto, disabledExtensionIds: disabled, trusted});
  if (status?.state === 'ready') {
    readyListeners.forEach(fn => fn());
  }
  return status;
}

/** R31 Restart action: also resets the auto-restart budget. Webviews of the old host are dead, so they go too. */
export async function restartExtHost(): Promise<ExtHostStatusDTO> {
  await stopExtHost();
  resetExtWebviews();
  resetTreeViews();
  resetStatusEntries();
  clearProgress();
  clearPrompts();
  return startExtHost();
}

/** The card's answers go to the sidecar's QuickInputAdapter; a failed send leaves the card to the user's dismiss. */
const sendQuickInputEvent = (id: number, event: QuickInputEvent) => {
  invokeMainThread('quickInputEvent', {id, ...event}).catch(() => {});
};

export function describeExtHostStatus(status: ExtHostStatusDTO): string {
  const posixRoot = getPublishedIdentity()?.posixRoot;
  const mode = posixRoot && !isWorkspaceTrusted(posixRoot) ? ', restricted mode' : '';
  const pid = status.pid != null ? ` (pid ${status.pid})` : '';
  const error = status.lastError ? `: ${status.lastError}` : '';
  return `Extension host ${status.state}${pid}${mode}${error}`;
}

/** Palette entries; EditorShell dispatches them so it can show the resulting status. */
export function registerExtHostCommands(): void {
  contributeCommand({id: RESTART_EXT_HOST_COMMAND_ID, title: 'Developer: Restart Extension Host'});
  contributeCommand({id: EXT_HOST_STATUS_COMMAND_ID, title: 'Developer: Show Extension Host Status'});
  contributeCommand({id: TRUST_WORKSPACE_COMMAND_ID, title: 'Workspaces: Trust This Folder'});
  contributeCommand({id: RESTRICT_WORKSPACE_COMMAND_ID, title: 'Workspaces: Restrict This Folder'});
}

export function stopExtHost(): Promise<void> {
  return getServices().get(IExtHostService).stop();
}

export function getExtHostStatus(): ExtHostStatusDTO {
  return getServices().get(IExtHostService).getStatus();
}

export function invokeMainThread(name: string, args?: unknown): Promise<unknown> {
  return getServices().get(IExtHostService).invokeMainThread(name, args);
}

export function syncExtHostDocument(uri: string, text: string, versionId: number): void {
  if (!isUserSettingsUri(uri)) {
    getServices().get(IExtHostService).syncDocument(uri, text, versionId);
  }
}

export function sendEditorEvent(event: {type: string} & Record<string, unknown>): void {
  getServices().get(IExtHostService).sendEditorEvent(event);
}

export function setExtHostSpawn(spawn: ExtHostSpawnAdapter | undefined): void {
  getServices().get(IExtHostService).setSpawn(spawn);
}

export function isNoopActivated(): boolean {
  return getServices().get(IExtHostService).isNoopActivated();
}

// Lazy: terminals pulls the PTY TurboModule.
const terminals = () => require('./terminals') as typeof import('./terminals');
let offTerminalStatus: (() => void) | undefined;
// Lazy: editors pulls the file and workspace TurboModules, which a plain extHost import must not need.
const editors = () => require('./editors') as typeof import('./editors');
const extDiffs = () => require('./extDiffs') as typeof import('./extDiffs');
const mirror = () => require('./mirror') as typeof import('./mirror');
// Lazy: languageFeatures imports this module for invokeMainThread.
const languageFeatures = () => require('./languageFeatures') as typeof import('./languageFeatures');
// Lazy: glibcNotice pulls extensions and marketplace.
const glibcNotice = () => require('./glibcNotice') as typeof import('./glibcNotice');

/** Route sidecar diagnostics/output onto Host marker and output services. */
export function wireExtHostSidecar(): void {
  const hooks: SidecarHooks = {
    onDiagnostics: (uri, items) => setMarkers(uri, items),
    onOutput: (name, text) => appendOutput(name, text),
    onProviders: items => languageFeatures().setProviders(items),
    onDecorations: items => languageFeatures().setDecorations(items),
    onWebview: event => handleWebviewEvent(event),
    onTreeView: event => handleTreeViewEvent(event),
    onStatusEntry: event => handleStatusEvent(event),
    onTextSearch: msg => onTextSearchMessage(msg),
  };
  const service = getServices().get(IExtHostService);
  service.setHooks(hooks);
  service.setHostRequestHandler('openExternal', url => openExternal(String(url)));
  service.setHostRequestHandler('authConsent', args => authConsent(args));
  service.setHostRequestHandler('authContinue', args => authContinue(args));
  service.setHostRequestHandler('authDeviceCode', args => authDeviceCode(args));
  service.setHostRequestHandler('secretGet', args => secretGet(args));
  service.setHostRequestHandler('secretSet', args => secretSet(args));
  service.setHostRequestHandler('secretDelete', args => secretDelete(args));
  service.setHostRequestHandler('secretKeys', args => secretKeys(args));
  service.setHostRequestHandler('clipboardRead', () => clipboardRead());
  service.setHostRequestHandler('clipboardWrite', args => clipboardWrite(args));
  service.setHostRequestHandler('quickPick', args => void quickPick(args, sendQuickInputEvent));
  service.setHostRequestHandler('inputBox', args => void inputBox(args, sendQuickInputEvent));
  service.setHostRequestHandler('progress', args => progress(args));
  service.setHostRequestHandler('showMessage', args => showMessage(args));
  service.setHostRequestHandler('glibcProgram', args => glibcNotice().glibcProgramRequest(args));
  service.setHostRequestHandler('folderChanged', () => mirror().syncPosix().then(() => undefined));
  service.setHostRequestHandler('workbenchCommand', args => workbenchCommand(args));
  service.setHostRequestHandler('setContext', args => setContextRequest(args));
  service.setHostRequestHandler('extensionThemes', args => receiveExtensionThemes(args));
  service.setHostRequestHandler('showDocument', args => editors().showDocumentRequest(args));
  service.setHostRequestHandler('previewFile', args => editors().previewFileRequest(args));
  service.setHostRequestHandler('applyEdits', args => editors().applyEditsRequest(args));
  service.setHostRequestHandler('setSelection', args => editors().setSelectionRequest(args));
  service.setHostRequestHandler('saveDocument', args => editors().saveDocumentRequest(args));
  service.setHostRequestHandler('terminalCreate', args => {
    const posixRoot = getPublishedIdentity()?.posixRoot;
    return terminals().createExtensionTerminal(args, posixRoot !== undefined && isWorkspaceTrusted(posixRoot));
  });
  service.setHostRequestHandler('terminalWrite', args => terminals().terminalRequest('write', args));
  service.setHostRequestHandler('terminalShow', args => terminals().terminalRequest('show', args));
  service.setHostRequestHandler('terminalHide', args => terminals().terminalRequest('hide', args));
  service.setHostRequestHandler('terminalDispose', args => terminals().terminalRequest('dispose', args));
  service.setHostRequestHandler('terminalRename', args => terminals().terminalRequest('rename', args));
  offTerminalStatus?.();
  offTerminalStatus = service.onStatus(status => {
    if (status.state === 'starting') {
      return;
    }
    // A throwing status listener would leave start() pending.
    try {
      if (status.state === 'ready') {
        terminals().connectTerminals(sendEditorEvent);
      } else {
        terminals().killExtensionTerminals();
      }
    } catch (err) {
      console.warn(`terminals: ${err instanceof Error ? err.message : String(err)}`);
    }
  });
  service.setHostRequestHandler('showDiff', args => extDiffs().showDiffRequest(args));
  service.setHostRequestHandler('diffFailed', () => extDiffs().diffFailedRequest());
  service.setHostRequestHandler('closeDiff', args => extDiffs().closeDiffRequest(args));
}

/** KTD27: rescan in the running host through $deltaExtensions; false when it is not ready. */
export function deltaExtHost(disabledExtensionIds: string[]): boolean {
  return getServices().get(IExtHostService).deltaExtensions(disabledExtensionIds);
}

export function isExtensionActivated(id: string): boolean {
  return getServices().get(IExtHostService).isActivated(id);
}
