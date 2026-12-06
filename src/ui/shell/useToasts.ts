/*
 * Copyright (c) 2026 João Vitor Coelho
 * Licensed under the Business Source License 1.1 (BSL 1.1).
 * See LICENSE file in the project root for details.
 */

import { useCallback, useEffect, useRef, useState } from 'react';

export const STATUS_TOAST_MS = 4000;
export const MAX_TOASTS = 3;

/** Oldest first. The text is the identity: a toast already showing is not added twice. */
export function addToast(toasts: string[], text: string): string[] {
  return [...toasts.filter((t) => t !== text), text].slice(-MAX_TOASTS);
}

export const dismissToast = (toasts: string[], text: string): string[] => toasts.filter((t) => t !== text);

/** Toast stack behind `setStatus`: text adds a toast, '' clears them all. */
export function useToasts() {
  const [toasts, setToasts] = useState<string[]>([]);
  const timers = useRef(new Map<string, ReturnType<typeof setTimeout>>());

  const dismiss = useCallback((text: string) => {
    clearTimeout(timers.current.get(text));
    timers.current.delete(text);
    setToasts((prev) => dismissToast(prev, text));
  }, []);

  const setStatus = useCallback(
    (text: string) => {
      if (!text) {
        timers.current.forEach(clearTimeout);
        timers.current.clear();
        setToasts([]);
        return;
      }
      clearTimeout(timers.current.get(text));
      timers.current.set(text, setTimeout(() => dismiss(text), STATUS_TOAST_MS));
      // A toast dropped by the cap keeps its timer; it fires once and finds nothing to dismiss.
      setToasts((prev) => addToast(prev, text));
    },
    [dismiss],
  );

  useEffect(() => {
    const live = timers.current;
    return () => live.forEach(clearTimeout);
  }, []);

  return { toasts, setStatus, dismiss };
}
