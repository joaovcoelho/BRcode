/*
 * Copyright (c) 2026 João Vitor Coelho
 * Licensed under the Business Source License 1.1 (BSL 1.1).
 * See LICENSE file in the project root for details.
 */

import {useEffect} from 'react';
import {AppState} from 'react-native';
import {create} from 'zustand';
import {toWorkspaceUri} from '../core/files';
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

export type GroupId = 0 | 1;
export const MIN_SPLIT_FRACTION = 0.1;

/** The split a portrait rotation folded away; landscape puts it back. */
type FoldedSplit = {
  second: string[];
  moved: Record<string, true>;
  active: [string | null, string | null];
  fraction: number;
};

type SplitState = {
  /** Uris shown in group 1, in strip order. Empty: one group. */
  second: string[];
  /** Uris shown only in group 1; every other tab is in group 0, in `tabs` order. A uri in `second` and not here is in both. */
  moved: Record<string, true>;
  /** The tab each group shows. */
  active: [string | null, string | null];
  /** Counts the opens in each group: opening the shown tab again must bring it back into sight. */
  opened: [number, number];
  /** Markdown tabs each group shows as a formatted page. Not persisted. */
  previews: [Record<string, true>, Record<string, true>];
  /** Group 0's share of the width left after the gap between the groups. */
  fraction: number;
  /** The page group whose buffer stays when the split ends: 1 after group 0 closed or emptied. */
  keep: GroupId;
  folded: FoldedSplit | null;
};

const NO_SPLIT: SplitState = {second: [], moved: {}, active: [null, null], opened: [0, 0], previews: [{}, {}], fraction: 0.5, keep: 0, folded: null};

/** Uris of a group in strip order. */
export function groupUris(s: Pick<EditorTabsState, 'tabs' | 'second' | 'moved'>, group: GroupId): string[] {
  return group === 1 ? s.second : s.tabs.filter(t => !s.moved[t.uri]).map(t => t.uri);
}

export const isSplit = (s: Pick<EditorTabsState, 'second'>): boolean => s.second.length > 0;

const last = (uris: string[]): string | null => uris[uris.length - 1] ?? null;

type Layout = Pick<EditorTabsState, 'tabs' | 'second' | 'moved' | 'active' | 'keep' | 'previews'>;

/** Keeps the groups valid after tabs left: each shows one of its own tabs; an emptied group 0 hands over to group 1. */
function settle(s: Layout): Partial<Layout> {
  const second = s.second.filter(uri => s.tabs.some(t => t.uri === uri));
  const moved = Object.fromEntries(Object.entries(s.moved).filter(([uri]) => second.includes(uri))) as Record<string, true>;
  const first = groupUris({tabs: s.tabs, second, moved}, 0);
  if (second.length && !first.length) {
    return {
      tabs: second.map(uri => s.tabs.find(t => t.uri === uri) as Tab),
      second: [],
      moved: {},
      active: [s.active[1] && second.includes(s.active[1]) ? s.active[1] : last(second), null],
      previews: [s.previews[1], {}],
      keep: 1,
    };
  }
  const pick = (uri: string | null, uris: string[]) => (uri && uris.includes(uri) ? uri : last(uris));
  return {
    second,
    moved: second.length ? moved : {},
    active: [pick(s.active[0], first), second.length ? pick(s.active[1], second) : null],
    previews: second.length ? s.previews : [s.previews[0], {}],
    keep: second.length ? s.keep : 0,
  };
}

