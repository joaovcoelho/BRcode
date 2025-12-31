/*
 * Copyright (c) 2025 João Vitor Coelho
 * Licensed under the Business Source License 1.1 (BSL 1.1).
 * See LICENSE file for details.
 */

import { NativeModule, requireNativeModule } from 'expo-modules-core';

// Minimal BRCore native module interface.
// Actual functionality will be implemented via C++ JSI bindings.
declare class BRCore extends NativeModule {}

// This call loads the native module object from the JSI.
export default requireNativeModule<BRCore>('brcore');

// HeadlessHost interface - installed globally via JSI
export interface HeadlessHost {
  start(): void;
}

// Access the global HeadlessHost object installed by JSI
declare global {
  var HeadlessHost: HeadlessHost;
}

// Export HeadlessHost from the global scope
export const HeadlessHost: HeadlessHost = (globalThis as any).HeadlessHost;
