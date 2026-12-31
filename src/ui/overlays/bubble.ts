/*
 * Copyright (c) 2026 João Vitor Coelho
 * Licensed under the Business Source License 1.1 (BSL 1.1).
 * See LICENSE file in the project root for details.
 */

import {useSyncExternalStore} from 'react';

/** Window dp. */
export type Rect = {x: number; y: number; width: number; height: number};
/** The screen edge the asking panel comes from; 'none' is a full page. */
export type BubbleSide = 'left' | 'right' | 'bottom' | 'none';
export type BubbleSpec = {side: BubbleSide; panel: Rect; label: string; spoken: string; onPress: () => void; field?: Rect};
export type Bubble = BubbleSpec & {id: number};
export type Size = {width: number; height: number};
export type Tail = 'left' | 'right' | 'up' | 'down' | null;
export type Placed = {x: number; y: number; tail: Tail; tailAt: number; reach: number; inside: boolean; origin: [number, number, number]};

export const GAP = 6;
export const MARGIN = 8;
const HOVER_WIDTH = 0.1;
const HOVER_HEIGHT = 0.075;
const SAMPLES = 32;

let bubble: Bubble | null = null;
let obstacles: {[key: string]: Rect} = {};
let room = 0;
let lastId = 0;
const listeners = new Set<() => void>();
const emit = () => listeners.forEach(listener => listener());

function subscribe(listener: () => void): () => void {
  listeners.add(listener);
  return () => {
    listeners.delete(listener);
  };
}

export const getBubble = (): Bubble | null => bubble;

/** Shows one bubble; the same spoken name again only updates it. Returns its id. */
export function showBubble(spec: BubbleSpec): number {
  bubble = {...spec, id: bubble?.spoken === spec.spoken ? bubble.id : ++lastId};
  emit();
  return bubble.id;
}

/** Without an id, closes whatever bubble is up. */
export function dismissBubble(id?: number): void {
  if (bubble && (id === undefined || bubble.id === id)) {
    bubble = null;
    room = 0;
    emit();
  }
}

/** The field moved; null, or a place outside the panel, takes the bubble away. */
export function moveBubbleField(id: number, field: Rect | null): void {
  if (bubble?.id !== id) {
    return;
  }
  const {panel} = bubble;
  if (!field || field.y + field.height <= panel.y || field.y >= panel.y + panel.height) {
    dismissBubble(id);
  } else {
    showBubble({...bubble, field});
  }
}

/** Something on screen that the bubble must go above, such as a chip or a card. */
export function setBubbleObstacle(key: string, rect: Rect | null): void {
  const next = {...obstacles};
  if (rect) {
    next[key] = rect;
  } else {
    delete next[key];
  }
  obstacles = next;
  emit();
}

export function setBubbleRoom(next: number): void {
  if (next !== room) {
    room = next;
    emit();
  }
}

export const useBubble = (): Bubble | null => useSyncExternalStore(subscribe, getBubble);
export const useBubbleObstacles = () => useSyncExternalStore(subscribe, () => obstacles);
/** Empty room a list leaves at its end while the bubble sits inside it. */
export const useBubbleRoom = (): number => useSyncExternalStore(subscribe, () => room);

const clamp = (value: number, min: number, max: number) => Math.max(min, Math.min(max, value));

export function place(spec: BubbleSpec, pill: Size, window: Size, keyboardTop: number, avoid: Rect[] = []): Placed {
  const {side, panel, field} = spec;
  const {width: w, height: h} = pill;
  const floor = Math.min(keyboardTop, panel.y + panel.height);
  const right = Math.min(window.width, panel.x + panel.width);
  const midX = field ? field.x + field.width / 2 : 0;
  const along = (x: number) => (field ? clamp(midX - x, h / 2, w - h / 2) : w / 2);
  const beside =
    side === 'left' ? window.width - right >= w + GAP + MARGIN : side === 'right' && panel.x >= w + GAP + MARGIN;
  let x: number;
  let y: number;
  let tail: Tail = null;
  let tailAt = h / 2;
  let inside = false;
  if (beside) {
    x = side === 'left' ? right + GAP : panel.x - GAP - w;
    y = field ? Math.min(field.y + field.height / 2 - h / 2, keyboardTop - h) : floor - MARGIN - h;
    tail = side === 'left' ? 'left' : 'right';
  } else if (side === 'bottom' && panel.y >= h + GAP + MARGIN) {
    x = field ? clamp(midX - w / 2, MARGIN, window.width - MARGIN - w) : window.width - MARGIN - w;
    y = Math.min(panel.y - GAP - h, keyboardTop - MARGIN - h);
    tail = 'down';
    tailAt = along(x);
  } else {
    inside = true;
    x = right - MARGIN - w;
    y = floor - MARGIN - h;
    if (field) {
      x = clamp(midX - w / 2, panel.x + MARGIN, x);
      const above = field.y - GAP - h;
      tail = above >= panel.y ? 'down' : 'up';
      y = tail === 'down' ? above : field.y + field.height + GAP;
      tailAt = along(x);
    }
  }
  for (const o of [...avoid].sort((a, b) => b.y - a.y)) {
    if (x < o.x + o.width && x + w > o.x && y < o.y + o.height && y + h > o.y) {
      y = o.y - MARGIN - h;
    }
  }
  const reach = GAP + HOVER_WIDTH * Math.min(w, h);
  const origins: {[t in Exclude<Tail, null>]: [number, number]} = {
    left: [-reach, tailAt],
    right: [w + reach, tailAt],
    down: [tailAt, h + reach],
    up: [tailAt, -reach],
  };
  const [ox, oy] = tail ? origins[tail] : [w / 2, h];
  return {x, y, tail, tailAt, reach, inside, origin: [ox, oy, 0]};
}

/** One round of the closed oval, as a share of the pill's shorter drawn side. */
export function hoverPath(pillWidth: number, pillHeight: number): {x: number; y: number}[] {
  const short = Math.min(pillWidth, pillHeight);
  return Array.from({length: SAMPLES + 1}, (_, i) => {
    const angle = (i / SAMPLES) * 2 * Math.PI;
    return {x: (Math.cos(angle) * short * HOVER_WIDTH) / 2, y: (Math.sin(angle) * short * HOVER_HEIGHT) / 2};
  });
}

/** The tail: two drops, centres from the pill's corner. The far one touches the panel or field, each overlaps the next, the near one the pill. */
export function tailDrops({tail, tailAt, reach}: Placed, {width, height}: Size): {x: number; y: number; size: number}[] {
  const far = height / 5;
  const near = height / 3;
  return [
    {size: far, out: reach - far / 2},
    {size: near, out: near / 8},
  ].map(({size, out}) => ({
    size,
    x: tail === 'left' ? -out : tail === 'right' ? width + out : tailAt,
    y: tail === 'up' ? -out : tail === 'down' ? height + out : tailAt,
  }));
}
