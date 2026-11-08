/*
 * Copyright (c) 2026 João Vitor Coelho
 * Licensed under the Business Source License 1.1 (BSL 1.1).
 * See LICENSE file for details.
 */

// MainThreadTerminalService.$setEnvironmentVariableCollection: what extensions ask to set in terminals.
// Stored as vendor collections; merge them with the vendor MergedEnvironmentVariableCollection.

import type {IEnvironmentVariableCollection, ISerializableEnvironmentDescriptionMap, ISerializableEnvironmentVariableCollection} from '../../vendor/vscode/src/vs/platform/terminal/common/environmentVariable.js';
import {deserializeEnvironmentDescriptionMap, deserializeEnvironmentVariableCollection} from '../../vendor/vscode/src/vs/platform/terminal/common/environmentVariableShared.js';

// shortcut: not applied to new terminals yet; build a MergedEnvironmentVariableCollection from this
// map and call applyToProcessEnvironment in the PTY spawn when terminal env lands.
export const terminalEnvCollections = new Map<string, IEnvironmentVariableCollection>();

export function clearTerminalEnv(extensionId: string): void {
  terminalEnvCollections.delete(extensionId);
}

export function terminalEnvHandlers(): Record<string, (...args: any[]) => void> {
  return {
    'MainThreadTerminalService.$setEnvironmentVariableCollection': (
      extensionId: string,
      _persistent: boolean,
      collection: ISerializableEnvironmentVariableCollection | undefined,
      descriptionMap: ISerializableEnvironmentDescriptionMap,
    ) => {
      if (collection) {
        terminalEnvCollections.set(extensionId, {
          map: deserializeEnvironmentVariableCollection(collection),
          descriptionMap: deserializeEnvironmentDescriptionMap(descriptionMap),
        });
      } else {
        clearTerminalEnv(extensionId);
      }
    },
  };
}
