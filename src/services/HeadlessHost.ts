/*
 * Copyright (c) 2025 João Vitor Coelho
 * Licensed under the Business Source License 1.1 (BSL 1.1).
 * See LICENSE file for details.
 */

import { requireNativeModule } from 'expo-modules-core';

// 1. Define the Shape of our JSI Object
// (In the future this goes to a .d.ts file)
interface JSIBridge {
  getArchitecture(): string;
}

// 2. Get the Native Module
// We access the global object injected by C++
const globalBridge = global as unknown as { BRCore: JSIBridge };

export class HeadlessHost {
  static async start(): Promise<boolean> {
    console.log('[BRcode] HeadlessHost: Booting...');

    try {
      // 3. The Smoke Test
      // We check if the C++ injection happened
      if (globalBridge.BRCore) {
        const arch = globalBridge.BRCore.getArchitecture();
        console.log(`[BRcode] JSI Connection Successful! Arch: ${arch}`);
        return true;
      } else {
        console.error('[BRcode] Critical: BRCore JSI Object not found in global scope.');
        return false;
      }
    } catch (e) {
      console.error('[BRcode] Bridge Error:', e);
      return false;
    }
  }
}
