/*
 * Copyright (c) 2026 João Vitor Coelho
 * Licensed under the Business Source License 1.1 (BSL 1.1).
 * See LICENSE file for details.
 */

// ArrayBuffers in webview messages, extension host side: see src/ui/webviewBytes.ts.

import {VSBuffer} from '../../vendor/vscode/src/vs/base/common/buffer.js';
import type {WebviewMessageArrayBufferReference} from '../../vendor/vscode/src/vs/workbench/api/common/extHost.protocol.js';

type Reference = WebviewMessageArrayBufferReference & {data?: string};

const isReference = (value: unknown): value is Reference =>
  typeof value === 'object' && value !== null && (value as Partial<Reference>).$$vscode_array_buffer_reference$$ === true;

/** Puts the bytes VS Code sends next to a message inside its text, at the first reference to each buffer. */
export function inlineBytes(message: string, buffers: readonly VSBuffer[]): string {
  if (!buffers.length) {
    return message;
  }
  const sent = new Set<number>();
  return JSON.stringify(JSON.parse(message), (_key, value) => {
    if (!isReference(value) || sent.has(value.index)) {
      return value;
    }
    sent.add(value.index);
    return {...value, data: Buffer.from(buffers[value.index].buffer).toString('base64')};
  });
}

/** The reverse, for a message from the page. */
export function extractBytes(message: unknown): {message: string; buffers: VSBuffer[]} {
  const buffers: VSBuffer[] = [];
  const text = JSON.stringify(message ?? null, (_key, value) => {
    if (!isReference(value) || value.data === undefined) {
      return value;
    }
    const {data, ...reference} = value;
    buffers[value.index] = VSBuffer.wrap(Buffer.from(data, 'base64'));
    return reference;
  });
  return {message: text, buffers};
}
