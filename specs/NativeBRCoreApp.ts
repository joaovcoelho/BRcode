/*
 * Copyright (c) 2026 João Vitor Coelho
 * Licensed under the Business Source License 1.1 (BSL 1.1).
 * See LICENSE file in the project root for details.
 */

import type {TurboModule} from 'react-native';
import {TurboModuleRegistry} from 'react-native';

export type AppDirs = {
  appRoot: string;
  tmpDir: string;
  userDataPath: string;
  extensionsPath: string;
};

export interface Spec extends TurboModule {
  clipboard(text?: string): string;
  share(title: string, text: string): Promise<void>;
  openExternal(url: string): Promise<void>;
  appDirs(): AppDirs;
}

export default TurboModuleRegistry.getEnforcing<Spec>('NativeBRCoreApp');
