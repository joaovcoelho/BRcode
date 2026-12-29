/*
 * Copyright (c) 2026 João Vitor Coelho
 * Licensed under the Business Source License 1.1 (BSL 1.1).
 * See LICENSE file for details.
 */

// Extension state (context.globalState / workspaceState): the vendor MainThreadStorage and
// ExtensionStorageService over the vendor Storage, persisted by the sidecar as one JSON file per
// scope, so state survives host and app restarts:
//   application + profile -> <stateDir>/globalStorage/state.json
//   workspace             -> <stateDir>/workspaceStorage/<sha256(posixRoot), 16 hex>/state.json
// Each change is on disk before the call returns: the app stops the sidecar with SIGKILL.

import {MainThreadStorage} from '../../vendor/vscode/src/vs/workbench/api/browser/mainThreadStorage.js';
import {createServices, type ServiceOptions} from './services.js';
import type {IExtHostContext} from '../../vendor/vscode/src/vs/workbench/services/extensions/common/extHostCustomers.js';

export type ExtensionStorage = Awaited<ReturnType<typeof createStorage>>;

/**
 * Loads both state files (rejects when one cannot be read); createMainThread is the
 * MainContext.MainThreadStorage actor. `instantiation` is the shared one from createServices.
 */
export async function createStorage(
  stateDir: string,
  posixRoot: string,
  log: (text: string) => void,
  extra: Pick<ServiceOptions, 'ask' | 'activateByEvent' | 'extensionIds' | 'extensionName' | 'diskChanged' | 'mirroredText'> = {ask: () => Promise.reject(new Error('no host'))},
) {
  const {instantiation, storage, quickInput, dialog} = createServices({stateDir, posixRoot, log, ...extra});
  await storage.initialize();
  return {
    storage,
    instantiation,
    quickInput,
    dialog,
    createMainThread: (context: IExtHostContext) => instantiation.createInstance(MainThreadStorage, context),
  };
}
