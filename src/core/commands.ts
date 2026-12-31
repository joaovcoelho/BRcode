/*
 * Copyright (c) 2026 João Vitor Coelho
 * Licensed under the Business Source License 1.1 (BSL 1.1).
 * See LICENSE file in the project root for details.
 */

import {ICommandService, ILogService, getServices} from './instantiation';

export type Json = null | boolean | number | string | Json[] | {[key: string]: Json};

export type CommandDTO = {id: string; title: string; category?: string};

export const SAVE_FILE_COMMAND_ID = 'workbench.action.files.save';

// ponytail: Metro blocks vs/*; this table is the C-CMD stand-in until InstantiationService can inject CommandsRegistry
const WAVE0: Array<CommandDTO> = [
  {id: SAVE_FILE_COMMAND_ID, title: 'Save'},
  {id: 'workbench.action.files.newFile', title: 'New File'},
  {id: 'actions.find', title: 'Find'},
  {id: 'editor.action.startFindReplaceAction', title: 'Replace'},
  {id: 'workbench.action.gotoLine', title: 'Go to Line'},
  {id: 'workbench.action.findInFiles', title: 'Search in Files'},
  {id: 'workbench.action.replaceInFiles', title: 'Replace in Files'},
  {id: 'workbench.action.quickOpen', title: 'Go to File'},
  {id: 'editor.action.toggleWordWrap', title: 'Toggle Word Wrap'},
  {id: 'editor.action.fontZoomIn', title: 'Increase Font Size'},
  {id: 'editor.action.fontZoomOut', title: 'Decrease Font Size'},
  {id: 'workbench.action.terminal.toggleTerminal', title: 'Toggle Terminal'},
  {id: 'workbench.action.closeActiveEditor', title: 'Close Editor'},
  {id: 'workbench.action.closeFolder', title: 'Close Folder'},
];

type CommandHandler = (args: unknown[]) => Promise<unknown>;

const commands: Array<CommandDTO> = [];
const handlers = new Map<string, CommandHandler>();
const context = new Map<string, Json>();

// ponytail: C-FILE is not in yet; save calls this write hook (AndroidFileService.write) until Core/03
let saveBridge: (() => Promise<unknown>) | null = null;

export function setSaveBridge(handler: (() => Promise<unknown>) | null): void {
  saveBridge = handler;
}

export function bindCommand(id: string, handler: CommandHandler): void {
  handlers.set(id, handler);
}

export function contributeCommand(cmd: CommandDTO, handler?: CommandHandler): void {
  if (!commands.some(row => row.id === cmd.id)) {
    commands.push({...cmd});
  }
  if (handler) {
    handlers.set(cmd.id, handler);
  }
}

export function removeCommand(id: string): void {
  const i = commands.findIndex(row => row.id === id);
  if (i >= 0) {
    commands.splice(i, 1);
  }
  handlers.delete(id);
}

export function hasCommand(id: string): boolean {
  return handlers.has(id) || commands.some(row => row.id === id);
}

export function listCommands(): Array<CommandDTO> {
  return commands.map(cmd => ({...cmd}));
}

const contextListeners = new Set<() => void>();

export function setContext(key: string, value: Json): void {
  context.set(key, value);
  contextListeners.forEach(fn => fn());
}

export function subscribeContext(fn: () => void): () => void {
  contextListeners.add(fn);
  return () => {
    contextListeners.delete(fn);
  };
}

export function getContext(key: string): Json {
  return context.has(key) ? (context.get(key) as Json) : null;
}

class CommandTableService implements ICommandService {
  async executeCommand<R = unknown>(commandId: string, ...args: unknown[]): Promise<R | undefined> {
    const handler = handlers.get(commandId);
    if (!handler) {
      if (!commands.some(cmd => cmd.id === commandId)) {
        getServices().get(ILogService).error(`unknown command ${commandId}`);
      }
      return undefined;
    }
    try {
      return (await handler(args)) as R | undefined;
    } catch (err) {
      getServices().get(ILogService).error(err instanceof Error ? err : String(err));
      return undefined;
    }
  }
}

export function registerCommands(): void {
  commands.splice(0, commands.length, ...WAVE0);
  handlers.clear();
  context.clear();
  handlers.set(SAVE_FILE_COMMAND_ID, async () => {
    if (saveBridge) {
      return saveBridge();
    }
    return undefined;
  });
  getServices().register(ICommandService, new CommandTableService());
}
