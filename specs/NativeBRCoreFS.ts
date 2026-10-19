/*
 * Copyright (c) 2026 João Vitor Coelho
 * Licensed under the Business Source License 1.1 (BSL 1.1).
 * See LICENSE file in the project root for details.
 */

import type {TurboModule} from 'react-native';
import {TurboModuleRegistry} from 'react-native';

export type ChildEntry = {
  name: string;
  uri: string;
  isDirectory: boolean;
};

export type CommandResult = {
  stdout: string;
  stderr: string;
  exitCode: number;
};

// mtime 0 means the provider reports none.
export type MirrorStatNative = {
  size: number;
  mtime: number;
  isDir: boolean;
};

export type MirrorEntryNative = {
  path: string;
  size: number;
  mtime: number;
  isDir: boolean;
};

export type MirrorPathErrorNative = {
  path: string;
  reason: string;
};

export type MirrorListingNative = {
  entries: Array<MirrorEntryNative>;
  errors: Array<MirrorPathErrorNative>;
};

export interface Spec extends TurboModule {
  openDocumentTree(): Promise<string>;
  /** ACTION_OPEN_DOCUMENT, then a copy into destDir/.picked-<name>; resolves its absolute path (U8 VSIX). */
  pickDocument(destDir: string): Promise<string>;
  takePersistablePermission(uri: string): void;
  releasePersistablePermission(uri: string): void;
  hasPersistedPermission(uri: string): boolean;
  listChildren(treeUri: string, dirUri: string): Promise<Array<ChildEntry>>;
  readFile(treeUri: string, fileUri: string): Promise<string>;
  writeFile(treeUri: string, fileUri: string, contents: string): Promise<void>;
  createFile(treeUri: string, dirUri: string, name: string): Promise<ChildEntry>;
  createDirectory(treeUri: string, dirUri: string, name: string): Promise<ChildEntry>;
  renameEntry(treeUri: string, uri: string, newName: string): Promise<string>;
  deleteEntry(treeUri: string, uri: string): Promise<void>;
  copyFile(
    treeUri: string,
    fileUri: string,
    destDirUri: string,
    newName: string,
  ): Promise<ChildEntry>;
  runCommand(command: string): Promise<CommandResult>;
  getLastTreeUri(): string;
  setLastTreeUri(uri: string): void;
  clearLastTreeUri(): void;
  posixRoot(): string;
  mirrorSync(): Promise<void>;
  // Byte-level mirror primitives. `root` is a SAF tree URI or a POSIX dir under
  // filesDir; `rel` is a '/'-separated path below it.
  workspacePosixRoot(treeUri: string): string;
  mirrorList(root: string): Promise<MirrorListingNative>;
  mirrorStat(root: string, rel: string): Promise<MirrorStatNative | null>;
  mirrorSha256(root: string, rel: string): Promise<string>;
  mirrorCopy(
    srcRoot: string,
    srcRel: string,
    destRoot: string,
    destRel: string,
  ): Promise<MirrorStatNative>;
  mirrorRemove(root: string, rel: string): Promise<void>;
  mirrorMkdir(root: string, rel: string): Promise<void>;
  posixReadText(path: string): Promise<string | null>;
  posixWriteTextAtomic(path: string, text: string): Promise<void>;
}

export default TurboModuleRegistry.getEnforcing<Spec>('NativeBRCoreFS');
