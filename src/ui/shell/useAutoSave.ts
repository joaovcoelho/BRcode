/*
 * Copyright (c) 2026 João Vitor Coelho
 * Licensed under the Business Source License 1.1 (BSL 1.1).
 * See LICENSE file in the project root for details.
 */

import { useCallback, useEffect, useMemo, useRef } from 'react';
import { AppState } from 'react-native';
import { getConfiguration } from '../../host/configuration';
import { isStale, type FileBase, type HotExitDirty } from '../../host/hotExit';

export const AUTOSAVE_DELAY_MS = 1000;

export type AutoSaveMode = 'off' | 'afterDelay' | 'onFocusChange';

export type AutoSaveState = {
  dirty: boolean;
  stale: boolean;
  untitled: boolean;
  saving: boolean;
  /** Under the workspace `.brcode/` folder: the app's own files, never autosaved. */
  internal: boolean;
};

/** Autosave never opens a dialog or toast, so every case that needs one is skipped. */
export function shouldAutoSave(s: AutoSaveState): boolean {
  return s.dirty && !s.stale && !s.untitled && !s.saving && !s.internal;
}

/** An autosave reply is for the buffer it asked about; a reply naming another file (or none) is dropped. */
export function silentReplyMatches(expected: string | null, replyUri: string | null | undefined): boolean {
  return expected !== null && replyUri === expected;
}

/** Decoded first, because a SAF document uri encodes its slashes. */
export function isInternalPath(uri: string): boolean {
  let path = uri;
  try {
    path = decodeURIComponent(uri);
  } catch {
    // an undecodable uri is tested as is
  }
  return path.split('/').slice(0, -1).includes('.brcode');
}

/** True when the file on disk no longer matches the base the buffer was edited from. */
export async function changedOnDisk(
  uri: string,
  buffer: HotExitDirty | undefined,
  stat: (uri: string) => Promise<FileBase | null>,
): Promise<boolean> {
  return !!buffer && isStale(buffer, await stat(uri));
}

/** files.autoSave; a missing or unknown value means afterDelay. */
export function autoSaveMode(): AutoSaveMode {
  try {
    const value = getConfiguration('files.autoSave');
    return value === 'off' || value === 'onFocusChange' ? value : 'afterDelay';
  } catch {
    return 'afterDelay';
  }
}

/** The editor answers a save in a few milliseconds. */
const SAVE_ANSWER_MS = 5000;

/**
 * The save the editor was asked for and has not answered. Not state: the editor can answer before the next draw.
 * An answer that never comes (the page was closed) must not stop every later save.
 */
export function saveRequest() {
  let askedAt: number | null = null;
  return {
    ask: () => {
      askedAt = Date.now();
    },
    running: () => askedAt !== null && Date.now() - askedAt < SAVE_ANSWER_MS,
    /** True for the answer to a save that was asked for. */
    answer: () => {
      const asked = askedAt !== null;
      askedAt = null;
      return asked;
    },
  };
}

type Options = {
  /** Null when the editor shows no text buffer (welcome page, diff, webview). */
  getState: () => AutoSaveState | null;
  save: () => void | Promise<void>;
};

/** `touch` on every edit; `flush` on tab switch, focus loss, before exit; `cancel` when the buffer is gone. App background flushes by itself. */
export function useAutoSave(options: Options): { touch: () => void; flush: () => void; cancel: () => void } {
  const latest = useRef(options);
  latest.current = options;
  const timer = useRef<ReturnType<typeof setTimeout> | null>(null);
  const pending = useRef(false);

  const clear = useCallback(() => {
    if (timer.current) {
      clearTimeout(timer.current);
      timer.current = null;
    }
  }, []);

  const attempt = useCallback(() => {
    clear();
    const state = latest.current.getState();
    if (!state) {
      pending.current = false;
    } else if (state.saving) {
      timer.current = setTimeout(attempt, AUTOSAVE_DELAY_MS);
    } else {
      pending.current = false;
      if (shouldAutoSave(state)) {
        void latest.current.save();
      }
    }
  }, [clear]);

  const touch = useCallback(() => {
    const mode = autoSaveMode();
    if (mode === 'off') {
      return;
    }
    pending.current = true;
    clear();
    if (mode === 'afterDelay') {
      timer.current = setTimeout(attempt, AUTOSAVE_DELAY_MS);
    }
  }, [attempt, clear]);

  const flush = useCallback(() => {
    if (pending.current) {
      attempt();
    }
  }, [attempt]);

  const cancel = useCallback(() => {
    clear();
    pending.current = false;
  }, [clear]);

  useEffect(() => {
    const sub = AppState.addEventListener('change', (next) => {
      if (next !== 'active') {
        flush();
      }
    });
    return () => {
      sub.remove();
      clear();
    };
  }, [flush, clear]);

  return useMemo(() => ({ touch, flush, cancel }), [touch, flush, cancel]);
}
