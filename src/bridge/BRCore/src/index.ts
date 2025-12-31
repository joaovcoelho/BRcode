/*
 * Copyright (c) 2025 João Vitor Coelho
 * Licensed under the Business Source License 1.1 (BSL 1.1).
 * See LICENSE file for details.
 */

// Reexport the native module. On web, it will be resolved to BRCore.web.ts
// and on native platforms to BRCore.ts
export { default } from './BRCore';
export { default as BRCoreView } from './BRCoreView';
export * from  './brcore.types';
