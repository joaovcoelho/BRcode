/*
 * Copyright (c) 2026 João Vitor Coelho
 * Licensed under the Business Source License 1.1 (BSL 1.1).
 * See LICENSE file in the project root for details.
 */

function loadApp(): {
  clipboard(text?: string): string;
  share(title: string, text: string): Promise<void>;
  openExternal(url: string): Promise<void>;
  moveTaskToBack(): void;
} {
  return require('../../specs/NativeBRCoreApp').default;
}

export function clipboard(text?: string): string {
  return loadApp().clipboard(text);
}

export async function share(title: string, text: string): Promise<void> {
  await loadApp().share(title, text);
}

export async function openExternal(url: string): Promise<void> {
  await loadApp().openExternal(url);
}

export function moveTaskToBack(): void {
  loadApp().moveTaskToBack();
}
