/*
 * Copyright (c) 2026 João Vitor Coelho
 * Licensed under the Business Source License 1.1 (BSL 1.1).
 * See LICENSE file in the project root for details.
 */

export type HostToWeb =
  | {type: 'load'; text: string; language?: string}
  | {type: 'saveRequest'}
  | {type: 'saveResult'; ok: boolean; error?: string}
  | {type: 'find'}
  | {type: 'replace'}
  | {type: 'goto'; line: number}
  | {type: 'wrap'; enabled: boolean}
  | {type: 'font'; size: number};

export type WebToHost =
  | {type: 'ready'}
  | {type: 'dirty'; dirty: boolean}
  | {type: 'text'; text: string}
  | {type: 'cursor'; line: number; column: number};

export function parseWebMessage(raw: string): WebToHost | null {
  try {
    const parsed: unknown = JSON.parse(raw);
    if (!parsed || typeof parsed !== 'object' || !('type' in parsed)) {
      return null;
    }
    const msg = parsed as {
      type: string;
      dirty?: boolean;
      text?: string;
      uri?: string;
      line?: number;
      column?: number;
    };
    if (msg.type === 'ready') {
      return {type: 'ready'};
    }
    if (msg.type === 'dirty' && typeof msg.dirty === 'boolean') {
      return {type: 'dirty', dirty: msg.dirty};
    }
    if (msg.type === 'text' && typeof msg.text === 'string') {
      return {type: 'text', text: msg.text};
    }
    if (msg.type === 'cursor' && typeof msg.line === 'number' && typeof msg.column === 'number') {
      return {type: 'cursor', line: msg.line, column: msg.column};
    }
    return null;
  } catch {
    return null;
  }
}

export function encodeHostMessage(msg: HostToWeb): string {
  return JSON.stringify(msg);
}
