/*
 * Copyright (c) 2026 João Vitor Coelho
 * Licensed under the Business Source License 1.1 (BSL 1.1).
 * See LICENSE file in the project root for details.
 */

import {AndroidFileService, type NativeFS} from './AndroidFileService';

export {bootHost, disposeHost} from '../host';
export type {HostHandle} from '../host';

export function createFileService(native?: NativeFS): AndroidFileService {
  const impl = native ?? require('../../specs/NativeBRCoreFS').default;
  return new AndroidFileService(impl);
}
