/*
 * Copyright (c) 2026 João Vitor Coelho
 * Licensed under the Business Source License 1.1 (BSL 1.1).
 * See LICENSE file in the project root for details.
 */

import NativeBRCore from '../../specs/NativeBRCore';
import {AndroidFileService, type NativeFS} from './AndroidFileService';

export function createFileService(native?: NativeFS): AndroidFileService {
  const impl = native ?? require('../../specs/NativeBRCoreFS').default;
  return new AndroidFileService(impl);
}

export type BootResult =
  | {ok: true; architecture: string}
  | {ok: false; error: string};

let cached: BootResult | null = null;

export function resetBootForTests(): void {
  cached = null;
}

export function getBootResult(): BootResult | null {
  return cached;
}

export function boot(): BootResult {
  if (cached) {
    return cached;
  }
  try {
    const architecture = NativeBRCore.getArchitecture();
    if (!architecture) {
      cached = {ok: false, error: 'empty architecture'};
      return cached;
    }
    cached = {ok: true, architecture};
    return cached;
  } catch (err) {
    const message = err instanceof Error ? err.message : String(err);
    cached = {ok: false, error: message};
    return cached;
  }
}
