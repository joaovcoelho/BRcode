/*
 * Copyright (c) 2026 João Vitor Coelho
 * Licensed under the Business Source License 1.1 (BSL 1.1).
 * See LICENSE file in the project root for details.
 */

import type {ChildEntry} from '../../specs/NativeBRCoreFS';
import type {FileEntry} from './vscode-types';

export const MAX_FILE_BYTES = 2 * 1024 * 1024;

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
    this.log(`tree granted size=${uri.length}`);
    return uri;
  }

  releaseTree(uri: string): void {
    this.native.releasePersistablePermission(uri);
    this.log('tree released');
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
}
