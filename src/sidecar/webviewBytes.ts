/*
 * Copyright (c) 2026 João Vitor Coelho
 * Licensed under the Business Source License 1.1 (BSL 1.1).
 * See LICENSE file for details.
 */

// ArrayBuffers in webview messages, extension host side: see src/ui/webviewBytes.ts.
//
// A large buffer does not cross the app as text: it waits in <stateDir>/page-bytes/<handle>/<token>, the message
// carries the token, and the page fetches it from its own origin (BrcodeWebViewClient.takePageBytes, which gives
// it once, to that page only, and deletes the file).

import * as crypto from 'crypto';
import * as fs from 'fs';
import * as path from 'path';
import {VSBuffer} from '../../vendor/vscode/src/vs/base/common/buffer.js';
import type {WebviewMessageArrayBufferReference} from '../../vendor/vscode/src/vs/workbench/api/common/extHost.protocol.js';

type Reference = WebviewMessageArrayBufferReference & {data?: string; token?: string};

export const LARGE_BYTES = 1024 * 1024;
const SAFE_HANDLE = /^[\w-]+$/;

/** Whether the page's own CSP, if it sets one, lets it fetch from its own origin. In doubt, no. */
export function mayFetchOwnOrigin(html: string): boolean {
  const metas = html.match(/<meta\b(?:[^>"']|"[^"]*"|'[^']*')*>/gi) ?? [];
  return metas.filter(meta => /content-security-policy/i.test(meta)).every(meta => {
    const content = /\bcontent\s*=\s*(?:"([^"]*)"|'([^']*)')/i.exec(meta);
    if (!content) {
      return false;
    }
    const policy = (content[1] ?? content[2]).replace(/&#0*39;|&#x0*27;|&apos;/gi, "'");
    const directives = new Map(
      policy.split(';').map(d => d.trim().split(/\s+/)).filter(d => d[0]).map(([name, ...sources]) => [name.toLowerCase(), sources] as const).reverse(),
    );
    const sources = directives.get('connect-src') ?? directives.get('default-src');
    return !sources || sources.some(s => /^('self'|\*|http:|http:\/\/localhost(:\*|:80)?)$/i.test(s));
  });
}

/** The files of large buffers on their way to a page. Until `start`, everything goes inline. */
export function createPageBytes() {
  let root: string | undefined;
  const inlineOnly = new Set<string>();
  const folder = (handle: string) => (root && SAFE_HANDLE.test(handle) ? path.join(root, handle) : undefined);
  return {
    /** A new host: no page of the old one will ask. */
    start(stateDir: string): void {
      root = path.join(stateDir, 'page-bytes');
      fs.rmSync(root, {recursive: true, force: true});
    },
    html(handle: string, html: string): void {
      // shortcut: a CSP a script adds later is not seen, and its large messages are lost; none is known.
      if (mayFetchOwnOrigin(html)) {
        inlineOnly.delete(handle);
      } else {
        inlineOnly.add(handle);
      }
    },
    /** The token of the file the bytes were left in, or undefined when they must go inline. */
    put(handle: string, bytes: Uint8Array): string | undefined {
      const dir = folder(handle);
      if (!dir || inlineOnly.has(handle) || bytes.byteLength <= LARGE_BYTES) {
        return undefined;
      }
      const token = crypto.randomBytes(16).toString('hex');
      try {
        fs.mkdirSync(dir, {recursive: true, mode: 0o700});
        fs.writeFileSync(path.join(dir, token), bytes, {mode: 0o600});
      } catch {
        return undefined; // a full disk: the message still goes, inline
      }
      return token;
    },
    /** The page is closed. */
    drop(handle: string): void {
      inlineOnly.delete(handle);
      const dir = folder(handle);
      if (dir) {
        fs.rmSync(dir, {recursive: true, force: true});
      }
    },
  };
}

export const pageBytes = createPageBytes();

const isReference = (value: unknown): value is Reference =>
  typeof value === 'object' && value !== null && (value as Partial<Reference>).$$vscode_array_buffer_reference$$ === true;

/** Puts the bytes VS Code sends next to a message inside its text, at the first reference to each buffer. */
export function inlineBytes(message: string, buffers: readonly VSBuffer[], keep?: (bytes: Uint8Array) => string | undefined): string {
  if (!buffers.length) {
    return message;
  }
  const sent = new Set<number>();
  return JSON.stringify(JSON.parse(message), (_key, value) => {
    if (!isReference(value) || sent.has(value.index)) {
      return value;
    }
    sent.add(value.index);
    const bytes = buffers[value.index].buffer;
    const token = keep?.(bytes);
    return token ? {...value, token} : {...value, data: Buffer.from(bytes).toString('base64')};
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
