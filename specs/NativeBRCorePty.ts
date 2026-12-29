/*
 * Copyright (c) 2026 João Vitor Coelho
 * Licensed under the Business Source License 1.1 (BSL 1.1).
 * See LICENSE file in the project root for details.
 */

import type {TurboModule} from 'react-native';
import {TurboModuleRegistry} from 'react-native';

export type PtySpawnResult = {id: string; pid: number};

export interface Spec extends TurboModule {
  spawn(
    cwd: string,
    cols: number,
    rows: number,
    env: Object,
    shell: string,
    args: Array<string>,
    unsetEnv: Array<string>,
    strictShell: boolean,
  ): Promise<PtySpawnResult>;
  write(sessionId: string, bytes: string): Promise<void>;
  resize(sessionId: string, cols: number, rows: number): Promise<void>;
  kill(sessionId: string): Promise<void>;
  /** C-PTY data pump until Terminal/01 — drain pending utf8; not a second module. */
  read(sessionId: string): Promise<string>;
  /** Resolves once the shell exits: exit status, or 128 + signal. */
  waitFor(sessionId: string): Promise<number>;
}

export default TurboModuleRegistry.getEnforcing<Spec>('NativeBRCorePty');
