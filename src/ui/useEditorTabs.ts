/*
 * Copyright (c) 2026 João Vitor Coelho
 * Licensed under the Business Source License 1.1 (BSL 1.1).
 * See LICENSE file in the project root for details.
 */

import {useEffect} from 'react';
import {AppState} from 'react-native';
import {create} from 'zustand';
import {
  flushHotExit,
  scheduleHotExit,
  type FileBase,
  type HotExitDirty,
  type HotExitState,
  type HotExitTab,
} from '../host/hotExit';
import {useWorkspaceStore} from '../services/workspaceStore';

// Open tabs and their unsaved buffers. The active buffer's text lives in the Monaco
// WebView and streams here as `bufferText`; inactive dirty tabs keep theirs in `dirty`.

export type Tab = HotExitTab;

// Same test as host/workingCopy isUntitled, which would pull TurboModules into this store.
const isUntitled = (uri: string) => uri.startsWith('untitled:');

type EditorTabsState = {
  /** Workspace id these tabs belong to. Null until restored: nothing is persisted. */
  sessionId: string | null;
  tabs: Tab[];
  dirty: Record<string, HotExitDirty>;
  /** Restored buffers whose file changed on disk; save is blocked until the user picks. */
  stale: Record<string, true>;
  /** Stat of each file when it was loaded, the base for a later dirty buffer. */
  bases: Record<string, FileBase>;
  /** Keep Open tabs: Close Others and Close to the Right skip them. Not persisted. */
  pinned: Record<string, true>;
  togglePin(uri: string): void;
  restore(sessionId: string, saved: HotExitState | null, stale: string[]): void;
  open(tab: Tab): void;
  close(uri: string): void;
  rename(from: string, to: Tab): void;
  setBase(uri: string, base: FileBase | null): void;
  setText(uri: string, text: string): void;
  /** Saved, or reloaded from disk: the buffer is clean. */
  saved(uri: string): void;
  /**
   * A save of `text` finished and the file now stats as `base`. `before` is the buffer entry when
   * the save started: a newer one (typed during the save) stays dirty, rebased on `base` (#1, #28).
   */
  saveDone(uri: string, text: string, before: HotExitDirty | undefined, base: FileBase | null): void;
  keepEdits(uri: string, base: FileBase | null): void;
  /** The file changed on disk under a dirty buffer: save is blocked until the user picks. */
  markStale(uri: string): void;
  reset(): void;
};

const EMPTY = {sessionId: null, tabs: [], dirty: {}, stale: {}, bases: {}, pinned: {}};

function without<T>(rec: Record<string, T>, key: string): Record<string, T> {
  if (!(key in rec)) {
    return rec;
  }
  const rest = {...rec};
  delete rest[key];
  return rest;
}

export const useEditorTabs = create<EditorTabsState>((set, get) => ({
  ...EMPTY,
  restore: (sessionId, saved, stale) =>
    set({
      ...EMPTY,
      sessionId,
      tabs: saved?.tabs ?? [],
      dirty: saved?.dirty ?? {},
      stale: Object.fromEntries(stale.map(uri => [uri, true as const])),
    }),
  open: tab =>
    set(s => (s.tabs.some(t => t.uri === tab.uri) ? s : {tabs: [...s.tabs, tab]})),
  close: uri =>
    set(s => ({
      tabs: s.tabs.filter(t => t.uri !== uri),
      dirty: without(s.dirty, uri),
      stale: without(s.stale, uri),
      bases: without(s.bases, uri),
      pinned: without(s.pinned, uri),
    })),
  togglePin: uri =>
    set(s => ({pinned: uri in s.pinned ? without(s.pinned, uri) : {...s.pinned, [uri]: true as const}})),
  rename: (from, to) =>
    set(s => {
      const move = <T>(rec: Record<string, T>) =>
        from in rec ? {...without(rec, from), [to.uri]: rec[from]} : rec;
      return {
        tabs: s.tabs.map(t => (t.uri === from ? to : t)),
        dirty: move(s.dirty),
        stale: move(s.stale),
        bases: move(s.bases),
        pinned: move(s.pinned),
      };
    }),
  setBase: (uri, base) =>
    set(s => (base ? {bases: {...s.bases, [uri]: base}} : {bases: without(s.bases, uri)})),
  setText: (uri, text) =>
    set(s => {
      if (!s.tabs.some(t => t.uri === uri)) {
        return s;
      }
      const prev = s.dirty[uri];
      const base = s.bases[uri];
      return {
        dirty: {
          ...s.dirty,
          [uri]: {
            text,
            baseSize: prev?.baseSize ?? base?.size ?? 0,
            baseMtime: prev ? prev.baseMtime : (base?.mtime ?? null),
          },
        },
      };
    }),
  saved: uri => set(s => ({dirty: without(s.dirty, uri), stale: without(s.stale, uri)})),
  saveDone: (uri, text, before, base) => {
    const d = get().dirty[uri];
    get().setBase(uri, base);
    if (!d || d === before || d.text === text) {
      get().saved(uri);
    } else {
      get().keepEdits(uri, base);
    }
  },
  keepEdits: (uri, base) =>
    set(s => {
      const d = s.dirty[uri];
      return {
        stale: without(s.stale, uri),
        dirty: d
          ? {...s.dirty, [uri]: {...d, baseSize: base?.size ?? d.baseSize, baseMtime: base?.mtime ?? null}}
          : s.dirty,
      };
    }),
  markStale: uri => set(s => (s.tabs.some(t => t.uri === uri) ? {stale: {...s.stale, [uri]: true}} : s)),
  reset: () => set(EMPTY),
}));

function persist(): void {
  const {sessionId, tabs, dirty} = useEditorTabs.getState();
  if (!sessionId) {
    return;
  }
  // ponytail: untitled buffers are not persisted (their names are reissued per process); persist when untitled numbering survives restarts.
  const active = useWorkspaceStore.getState().selectedUri;
  scheduleHotExit(
    sessionId,
    {
      tabs: tabs.filter(t => !isUntitled(t.uri)),
      activeUri: active && !isUntitled(active) ? active : null,
      dirty: Object.fromEntries(Object.entries(dirty).filter(([uri]) => !isUntitled(uri))),
    },
    // Android pauses JS timers in the background: write now.
    AppState.currentState !== 'active',
  );
}

/** Writes the session on every tab/buffer/selection change and flushes when the app leaves the foreground. */
export function useHotExit(): void {
  useEffect(() => {
    const offTabs = useEditorTabs.subscribe(persist);
    const offWorkspace = useWorkspaceStore.subscribe((s, prev) => {
      if (s.selectedUri !== prev.selectedUri) {
        persist();
      }
    });
    const sub = AppState.addEventListener('change', next => {
      if (next !== 'active') {
        persist();
        void flushHotExit();
      }
    });
    return () => {
      offTabs();
      offWorkspace();
      sub.remove();
    };
  }, []);
}
