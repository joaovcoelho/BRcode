/*
 * Copyright (c) 2026 João Vitor Coelho
 * Licensed under the Business Source License 1.1 (BSL 1.1).
 * See LICENSE file in the project root for details.
 */

import {getServices} from '../core';
import {
  IExtHostService,
  type ExtHostSpawnAdapter,
  type ExtHostStartDTO,
  type ExtHostState,
  type ExtHostStatusDTO,
  type SidecarHooks,
} from '../core/extHost';
import {setMarkers} from './markers';
import {appendOutput} from './output';

export type {
  ExtHostSpawnAdapter,
  ExtHostStartDTO,
  ExtHostState,
  ExtHostStatusDTO,
  SidecarHooks,
};

export function startExtHost(dto?: Partial<ExtHostStartDTO>): Promise<ExtHostStatusDTO> {
  let disabled = dto?.disabledExtensionIds;
  if (!disabled) {
    try {
      disabled = require('./extensions').listDisabledExtensionIds() as string[];
    } catch {
      disabled = [];
    }
  }
  return getServices().get(IExtHostService).start({...dto, disabledExtensionIds: disabled});
}

export function stopExtHost(): Promise<void> {
  return getServices().get(IExtHostService).stop();
}

export function getExtHostStatus(): ExtHostStatusDTO {
  return getServices().get(IExtHostService).getStatus();
}

export function invokeMainThread(name: string, args?: unknown): Promise<unknown> {
  return getServices().get(IExtHostService).invokeMainThread(name, args);
}

export function setExtHostSpawn(spawn: ExtHostSpawnAdapter | undefined): void {
  getServices().get(IExtHostService).setSpawn(spawn);
}

export function isNoopActivated(): boolean {
  return getServices().get(IExtHostService).isNoopActivated();
}

/** Route sidecar diagnostics/output onto Host marker and output services. */
export function wireExtHostSidecar(): void {
  const hooks: SidecarHooks = {
    onDiagnostics: (uri, items) => setMarkers(uri, items),
    onOutput: (name, text) => appendOutput(name, text),
  };
  getServices().get(IExtHostService).setHooks(hooks);
}
