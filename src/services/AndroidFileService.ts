/*
 * Copyright (c) 2026 João Vitor Coelho
 * Licensed under the Business Source License 1.1 (BSL 1.1).
 * See LICENSE file in the project root for details.
 */

import type {ChildEntry, CommandResult} from '../../specs/NativeBRCoreFS';
import {searchExcluded} from '../core/search';
import type {FileEntry} from './vscode-types';

export const MAX_FILE_BYTES = 2 * 1024 * 1024;
// Go to File lists every file; the caps only end a runaway walk.
export const MAX_WALK_DEPTH = 32;
export const MAX_WALK_FILES = 20000;

function utf8Bytes(text: string): number {
  return unescape(encodeURIComponent(text)).length;
}

export type NativeFS = {
  openDocumentTree: () => Promise<string>;
  takePersistablePermission: (uri: string) => void;
  releasePersistablePermission: (uri: string) => void;
  hasPersistedPermission: (uri: string) => boolean;
  listChildren: (treeUri: string, dirUri: string) => Promise<Array<ChildEntry>>;
  readFile: (treeUri: string, fileUri: string) => Promise<string>;
  writeFile: (treeUri: string, fileUri: string, contents: string) => Promise<void>;
  createFile: (treeUri: string, dirUri: string, name: string) => Promise<ChildEntry>;
  renameEntry: (treeUri: string, uri: string, newName: string) => Promise<string>;
  deleteEntry: (treeUri: string, uri: string) => Promise<void>;
  copyFile: (
    treeUri: string,
    fileUri: string,
    destDirUri: string,
    newName: string,
  ) => Promise<ChildEntry>;
  runCommand: (command: string) => Promise<CommandResult>;
  getLastTreeUri: () => string;
  setLastTreeUri: (uri: string) => void;
  clearLastTreeUri: () => void;
  posixRoot: () => string;
  mirrorSync: () => Promise<void>;
};

export class FileAccessError extends Error {
  constructor(
    readonly code: string,
    message: string,
  ) {
    super(message);
    this.name = 'FileAccessError';
  }
}

export class AndroidFileService {
  constructor(
    private readonly native: NativeFS,
    private readonly log: (msg: string) => void = () => {},
  ) {}

  async pickTree(): Promise<string> {
    const uri = await this.native.openDocumentTree();
    this.native.takePersistablePermission(uri);
    this.native.setLastTreeUri(uri);
    this.log(`tree granted size=${uri.length}`);
    return uri;
  }

  releaseTree(uri: string): void {
    this.native.releasePersistablePermission(uri);
    this.native.clearLastTreeUri();
    this.log('tree released');
  }

  restoreLastTree(): string | null {
    const last = this.native.getLastTreeUri();
    if (!last || !this.native.hasPersistedPermission(last)) {
      return null;
    }
    return last;
  }

  posixRoot(): string {
    return this.native.posixRoot();
  }

  mirrorSync(): Promise<void> {
    return this.native.mirrorSync();
  }

  async walkFiles(
    treeUri: string,
    dirUri: string,
    depth = 0,
    acc: Array<FileEntry> = [],
    excluded = searchExcluded(),
    dirPath = '',
  ): Promise<Array<FileEntry>> {
    if (depth > MAX_WALK_DEPTH || acc.length >= MAX_WALK_FILES) {
      return acc;
    }
    const kids = await this.list(treeUri, dirUri);
    for (const kid of kids) {
      if (acc.length >= MAX_WALK_FILES) {
        break;
      }
      const path = dirPath + kid.name;
      if (excluded(path)) {
        continue;
      }
      if (kid.type === 'file') {
        acc.push({...kid, path});
      } else {
        await this.walkFiles(treeUri, kid.uri, depth + 1, acc, excluded, `${path}/`);
      }
    }
    return acc;
  }

  hasPermission(uri: string): boolean {
    return this.native.hasPersistedPermission(uri);
  }

  async list(treeUri: string, dirUri: string): Promise<Array<FileEntry>> {
    const children = await this.native.listChildren(treeUri, dirUri);
    const mapped: Array<FileEntry> = children.map(child => ({
      name: child.name,
      uri: child.uri,
      type: child.isDirectory ? 'directory' : 'file',
    }));
    mapped.sort((a, b) => {
      if (a.type !== b.type) {
        return a.type === 'directory' ? -1 : 1;
      }
      return a.name.localeCompare(b.name, undefined, {sensitivity: 'base'});
    });
    return mapped;
  }

  async read(treeUri: string, fileUri: string): Promise<string> {
    const text = await this.native.readFile(treeUri, fileUri);
    const bytes = utf8Bytes(text);
    this.log(`read path size=${bytes}`);
    if (bytes > MAX_FILE_BYTES) {
      throw new FileAccessError('OVERSIZE', 'file larger than 2 MiB');
    }
    return text;
  }

  async write(treeUri: string, fileUri: string, contents: string): Promise<void> {
    this.log(`write path size=${utf8Bytes(contents)}`);
    await this.native.writeFile(treeUri, fileUri, contents);
  }

  async create(treeUri: string, dirUri: string, name: string): Promise<FileEntry> {
    this.log(`create name size=${name.length}`);
    return toEntry(await this.native.createFile(treeUri, dirUri, name));
  }

  async rename(treeUri: string, uri: string, newName: string): Promise<string> {
    this.log(`rename name size=${newName.length}`);
    return this.native.renameEntry(treeUri, uri, newName);
  }

  async remove(treeUri: string, uri: string): Promise<void> {
    this.log('delete');
    await this.native.deleteEntry(treeUri, uri);
  }

  async copy(
    treeUri: string,
    fileUri: string,
    destDirUri: string,
    newName: string,
  ): Promise<FileEntry> {
    this.log(`copy name size=${newName.length}`);
    return toEntry(await this.native.copyFile(treeUri, fileUri, destDirUri, newName));
  }

  async runCommand(command: string): Promise<CommandResult> {
    if (!command.trim()) {
      throw new FileAccessError('EMPTY', 'empty command');
    }
    this.log(`exec size=${command.length}`);
    return this.native.runCommand(command);
  }
}

function toEntry(child: ChildEntry): FileEntry {
  return {
    name: child.name,
    uri: child.uri,
    type: child.isDirectory ? 'directory' : 'file',
  };
}
