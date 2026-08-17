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

export interface Spec extends TurboModule {
  openDocumentTree(): Promise<string>;
  takePersistablePermission(uri: string): void;
  releasePersistablePermission(uri: string): void;
  hasPersistedPermission(uri: string): boolean;
  listChildren(treeUri: string, dirUri: string): Promise<Array<ChildEntry>>;
  readFile(treeUri: string, fileUri: string): Promise<string>;
  writeFile(treeUri: string, fileUri: string, contents: string): Promise<void>;
}

export default TurboModuleRegistry.getEnforcing<Spec>('NativeBRCoreFS');
