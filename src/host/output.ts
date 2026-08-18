/*
 * Copyright (c) 2026 João Vitor Coelho
 * Licensed under the Business Source License 1.1 (BSL 1.1).
 * See LICENSE file in the project root for details.
 */

import {getServices} from '../core';
import {bindCommand} from '../core/commands';

const channels = new Map<string, string>();
let activeName = '';
const listeners = new Set<() => void>();

function notify(): void {
  for (const fn of listeners) {
    fn();
  }
}

export function subscribeOutput(fn: () => void): () => void {
  listeners.add(fn);
  return () => {
    listeners.delete(fn);
  };
}

export function outputAvailable(): boolean {
  try {
    getServices();
    return true;
  } catch {
    return false;
  }
}

export function appendOutput(name: string, text: string): void {
  channels.set(name, (channels.get(name) ?? '') + text);
  activeName = name;
  notify();
}

export function getOutput(name?: string): {name: string; text: string} {
  if (!outputAvailable()) {
    return {name: name ?? '', text: ''};
  }
  const key = name ?? activeName;
  return {name: key, text: channels.get(key) ?? ''};
}

export function clearOutput(name?: string): void {
  const key = name ?? activeName;
  if (key) {
    channels.set(key, '');
  }
  notify();
}

export function registerOutput(): void {
  channels.clear();
  activeName = '';
  bindCommand('workbench.action.output.show', async () => getOutput().text);
  bindCommand('workbench.action.output.clear', async () => {
    clearOutput();
    return '';
  });
}
