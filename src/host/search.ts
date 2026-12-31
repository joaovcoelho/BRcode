/*
 * Copyright (c) 2026 João Vitor Coelho
 * Licensed under the Business Source License 1.1 (BSL 1.1).
 * See LICENSE file in the project root for details.
 */

import {getServices} from '../core';
import {IExtHostService} from '../core/extHost';
import {ISearchService} from '../core/search';
import type {FileMatches, TextSearchDone, TextSearchRequest} from '../core/searchTypes';

export type TextSearchRun = {
  /** False: the in-app scan ran, which does not read ignore files. */
  ripgrep: boolean;
  /** The extension host failed; false while it is only not there yet. */
  failed?: boolean;
  /** Set when the scan stands in for a host that is still starting: resolves when it is ready. */
  ready?: Promise<void>;
  /** `lost`: the extension host went away before the search ended. */
  done: Promise<TextSearchDone & {lost?: boolean}>;
  cancel(): void;
};

type Pending = {onFiles: (files: FileMatches[]) => void; finish: (done: TextSearchDone & {lost?: boolean}) => void};

const pending = new Map<number, Pending>();
let seq = 0;

/** VS Code's ripgrep engine in the sidecar when the extension host runs, else the in-app scan. */
export function startTextSearch(request: TextSearchRequest, onFiles: (files: FileMatches[]) => void): TextSearchRun {
  const host = getServices().get(IExtHostService);
  const {state, lastError} = host.getStatus();
  if (state !== 'ready') {
    const failed = state === 'crashed' || (state === 'stopped' && !!lastError);
    let cancelled = false;
    let off: (() => void) | undefined;
    const ready = failed
      ? undefined
      : new Promise<void>(resolve => {
          off = host.onStatus(status => {
            if (status.state === 'ready') {
              off?.();
              resolve();
            }
          });
        });
    const done = getServices()
      .get(ISearchService)
      .searchText(request, files => !cancelled && onFiles(files), () => cancelled)
      .catch((err: unknown) => ({limitHit: false, error: err instanceof Error ? err.message : String(err)}));
    const cancel = () => {
      cancelled = true;
      off?.();
    };
    return {ripgrep: false, failed, ready, done, cancel};
  }
  const id = ++seq;
  let finish!: Pending['finish'];
  const done = new Promise<TextSearchDone & {lost?: boolean}>(resolve => {
    const off = host.onStatus(status => status.state !== 'ready' && finish({limitHit: false, lost: true}));
    finish = result => {
      off();
      pending.delete(id);
      resolve(result);
    };
  });
  pending.set(id, {onFiles, finish});
  host.sendEditorEvent({type: 'textSearch', id, query: request});
  return {
    ripgrep: true,
    done,
    cancel: () => {
      if (pending.has(id)) {
        host.sendEditorEvent({type: 'textSearchCancel', id});
        finish({limitHit: false});
      }
    },
  };
}

/** A `textSearchResults` or `textSearchDone` line of the sidecar; one of an ended search is dropped. */
export function onTextSearchMessage(msg: {type: string; id?: unknown; files?: unknown; limitHit?: unknown; error?: unknown}): void {
  const search = typeof msg.id === 'number' ? pending.get(msg.id) : undefined;
  if (!search) {
    return;
  }
  if (msg.type === 'textSearchResults' && Array.isArray(msg.files)) {
    search.onFiles(msg.files as FileMatches[]);
  } else if (msg.type === 'textSearchDone') {
    search.finish({limitHit: msg.limitHit === true, ...(typeof msg.error === 'string' && {error: msg.error})});
  }
}
