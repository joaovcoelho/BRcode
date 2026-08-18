/*
 * Copyright (c) 2026 João Vitor Coelho
 * Licensed under the Business Source License 1.1 (BSL 1.1).
 * See LICENSE file in the project root for details.
 */

import {bindCommand} from '../core/commands';
import {getExtHostStatus, invokeMainThread} from './extHost';

export type TestItemDTO = {
  id: string;
  label: string;
  uri?: string;
  range?: {line: number};
};

const outcomes = new Map<string, 'pass' | 'fail'>();
let lastError: string | undefined;

export function lastTestingError(): string | undefined {
  return lastError;
}

export function getTestOutcome(id: string): 'pass' | 'fail' | undefined {
  return outcomes.get(id);
}

export function toTestItemDTO(raw: unknown): TestItemDTO | undefined {
  if (!isObj(raw) || typeof raw.id !== 'string' || typeof raw.label !== 'string') {
    return undefined;
  }
  const dto: TestItemDTO = {id: raw.id, label: raw.label};
  const uri = uriOf(raw.uri);
  if (uri) {
    dto.uri = uri;
  }
  const line = lineOf(raw);
  if (line != null) {
    dto.range = {line};
  }
  return dto;
}

export async function listTests(): Promise<TestItemDTO[]> {
  lastError = undefined;
  try {
    const status = getExtHostStatus();
    if (status.state !== 'ready') {
      lastError = status.state === 'crashed' ? 'extension host crashed' : 'extension host not ready';
      return [];
    }
    const raw = await invokeMainThread('listTests');
    if (!Array.isArray(raw)) {
      return [];
    }
    const out: TestItemDTO[] = [];
    for (const row of raw) {
      const dto = toTestItemDTO(row);
      if (dto) {
        out.push(dto);
      }
    }
    return out;
  } catch (err) {
    lastError = err instanceof Error ? err.message : String(err);
    return [];
  }
}

export async function runTest(id: string): Promise<'pass' | 'fail' | undefined> {
  if (getExtHostStatus().state !== 'ready') {
    lastError = 'extension host not ready';
    return undefined;
  }
  try {
    const raw = await invokeMainThread('runTest', {id});
    const outcome = raw === 'fail' ? 'fail' : raw === 'pass' ? 'pass' : undefined;
    if (outcome) {
      outcomes.set(id, outcome);
    }
    return outcome;
  } catch (err) {
    lastError = err instanceof Error ? err.message : String(err);
    return undefined;
  }
}

export function registerTesting(): void {
  outcomes.clear();
  lastError = undefined;
  bindCommand('testing.refreshTests', async () => listTests());
  bindCommand('testing.runAll', async () => {
    const items = await listTests();
    const first = items[0];
    return first ? runTest(first.id) : undefined;
  });
}

function uriOf(raw: unknown): string | undefined {
  if (typeof raw === 'string' && raw) {
    return raw;
  }
  if (raw && typeof raw === 'object' && typeof (raw as {toString?: () => string}).toString === 'function') {
    const value = String(raw);
    return value && value !== '[object Object]' ? value : undefined;
  }
  return undefined;
}

function lineOf(raw: {[key: string]: unknown}): number | undefined {
  if (isObj(raw.range) && typeof raw.range.line === 'number' && raw.range.line >= 1) {
    return raw.range.line;
  }
  if (isObj(raw.range) && isObj(raw.range.start) && typeof raw.range.start.line === 'number') {
    return raw.range.start.line + 1;
  }
  return undefined;
}

function isObj(v: unknown): v is {[key: string]: unknown} {
  return v !== null && typeof v === 'object' && !Array.isArray(v);
}
