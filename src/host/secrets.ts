/*
 * Copyright (c) 2026 João Vitor Coelho
 * Licensed under the Business Source License 1.1 (BSL 1.1).
 * See LICENSE file in the project root for details.
 */

function loadApp(): {
  secretGet(extensionId: string, key: string): Promise<string | null>;
  secretSet(extensionId: string, key: string, value: string): Promise<void>;
  secretDelete(extensionId: string, key: string): Promise<void>;
  secretKeys(extensionId: string): Promise<string[]>;
} {
  return require('../../specs/NativeBRCoreApp').default;
}

function slotOf(args: unknown): {extensionId: string; key: string} {
  const {extensionId, key} = (args ?? {}) as Record<string, unknown>;
  if (typeof extensionId !== 'string' || !extensionId || typeof key !== 'string' || !key) {
    throw new Error('secrets: bad arguments');
  }
  return {extensionId, key};
}

export async function secretGet(args: unknown): Promise<string | undefined> {
  const {extensionId, key} = slotOf(args);
  return (await loadApp().secretGet(extensionId, key)) ?? undefined;
}

export async function secretSet(args: unknown): Promise<void> {
  const {extensionId, key} = slotOf(args);
  const {value} = args as {value: unknown};
  if (typeof value !== 'string') {
    throw new Error('secrets: bad arguments');
  }
  await loadApp().secretSet(extensionId, key, value);
}

export async function secretDelete(args: unknown): Promise<void> {
  const {extensionId, key} = slotOf(args);
  await loadApp().secretDelete(extensionId, key);
}

export async function secretKeys(args: unknown): Promise<string[]> {
  const {extensionId} = (args ?? {}) as Record<string, unknown>;
  if (typeof extensionId !== 'string' || !extensionId) {
    throw new Error('secrets: bad arguments');
  }
  return loadApp().secretKeys(extensionId);
}
