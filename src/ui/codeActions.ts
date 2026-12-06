/*
 * Copyright (c) 2026 João Vitor Coelho
 * Licensed under the Business Source License 1.1 (BSL 1.1).
 * See LICENSE file in the project root for details.
 */

import {requestFeature} from '../host/languageFeatures';
import type {CodeActionDTO} from './monaco/protocol';

/** Shows the actions, preferred first; with none, reports it through `status`. */
export function presentCodeActions(
  items: CodeActionDTO[],
  show: (sorted: CodeActionDTO[]) => void,
  status: (text: string) => void,
): void {
  if (items.length === 0) {
    status('No code actions available');
    return;
  }
  show([...items].sort((a, b) => Number(b.isPreferred === true) - Number(a.isPreferred === true)));
}

/** Applies the pick (when there is one), then frees every host list the page was given. */
export async function finishCodeActions(items: CodeActionDTO[], picked: CodeActionDTO | undefined, uri?: string): Promise<void> {
  if (picked) {
    await requestFeature('applyCodeAction', {handle: picked.handle, cacheId: picked.cacheId, index: picked.index, uri});
  }
  const lists = new Map(items.map(i => [`${i.handle}:${i.cacheId}`, i]));
  // The host answers only requests that name a document, release included.
  await Promise.all([...lists.values()].map(i => requestFeature('releaseCodeActions', {handle: i.handle, cacheId: i.cacheId, uri})));
}
