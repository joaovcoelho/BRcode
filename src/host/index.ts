/*
 * Copyright (c) 2026 João Vitor Coelho
 * Licensed under the Business Source License 1.1 (BSL 1.1).
 * See LICENSE file in the project root for details.
 */

import {bootServices, disposeServices} from '../core';
import {registerCommands} from '../core/commands';
import {registerConfiguration} from '../core/configuration';
import {registerFiles} from '../core/files';
import {registerWorkspace} from '../core/workspace';
import NativeBRCore from '../../specs/NativeBRCore';

export type HostHandle = {
  ready: boolean;
  vscodeVersion: string;
  revision: string;
};

const VSCODE_VERSION = '1.133.0';
const REVISION = 'r1';

let handle: HostHandle | null = null;
let bootError: unknown = null;

function startHost(): HostHandle {
  if (handle?.ready) {
    return handle;
  }
  if (bootError) {
    throw bootError;
  }
  try {
    const architecture = NativeBRCore.getArchitecture();
    if (!architecture) {
      throw new Error('empty architecture');
    }
    bootServices();
    registerWorkspace();
    registerFiles();
    registerCommands();
    registerConfiguration();
    handle = {ready: true, vscodeVersion: VSCODE_VERSION, revision: REVISION};
    return handle;
  } catch (err) {
    bootError = err;
    throw err;
  }
}

export async function bootHost(): Promise<HostHandle> {
  return startHost();
}

export async function disposeHost(): Promise<void> {
  handle = null;
  bootError = null;
  disposeServices();
}
