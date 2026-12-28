/*
 * Copyright (c) 2026 João Vitor Coelho
 * Licensed under the Business Source License 1.1 (BSL 1.1).
 * See LICENSE file in the project root for details.
 */

import {useRef, useState} from 'react';
import {Animated, type GestureResponderEvent, type GestureResponderHandlers, type HostInstance} from 'react-native';
import {haptic} from '../../host/app';
import type {FileEntryDTO} from '../../host/files';
import type {TreeDrag} from '../FileTree';

/** True when `uri` is `dir` or anything under it (path or SAF-encoded). */
export function isInside(uri: string, dir: string): boolean {
  return uri === dir || uri.startsWith(`${dir}/`) || uri.startsWith(`${dir}%2F`);
}

/** Where `uri` lives after `from` moved to `to`: itself or anything under it. Null when it was not inside. */
export function movedUri(uri: string, from: string, to: string): string | null {
  return isInside(uri, from) ? to + uri.slice(from.length) : null;
}

export type Rect = {x: number; y: number; width: number; height: number};

export type RowRect = {uri: string; entry: FileEntryDTO; parentUri: string; y: number; height: number};

/** A finger this far from where the long press started is a drag, not a tap on the menu. */
export const DRAG_SLOP = 8;

/**
 * The folder a drop at (pageX, pageY) moves `dragged` into: a folder row is itself, a file row its folder,
 * empty space in the list the root. `row` is the folder row to light up. Null when the finger is outside
 * `list` (the drag is cancelled) or the folder is `dragged` or inside it.
 */
export function dropTarget(
  rows: RowRect[],
  pageX: number,
  pageY: number,
  list: Rect,
  dragged: FileEntryDTO,
  rootUri: string,
): {dir: string; row: string | null} | null {
  if (pageX < list.x || pageX > list.x + list.width || pageY < list.y || pageY > list.y + list.height) {
    return null;
  }
  const hit = rows.find(r => pageY >= r.y && pageY < r.y + r.height);
  const dir = !hit ? rootUri : hit.entry.type === 'directory' ? hit.uri : hit.parentUri || rootUri;
  if (dragged.type === 'directory' && isInside(dir, dragged.uri)) {
    return null;
  }
  return {dir, row: rows.some(r => r.uri === dir) ? dir : null};
}

type Held = {entry: FileEntryDTO; parentUri: string; x: number; y: number; rects: RowRect[]; dragging: boolean; dir: string | null};

/**
 * Long press then drag in the Explorer. A long press lifts the row and stops the list from scrolling; moving
 * the finger past DRAG_SLOP takes the touch from the row and drags; lifting the finger without moving opens
 * the row menu. `container` must wrap the list and carry `responder`.
 */
export function useTreeDrag({
  rootUri,
  onMove,
  onMenu,
}: {
  rootUri: string;
  onMove: (entry: FileEntryDTO, dir: string) => void;
  onMenu: (entry: FileEntryDTO, parentUri: string, row: HostInstance | null) => void;
}) {
  const rows = useRef(new Map<string, {row: HostInstance; entry: FileEntryDTO; parentUri: string}>());
  const held = useRef<Held | null>(null);
  const origin = useRef<Rect>({x: 0, y: 0, width: 0, height: 0});
  const container = useRef<HostInstance>(null);
  const ghost = useRef(new Animated.ValueXY()).current;
  const [lifted, setLifted] = useState<string | null>(null);
  const [target, setTarget] = useState<string | null>(null);
  const [overRoot, setOverRoot] = useState(false);
  const [blocked, setBlocked] = useState(false);
  const [dragging, setDragging] = useState<FileEntryDTO | null>(null);

  const drop = () => {
    held.current = null;
    setLifted(null);
    setTarget(null);
    setOverRoot(false);
    setBlocked(false);
    setDragging(null);
  };

  const hold = (entry: FileEntryDTO, parentUri: string, event: GestureResponderEvent) => {
    const {pageX, pageY} = event.nativeEvent ?? {};
    if (typeof pageY !== 'number') {
      // The accessibility action: no finger to drag with, so the menu opens at once.
      onMenu(entry, parentUri, rows.current.get(entry.uri)?.row ?? null);
      return;
    }
    const now: Held = {entry, parentUri, x: pageX, y: pageY, rects: [], dragging: false, dir: null};
    held.current = now;
    setLifted(entry.uri);
    container.current?.measureInWindow((x, y, width, height) => (origin.current = {x, y, width, height}));
    rows.current.forEach((r, uri) =>
      r.row.measureInWindow?.((_x, y, _w, height) => now.rects.push({uri, entry: r.entry, parentUri: r.parentUri, y, height})),
    );
  };

  const drag: TreeDrag = {
    register: (uri, row, entry, parentUri) => {
      if (row) {
        rows.current.set(uri, {row, entry, parentUri});
      } else {
        rows.current.delete(uri);
      }
    },
    onPressOut: () => {
      const h = held.current;
      if (h && !h.dragging) {
        drop();
        onMenu(h.entry, h.parentUri, rows.current.get(h.entry.uri)?.row ?? null);
      }
    },
    lifted,
    target,
  };

  /** Points the drag at what is under the finger. */
  const aim = (e: GestureResponderEvent) => {
    const h = held.current;
    if (!h) {
      return;
    }
    const {pageX, pageY} = e.nativeEvent;
    ghost.setValue({x: pageX - origin.current.x, y: pageY - origin.current.y});
    const t = dropTarget(h.rects, pageX, pageY, origin.current, h.entry, rootUri);
    h.dir = t?.dir ?? null;
    setTarget(t?.row ?? null);
    setOverRoot(t?.dir === rootUri);
    setBlocked(!t);
  };

  const responder: GestureResponderHandlers = {
    onMoveShouldSetResponderCapture: e => {
      const h = held.current;
      if (!h || h.dragging) {
        return !!h;
      }
      const {pageX, pageY} = e.nativeEvent;
      h.dragging = Math.hypot(pageX - h.x, pageY - h.y) > DRAG_SLOP;
      return h.dragging;
    },
    onResponderGrant: () => setDragging(held.current?.entry ?? null),
    onResponderMove: aim,
    onResponderTerminationRequest: () => false,
    onResponderRelease: e => {
      // Android predicts moves, so the last one can lie past the point where the finger lifts.
      aim(e);
      const h = held.current;
      drop();
      if (!h) {
        return;
      }
      if (!h.dir) {
        haptic('reject');
      } else if (h.dir !== (h.parentUri || rootUri)) {
        haptic('confirm');
        onMove(h.entry, h.dir);
      }
    },
    onResponderTerminate: drop,
  };

  return {drag, hold, responder, container, ghost, dragging, overRoot, blocked, scrollEnabled: !lifted};
}
