/*
 * Copyright (c) 2025 João Vitor Coelho
 * Licensed under the Business Source License 1.1 (BSL 1.1).
 * See LICENSE file for details.
 */

import { NativeModule, requireNativeModule } from 'expo';

import { BRCoreEvents } from './brcore.types';

declare class BRCore extends NativeModule<BRCoreEvents> {
  PI: number;
  hello(): string;
  setValueAsync(value: string): Promise<void>;
}

// This call loads the native module object from the JSI.
export default requireNativeModule<BRCore>('brcore');
