/*
 * Copyright (c) 2026 João Vitor Coelho
 * Licensed under the Business Source License 1.1 (BSL 1.1).
 * See LICENSE file for details.
 */

// MainThreadTerminalService.$setEnvironmentVariableCollection: what extensions ask to set in terminals.
// Mutator types are the vendor EnvironmentVariableMutatorType values (platform/terminal/common/environmentVariable.ts).

const REPLACE = 1;
const APPEND = 2;
const PREPEND = 3;

type Mutator = {variable: string; value: string; type: number};
type Collection = [string, Mutator][];

// Insertion order of extensions fixes the merge order.
const collections = new Map<string, Collection>();

export function terminalEnvHandlers(): Record<string, (...args: any[]) => void> {
  return {
    'MainThreadTerminalService.$setEnvironmentVariableCollection': (extensionId: string, _persistent: boolean, collection?: Collection) => {
      if (collection?.length) {
        collections.set(extensionId, collection);
      } else {
        collections.delete(extensionId);
      }
    },
  };
}

// shortcut: not applied to new terminals yet; pass terminalEnvFor() to the PTY spawn when terminal env lands.
export function terminalEnvFor(base: Record<string, string> = {}): Record<string, string> {
  const env = {...base};
  for (const collection of collections.values()) {
    for (const [, {variable, value, type}] of collection) {
      if (type === REPLACE) {
        env[variable] = value;
      } else if (type === APPEND) {
        env[variable] = (env[variable] ?? '') + value;
      } else if (type === PREPEND) {
        env[variable] = value + (env[variable] ?? '');
      }
    }
  }
  return env;
}
