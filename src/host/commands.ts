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
  contributeCommand,
  getContext as getCoreContext,
  listCommands as listCoreCommands,
  setContext as setCoreContext,
  setSaveBridge,
} from '../core/commands';

export type {CommandDTO, Json};
export {SAVE_FILE_COMMAND_ID, bindCommand, contributeCommand, setSaveBridge};

const LANGUAGE_COMMANDS: Array<CommandDTO> = [
  {id: 'editor.action.showHover', title: 'Show Hover'},
  {id: 'editor.action.revealDefinition', title: 'Go to Definition'},
  {id: 'editor.action.goToReferences', title: 'Go to References'},
  {id: 'editor.action.quickOutline', title: 'Go to Symbol in Editor'},
  {id: 'workbench.action.showAllSymbols', title: 'Go to Symbol in Workspace'},
  {id: 'editor.action.formatDocument', title: 'Format Document'},
  {id: 'editor.action.rename', title: 'Rename Symbol'},
  {id: 'editor.action.quickFix', title: 'Quick Fix...'},
  {id: 'editor.action.refactor', title: 'Refactor...'},
];

const PANEL_COMMANDS: Array<CommandDTO> = [
  {id: 'workbench.actions.view.problems', title: 'Problems'},
  {id: 'workbench.action.output.show', title: 'Show Output'},
  {id: 'workbench.action.output.clear', title: 'Clear Output'},
];

const SCM_COMMANDS: Array<CommandDTO> = [
  {id: 'git.refresh', title: 'Git: Refresh'},
  {id: 'git.init', title: 'Git: Initialize Repository'},
];

const DEBUG_COMMANDS: Array<CommandDTO> = [
  {id: 'workbench.action.debug.run', title: 'Run'},
  {id: 'workbench.action.debug.start', title: 'Start Debugging'},
  {id: 'workbench.action.debug.continue', title: 'Continue'},
  {id: 'workbench.action.debug.stop', title: 'Stop'},
];

const EXT_COMMANDS: Array<CommandDTO> = [
  {id: 'workbench.extensions.action.installVSIX', title: 'Install from VSIX'},
  {id: 'workbench.extensions.action.refresh', title: 'Refresh Extensions'},
];

const TASK_COMMANDS: Array<CommandDTO> = [
  {id: 'workbench.action.tasks.runTask', title: 'Run Task'},
];

const TEST_COMMANDS: Array<CommandDTO> = [
  {id: 'workbench.view.testing', title: 'Testing'},
  {id: 'testing.refreshTests', title: 'Refresh Tests'},
  {id: 'testing.runAll', title: 'Run Tests'},
];

const PREF_COMMANDS: Array<CommandDTO> = [
  {id: 'workbench.action.openSettings', title: 'Settings'},
  {id: 'workbench.action.selectTheme', title: 'Color Theme'},
];

const APP_COMMANDS: Array<CommandDTO> = [
  {id: 'copyFilePath', title: 'Copy Path'},
  {id: 'brcode.syncWorkspace', title: 'Sync Workspace'},
  {id: 'brcode.deviceCheck', title: 'Device Check'},
];

export function listCommands(): Array<CommandDTO> {
  const listed = listCoreCommands();
  const have = new Set(listed.map(cmd => cmd.id));
  return listed.concat(
    [
      ...LANGUAGE_COMMANDS,
      ...PANEL_COMMANDS,
      ...SCM_COMMANDS,
      ...DEBUG_COMMANDS,
      ...EXT_COMMANDS,
      ...TASK_COMMANDS,
      ...TEST_COMMANDS,
      ...PREF_COMMANDS,
      ...APP_COMMANDS,
    ].filter(cmd => !have.has(cmd.id)),
  );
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
