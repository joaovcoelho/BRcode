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

export type SpawnResult = {
  id: string;
  pid: number;
};

export interface Spec extends TurboModule {
  which(name: string): Promise<string>;
  execFile(
    file: string,
    args: ReadonlyArray<string>,
    cwd: string,
  ): Promise<ExecResult>;
  spawn(
    file: string,
    args: ReadonlyArray<string>,
    cwd: string,
  ): Promise<SpawnResult>;
  write(id: string, data: string): Promise<void>;
  read(id: string): Promise<string>;
  kill(id: string): Promise<void>;
}

export default TurboModuleRegistry.getEnforcing<Spec>('NativeBRCoreProc');
