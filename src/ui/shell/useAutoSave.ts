/*
 * Copyright (c) 2026 João Vitor Coelho
 * Licensed under the Business Source License 1.1 (BSL 1.1).
 * See LICENSE file in the project root for details.
 */

import { useCallback, useEffect, useMemo, useRef } from 'react';
import { AppState } from 'react-native';
import { getConfiguration } from '../../host/configuration';

export const AUTOSAVE_DELAY_MS = 1000;

export type AutoSaveMode = 'off' | 'afterDelay' | 'onFocusChange';

export type AutoSaveState = { dirty: boolean; stale: boolean; untitled: boolean; saving: boolean };

/** Autosave never opens a dialog or toast, so every case that needs one is skipped. */
export function shouldAutoSave(s: AutoSaveState): boolean {
  return s.dirty && !s.stale && !s.untitled && !s.saving;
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

type Options = {
  /** Null when the editor shows no text buffer (welcome page, diff, webview). */
  getState: () => AutoSaveState | null;
  save: () => void;
};

/** `touch` on every edit; `flush` on tab switch, before exit. App background flushes by itself. */
export function useAutoSave(options: Options): { touch: () => void; flush: () => void } {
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
        latest.current.save();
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

  return useMemo(() => ({ touch, flush }), [touch, flush]);
}
