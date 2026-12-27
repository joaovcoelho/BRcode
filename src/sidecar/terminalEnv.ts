/*
 * Copyright (c) 2026 João Vitor Coelho
 * Licensed under the Business Source License 1.1 (BSL 1.1).
 * See LICENSE file for details.
 */

// MainThreadTerminalService.$setEnvironmentVariableCollection: what extensions ask to set in terminals.
// Stored as vendor collections; merged with the vendor MergedEnvironmentVariableCollection.

import type {IEnvironmentVariableCollection, ISerializableEnvironmentDescriptionMap, ISerializableEnvironmentVariableCollection} from '../../vendor/vscode/src/vs/platform/terminal/common/environmentVariable.js';
import {MergedEnvironmentVariableCollection} from '../../vendor/vscode/src/vs/platform/terminal/common/environmentVariableCollection.js';
import type {EnvironmentVariableScope} from '../../vendor/vscode/src/vs/platform/terminal/common/environmentVariable.js';
import {deserializeEnvironmentDescriptionMap, deserializeEnvironmentVariableCollection} from '../../vendor/vscode/src/vs/platform/terminal/common/environmentVariableShared.js';
import type {MainThreadHandlers} from './protocol';

export const terminalEnvCollections = new Map<string, IEnvironmentVariableCollection>();

/** Same call as the vendor terminalProcessManager makes for a local terminal. Returns a new object. */
export async function applyTerminalEnv(base: {[k: string]: string}, scope: EnvironmentVariableScope | undefined): Promise<{[k: string]: string}> {
  const env = {...base};
  await new MergedEnvironmentVariableCollection(terminalEnvCollections).applyToProcessEnvironment(env, scope);
  return env;
}

export function clearTerminalEnv(extensionId: string): void {
  terminalEnvCollections.delete(extensionId);
}

export function terminalEnvHandlers(): MainThreadHandlers {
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
