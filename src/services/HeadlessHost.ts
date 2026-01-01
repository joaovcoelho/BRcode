/*
 * Copyright (c) 2025 João Vitor Coelho
 * Licensed under the Business Source License 1.1 (BSL 1.1).
 * See LICENSE file for details.
 */

// Importing core types from the VS Code submodule via the mapped path
import { IExtensionHostMain } from 'vs/workbench/services/extensions/common/extensionHostMain';
import { requireNativeModule } from 'expo-modules-core';

/**
 * Interface representing the JSI object injected by our C++ layer.
 */
interface BRCoreJSI {
  getArchitecture(): string;
}

// We still call this to ensure the Native Module (and its OnCreate/loadLibrary) is triggered.
requireNativeModule('brcore');

export class HeadlessHost {
  /**
   * Initializes the VS Code Extension Host process.
   * Proves that TS logic can talk to the JSI bridge.
   */
  public static async boot(): Promise<void> {
    console.log('[BRcode] Phase 1: Initiating Headless Host...');

    try {
      // Access the object injected into the global scope by C++
      const jsi = (globalThis as any).BRCore as BRCoreJSI;

      if (jsi && typeof jsi.getArchitecture === 'function') {
        const arch = jsi.getArchitecture();
        console.log(`[BRcode] JSI Connection Successful! Native Arch: ${arch}`);
        
        // This is where we will later instantiate IExtensionHostMain
        console.log('[BRcode] Extension Host logic ready for core injection.');
      } else {
        throw new Error('JSI Object "BRCore" not found in global scope.');
      }
    } catch (error) {
      console.error('[BRcode] Headless Host Boot Failed:', error);
    }
  }
}
