/*
 * Copyright (c) 2026 João Vitor Coelho
 * Licensed under the Business Source License 1.1 (BSL 1.1).
 * See LICENSE file in the project root for details.
 */

// What the search box remembers, under filesDir/user/quick-access: the files opened in each folder
// (VS Code's HistoryService keeps 200) and the commands run from the list (CommandsHistory keeps 50).

/** `path` is relative to the folder. */
export type RecentFile = {uri: string; name: string; path: string};

export type QuickHistoryIo = {
  dir: string;
  read(path: string): Promise<string>;
  write(path: string, text: string): Promise<void>;
};

export const MAX_RECENT_FILES = 200;
export const MAX_RECENT_COMMANDS = 50;

let ioImpl: QuickHistoryIo | null = null;
let cache = new Map<string, Promise<unknown[]>>();
let tail: Promise<void> = Promise.resolve();

/** Swap the I/O (tests). Also forgets what was read, as a restart does. */
export function registerQuickHistory(next?: QuickHistoryIo): void {
  ioImpl = next ?? null;
  cache = new Map();
}

function io(): QuickHistoryIo {
  if (!ioImpl) {
    // Lazy: keeps this module importable where the TurboModules are absent (Jest).
    const fs = require('../../specs/NativeBRCoreFS').default;
    const app = require('../../specs/NativeBRCoreApp').default;
    ioImpl = {
      dir: `${app.appDirs().userDataPath}/quick-access`,
      read: path => fs.posixReadText(path),
      write: (path, text) => fs.posixWriteTextAtomic(path, text),
    };
  }
  return ioImpl;
}

function load(name: string): Promise<unknown[]> {
  let list = cache.get(name);
  if (!list) {
    list = Promise.resolve()
      .then(() => io().read(`${io().dir}/${name}.json`))
      .then(text => {
        const parsed: unknown = JSON.parse(text);
        return Array.isArray(parsed) ? parsed : [];
      })
      .catch(() => []); // none yet, or unreadable: the history starts again
    cache.set(name, list);
  }
  return list;
}

function change(name: string, edit: (list: unknown[]) => unknown[]): Promise<void> {
  const next = load(name).then(edit);
  cache.set(name, next);
  tail = tail
    .then(async () => io().write(`${io().dir}/${name}.json`, JSON.stringify(await next)))
    .catch(err => console.warn('[quick-access] write failed', err));
  return tail;
}

const isRecent = (row: unknown): row is RecentFile => {
  const file = row as RecentFile | null;
  return typeof file?.uri === 'string' && typeof file.name === 'string' && typeof file.path === 'string';
};
const recentName = (folderId: string) => `files-${folderId.replace(/[^\w.-]/g, '_')}`;

/** Newest first. */
export const recentFiles = async (folderId: string): Promise<RecentFile[]> => (await load(recentName(folderId))).filter(isRecent);

export const addRecentFile = (folderId: string, file: RecentFile): Promise<void> =>
  change(recentName(folderId), list => [file, ...list.filter(row => isRecent(row) && row.uri !== file.uri && row.path !== file.path)].slice(0, MAX_RECENT_FILES));

export const removeRecentFile = (folderId: string, uri: string): Promise<void> =>
  change(recentName(folderId), list => list.filter(row => isRecent(row) && row.uri !== uri));

/** Command ids, newest first. */
export const recentCommands = async (): Promise<string[]> => (await load('commands')).filter((id): id is string => typeof id === 'string');

export const addRecentCommand = (id: string): Promise<void> =>
  change('commands', list => [id, ...list.filter(other => other !== id)].slice(0, MAX_RECENT_COMMANDS));
