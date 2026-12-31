/*
 * Copyright (c) 2026 João Vitor Coelho
 * Licensed under the Business Source License 1.1 (BSL 1.1).
 * See LICENSE file in the project root for details.
 */

/** Narrow vscode-shaped types for adapters. UI must not import this module. */

export type FileType = 'file' | 'directory';

export type FileEntry = {
  name: string;
  uri: string;
  type: FileType;
  /** Relative to the walked folder; walkFiles sets it. */
  path?: string;
};