type EditorTabsState = SplitState & {
  /** Workspace id these tabs belong to. Null until restored: nothing is persisted. */
  sessionId: string | null;
  /** Every open tab, whichever group shows it. */
  tabs: Tab[];
  dirty: Record<string, HotExitDirty>;
  /** Restored buffers whose file changed on disk; save is blocked until the user picks. */
  stale: Record<string, true>;
  /** Stat of each file when it was loaded, the base for a later dirty buffer. */
  bases: Record<string, FileBase>;
  /** Keep Open tabs: Close Others and Close to the Right skip them. Not persisted. */
  pinned: Record<string, true>;
  togglePin(uri: string): void;
  setPreview(uri: string, group: GroupId, on: boolean): void;
  restore(sessionId: string, saved: HotExitState | null, stale: string[]): void;
  /** Adds the tab to `group` (default 0) and makes it that group's active one. */
  open(tab: Tab, group?: GroupId): void;
  close(uri: string): void;
  /**
   * Shows the tab in `to`. It leaves its group, except when that would empty group 0: then it is
   * copied, and the file is one buffer in both groups.
   */
  moveToGroup(uri: string, to: GroupId): void;
  /** The tab leaves `group` only. True when it is still open in the other group, false when this was its last group (it is closed). */
  dropFromGroup(uri: string, group: GroupId): boolean;
  /** Ends the split: the tabs of `group` join the other group (a uri in both stays once). */
  closeGroup(group: GroupId): void;
  setFraction(fraction: number): void;
  /** Portrait: one group again, the split remembered. `focus` is the group whose tab stays shown. */
  fold(focus: GroupId): void;
  /** Landscape: puts a folded split back. False when there was none. */
  unfold(): boolean;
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

const EMPTY = {sessionId: null, tabs: [], dirty: {}, stale: {}, bases: {}, pinned: {}, ...NO_SPLIT};

function without<T>(rec: Record<string, T>, key: string): Record<string, T> {
  if (!(key in rec)) {
    return rec;
  }
  const rest = {...rec};
  delete rest[key];
  return rest;
}

/** Two unsaved texts of one file: both stay in the buffer between conflict markers. */
function joinTexts(workspace: string, mirror: string): string {
  return `<<<<<<< workspace\n${workspace}\n=======\n${mirror}\n>>>>>>> mirror\n`;
}

/** A joined buffer never matches a real file size, so every boot flags it stale until the user picks. */
const JOINED_BASE_SIZE = -1;

/**
 * A session saved before tabs were keyed by workspace uri can hold one file under both its workspace
 * and its file:// mirror uri. Folds each pair into one tab and one buffer; a file:// uri whose
 * workspace uri is not in the session stays as it is (a mirror-only file). Two different unsaved
 * texts join in one buffer that stays stale until the user picks, so save waits.
 */
function foldMirrorUris(saved: HotExitState | null, stale: string[]) {
  const inSession = new Set([...(saved?.tabs ?? []).map(t => t.uri), ...Object.keys(saved?.dirty ?? {})]);
  const fold = (raw: string) => {
    const uri = toWorkspaceUri(raw);
    return uri !== raw && inSession.has(uri) ? uri : raw;
  };
  const tabs: Tab[] = [];
  for (const t of saved?.tabs ?? []) {
    const uri = fold(t.uri);
    const at = tabs.findIndex(x => x.uri === uri);
    if (at < 0) {
      tabs.push({uri, name: t.name});
    } else if (t.uri === uri) {
      tabs[at] = {uri, name: t.name};
    }
  }
  const dirty: Record<string, HotExitDirty> = {};
  const staleUris = new Set(stale.map(fold));
  // The workspace-uri entry goes first: its text and base win.
  const entries = Object.entries(saved?.dirty ?? {}).sort(([a], [b]) => Number(fold(a) !== a) - Number(fold(b) !== b));
  for (const [raw, d] of entries) {
    const uri = fold(raw);
    const kept = dirty[uri];
    if (!kept) {
      dirty[uri] = d;
    } else if (kept.text !== d.text) {
      dirty[uri] = {...kept, text: joinTexts(kept.text, d.text), baseSize: JOINED_BASE_SIZE};
      staleUris.add(uri);
    }
  }
  return {tabs, dirty, stale: Object.fromEntries([...staleUris].map(uri => [uri, true as const]))};
}

export const useEditorTabs = create<EditorTabsState>((set, get) => ({
  ...EMPTY,
  restore: (sessionId, saved, stale) => set({...EMPTY, sessionId, ...foldMirrorUris(saved, stale)}),
  open: (tab, group = 0) =>
    set(s => {
      const tabs = s.tabs.some(t => t.uri === tab.uri) ? s.tabs : [...s.tabs, tab];
      const second = group === 1 && !s.second.includes(tab.uri) ? [...s.second, tab.uri] : s.second;
      // Opened in group 0 while only group 1 had it: it shows in both.
      const moved = group === 0 && s.moved[tab.uri] ? without(s.moved, tab.uri) : s.moved;
      const active: [string | null, string | null] = s.active[group] === tab.uri ? s.active : group === 0 ? [tab.uri, s.active[1]] : [s.active[0], tab.uri];
      const opened: [number, number] = group === 0 ? [s.opened[0] + 1, s.opened[1]] : [s.opened[0], s.opened[1] + 1];
      return {tabs, second, moved, active, opened};
    }),
  close: uri =>
    set(s => {
      const tabs = s.tabs.filter(t => t.uri !== uri);
      return {
        tabs,
        dirty: without(s.dirty, uri),
        stale: without(s.stale, uri),
        bases: without(s.bases, uri),
        pinned: without(s.pinned, uri),
        ...settle({
          ...s,
          tabs,
          second: s.second.filter(u => u !== uri),
          moved: without(s.moved, uri),
          previews: [without(s.previews[0], uri), without(s.previews[1], uri)],
        }),
      };
    }),
  moveToGroup: (uri, to) =>
    set(s => {
      if (!s.tabs.some(t => t.uri === uri)) {
        return s;
      }
      const from: GroupId = to === 1 ? 0 : 1;
      const fromUris = groupUris(s, from);
      const leaves = fromUris.includes(uri) && fromUris.length > 1;
      const second = to === 1 ? (s.second.includes(uri) ? s.second : [...s.second, uri]) : s.second.filter(u => u !== uri);
      const moved =
        to === 1 ? (leaves ? {...s.moved, [uri]: true as const} : s.moved) : without(s.moved, uri);
      const active: [string | null, string | null] = to === 1 ? [s.active[0], uri] : [uri, s.active[1]];
      // The tab keeps its mode in the group it moves to.
      const kept = leaves ? without(s.previews[from], uri) : s.previews[from];
      const gained = s.previews[from][uri] ? {...s.previews[to], [uri]: true as const} : s.previews[to];
      return settle({...s, second, moved, active, previews: to === 1 ? [kept, gained] : [gained, kept]});
    }),
  dropFromGroup: (uri, group) => {
    const s = get();
    const other = groupUris(s, group === 0 ? 1 : 0);
    if (!other.includes(uri)) {
      get().close(uri);
      return false;
    }
    const left = without(s.previews[group], uri);
    set({
      ...(group === 1
        ? settle({...s, second: s.second.filter(u => u !== uri), previews: [s.previews[0], left]})
        : settle({...s, moved: {...s.moved, [uri]: true as const}, previews: [left, s.previews[1]]})),
    });
    return true;
  },
  closeGroup: group =>
    set(s => {
      if (!isSplit(s)) {
        return s;
      }
      const first = s.tabs.filter(t => !s.moved[t.uri]);
      const second = s.second.map(uri => s.tabs.find(t => t.uri === uri) as Tab);
      const survivors = group === 1 ? first : second;
      const joining = group === 1 ? second : first;
      const merged = [...survivors, ...joining.filter(t => !survivors.some(x => x.uri === t.uri))];
      const survivorActive = s.active[group === 1 ? 0 : 1];
      return {
        tabs: merged,
        second: [],
        moved: {},
        active: [survivorActive, null],
        previews: [s.previews[group === 1 ? 0 : 1], {}],
        keep: group === 1 ? 0 : 1,
      };
    }),
  setFraction: fraction =>
    set({fraction: Number.isFinite(fraction) ? Math.min(1 - MIN_SPLIT_FRACTION, Math.max(MIN_SPLIT_FRACTION, fraction)) : 0.5}),
  fold: focus =>
    set(s =>
      isSplit(s)
        ? {
            folded: {second: s.second, moved: s.moved, active: s.active, fraction: s.fraction},
            second: [],
            moved: {},
            active: [s.active[focus], null],
            previews: [s.previews[focus], {}],
            keep: focus,
          }
        : s,
    ),
  unfold: () => {
    const s = get();
    const f = s.folded;
    if (!f) {
      return false;
    }
    const second = f.second.filter(uri => s.tabs.some(t => t.uri === uri));
    const moved = Object.fromEntries(Object.entries(f.moved).filter(([uri]) => second.includes(uri))) as Record<string, true>;
    const first = groupUris({tabs: s.tabs, second, moved}, 0);
    if (!second.length || !first.length) {
      set({folded: null});
      return false;
    }
    const current = s.active[0];
    const pick = (uri: string | null, uris: string[]) => (uri && uris.includes(uri) ? uri : last(uris));
    const onlySecond = current !== null && second.includes(current) && !first.includes(current);
    set({
      second,
      moved,
      folded: null,
      fraction: f.fraction,
      active: [pick(current && first.includes(current) ? current : f.active[0], first), onlySecond ? current : pick(f.active[1], second)],
    });
    return true;
  },
  togglePin: uri =>
    set(s => ({pinned: uri in s.pinned ? without(s.pinned, uri) : {...s.pinned, [uri]: true as const}})),
  setPreview: (uri, group, on) =>
    set(s => {
      const next = on ? {...s.previews[group], [uri]: true as const} : without(s.previews[group], uri);
      return {previews: group === 0 ? [next, s.previews[1]] : [s.previews[0], next]};
    }),
  rename: (from, to) =>
    set(s => {
      const move = <T>(rec: Record<string, T>) =>
        from in rec ? {...without(rec, from), [to.uri]: rec[from]} : rec;
      const renamed = (uri: string | null) => (uri === from ? to.uri : uri);
      return {
        tabs: s.tabs.map(t => (t.uri === from ? to : t)),
        dirty: move(s.dirty),
        stale: move(s.stale),
        bases: move(s.bases),
        pinned: move(s.pinned),
        second: s.second.map(u => renamed(u) as string),
        moved: move(s.moved),
        previews: [move(s.previews[0]), move(s.previews[1])] as EditorTabsState['previews'],
        active: [renamed(s.active[0]), renamed(s.active[1])] as [string | null, string | null],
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
