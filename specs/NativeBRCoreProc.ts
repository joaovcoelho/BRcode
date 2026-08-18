/*
 * Copyright (c) 2026 João Vitor Coelho
 * Licensed under the Business Source License 1.1 (BSL 1.1).
 * See LICENSE file in the project root for details.
 */

import type {TurboModule} from 'react-native';
import {TurboModuleRegistry} from 'react-native';

export type ExecResult = {
  stdout: string;
  stderr: string;
  exitCode: number;
};

export interface Spec extends TurboModule {
  which(name: string): Promise<string>;
  execFile(
    file: string,
    args: ReadonlyArray<string>,
    cwd: string,
  ): Promise<ExecResult>;
}

export default TurboModuleRegistry.getEnforcing<Spec>('NativeBRCoreProc');
