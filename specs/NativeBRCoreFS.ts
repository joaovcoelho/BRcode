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

export interface Spec extends TurboModule {
  openDocumentTree(): Promise<string>;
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
}

export default TurboModuleRegistry.getEnforcing<Spec>('NativeBRCoreFS');
