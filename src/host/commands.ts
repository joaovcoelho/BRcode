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
  subscribeContext,
} from '../core/commands';

export type {CommandDTO, Json};
export {SAVE_FILE_COMMAND_ID, bindCommand, contributeCommand, setSaveBridge, subscribeContext};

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

/** Monaco editor commands the menu bar runs in the editor (src/ui/shell/menubar.ts). */
export const EDITOR_MENU_COMMANDS: Array<CommandDTO> = [
  {id: 'undo', title: 'Undo'},
  {id: 'redo', title: 'Redo'},
  {id: 'editor.action.commentLine', title: 'Toggle Line Comment'},
  {id: 'editor.action.blockComment', title: 'Toggle Block Comment'},
  {id: 'editor.action.selectAll', title: 'Select All'},
  {id: 'editor.action.smartSelect.expand', title: 'Expand Selection'},
  {id: 'editor.action.smartSelect.shrink', title: 'Shrink Selection'},
  {id: 'editor.action.copyLinesUpAction', title: 'Copy Line Up'},
  {id: 'editor.action.copyLinesDownAction', title: 'Copy Line Down'},
  {id: 'editor.action.moveLinesUpAction', title: 'Move Line Up'},
  {id: 'editor.action.moveLinesDownAction', title: 'Move Line Down'},
  {id: 'editor.action.duplicateSelection', title: 'Duplicate Selection'},
  {id: 'editor.action.insertCursorAbove', title: 'Add Cursor Above'},
  {id: 'editor.action.insertCursorBelow', title: 'Add Cursor Below'},
  {id: 'editor.action.jumpToBracket', title: 'Go to Bracket'},
  {id: 'editor.action.marker.nextInFiles', title: 'Next Problem'},
  {id: 'editor.action.marker.prevInFiles', title: 'Previous Problem'},
];

const VIEW_COMMANDS: Array<CommandDTO> = [
  {id: 'workbench.view.explorer', title: 'Show Explorer'},
  {id: 'workbench.view.search', title: 'Show Search'},
  {id: 'workbench.view.scm', title: 'Show Source Control'},
  {id: 'workbench.view.debug', title: 'Show Run and Debug'},
  {id: 'workbench.view.extensions', title: 'Show Extensions'},
  {id: 'workbench.action.toggleSidebarVisibility', title: 'Toggle Primary Side Bar Visibility'},
  {id: 'workbench.action.togglePanel', title: 'Toggle Panel Visibility'},
  {id: 'editor.action.toggleMinimap', title: 'Toggle Minimap'},
  {id: 'workbench.action.zoomIn', title: 'Zoom In'},
  {id: 'workbench.action.zoomOut', title: 'Zoom Out'},
  {id: 'workbench.action.zoomReset', title: 'Reset Zoom'},
  {id: 'workbench.action.toggleAutoSave', title: 'Toggle Auto Save'},
  {id: 'workbench.action.terminal.runActiveFile', title: 'Run Active File In Active Terminal'},
  {id: 'brcode.renameFile', title: 'Rename File'},
  {id: 'brcode.copyFile', title: 'Copy File'},
  {id: 'brcode.deleteFile', title: 'Delete File'},
  {id: 'brcode.statusBarItems', title: 'Status Bar Items'},
  {id: 'brcode.openLicenses', title: 'Open Source Licenses'},
  {id: 'workbench.action.openDocumentationUrl', title: 'Documentation'},
  {id: 'brcode.copyGuideForChat', title: 'BRcode: Copy Guide for Chat'},
  {id: 'brcode.reportAiContent', title: 'Report AI Content...'},
  {id: 'imagePreview.zoomIn', title: 'Image Preview: Zoom In'},
  {id: 'imagePreview.zoomOut', title: 'Image Preview: Zoom Out'},
  {id: 'workbench.action.browser.openExternal', title: 'Open in External Browser'},
  {id: 'markdown.showPreview', title: 'Markdown: Open Preview'},
  {id: 'markdown.showSource', title: 'Markdown: Open Source File'},
  {id: 'markdown.togglePreview', title: 'Markdown: Toggle Preview'},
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

/** Run by src/ui/remote/actions.ts; the VS Code and open-remote-ssh ids where there is one. */
const SSH_COMMANDS: Array<CommandDTO> = [
  {id: 'workbench.view.remote', title: 'Show Remote Explorer'},
  {id: 'brcode.ssh.openTerminal', title: 'SSH: Open Terminal on Host...'},
  {id: 'openremotessh.explorer.add', title: 'Remote-SSH: Add New SSH Host...'},
  {id: 'openremotessh.openConfigFile', title: 'Remote-SSH: Open SSH Configuration File...'},
  {id: 'brcode.ssh.createKey', title: 'SSH: Create New Key...'},
  {id: 'brcode.ssh.importKey', title: 'SSH: Import Key...'},
  {id: 'brcode.ssh.copyPublicKey', title: 'SSH: Copy Public Key'},
];

export function listCommands(): Array<CommandDTO> {
  const listed = listCoreCommands();
  const have = new Set(listed.map(cmd => cmd.id));
  return listed.concat(
    [
      ...LANGUAGE_COMMANDS,
      ...EDITOR_MENU_COMMANDS,
      ...VIEW_COMMANDS,
      ...PANEL_COMMANDS,
      ...SCM_COMMANDS,
      ...DEBUG_COMMANDS,
      ...EXT_COMMANDS,
      ...TASK_COMMANDS,
      ...TEST_COMMANDS,
      ...PREF_COMMANDS,
      ...APP_COMMANDS,
      ...SSH_COMMANDS,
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
