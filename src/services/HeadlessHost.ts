/*
 * Copyright (c) 2025 João Vitor Coelho
 * Licensed under the Business Source License 1.1 (BSL 1.1).
 * See LICENSE file for details.
 */

import { NativeModules, Alert } from 'react-native';

interface BRCoreJSI {
  getArchitecture(): string;
}

// Access the Java module we just defined
const { BRCore } = NativeModules;

export class HeadlessHost {
  public static async boot(): Promise<void> {
    console.log('[BRcode] Phase 1: Initiating Headless Host...');

    try {
      // 1. Trigger the installation
      if (BRCore && typeof BRCore.install === 'function') {
         console.log('[BRcode] Calling NativeModules.BRCore.install()...');
         BRCore.install(); 
      } else {
         console.warn('[BRcode] Native Module "BRCore" not found.');
      }

      // 2. Access the Global JSI Object
      const jsi = (globalThis as any).BRCore as BRCoreJSI;

      if (jsi && typeof jsi.getArchitecture === 'function') {
        const arch = jsi.getArchitecture();
        console.log(`[BRcode] Success! Architecture: ${arch}`);
        
        // --- SUCCESS ALERT ---
        Alert.alert('System Check', `JSI Architecture: ${arch}`);
        
      } else {
        throw new Error('JSI Object "BRCore" not found in global scope.');
      }
    } catch (error) {
      console.error('[BRcode] Boot Failed:', error);
      Alert.alert('System Check', 'Failed: ' + (error as Error).message);
    }
  }
}
