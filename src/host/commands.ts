/*
 * Copyright (c) 2026 João Vitor Coelho
 * Licensed under the Business Source License 1.1 (BSL 1.1).
 * See LICENSE file in the project root for details.
 */

import {ICommandService, ILogService, getServices} from '../core';
import {
  type CommandDTO,
  type Json,
  SAVE_FILE_COMMAND_ID,
  bindCommand,
  getContext as getCoreContext,
  listCommands as listCoreCommands,
  setContext as setCoreContext,
  setSaveBridge,
} from '../core/commands';

export type {CommandDTO, Json};
export {SAVE_FILE_COMMAND_ID, bindCommand, setSaveBridge};

export function listCommands(): Array<CommandDTO> {
  return listCoreCommands();
}

export async function executeCommand(id: string, args?: Json[]): Promise<Json | void> {
  try {
    const result = await getServices()
      .get(ICommandService)
      .executeCommand(id, ...(args ?? []));
    return result as Json | void;
  } catch (err) {
    try {
      getServices()
        .get(ILogService)
        .error(err instanceof Error ? err : String(err));
    } catch {
      // host not ready — fail closed
    }
    return undefined;
  }
}

export function setContext(key: string, value: Json): void {
  setCoreContext(key, value);
}

export function getContext(key: string): Json {
  return getCoreContext(key);
}
