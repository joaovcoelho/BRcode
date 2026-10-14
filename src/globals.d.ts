/*
 * Copyright (c) 2026 João Vitor Coelho
 * Licensed under the Business Source License 1.1 (BSL 1.1).
 * See LICENSE file in the project root for details.
 */

// Hermes and Node both provide it; RN's typings omit it.
declare function queueMicrotask(callback: () => void): void;
