/*
 * Copyright (c) 2026 João Vitor Coelho
 * Licensed under the Business Source License 1.1 (BSL 1.1).
 * See LICENSE file in the project root for details.
 */

import {useEffect, useState} from 'react';
import {Keyboard} from 'react-native';
import type {IconName} from './icons';

export type PartId = 'activity' | 'sidebar' | 'editor' | 'panel' | 'status' | 'title';
export type ActivityId = 'explorer' | 'search' | 'scm' | 'debug' | 'extensions' | 'agent' | 'webviews' | 'remote';
export type Orientation = 'portrait' | 'landscape';

export type LayoutDTO = {
  orientation: Orientation;
  sidebarOpen: boolean;
  panelOpen: boolean;
  panelHeight: number;
  activeActivity: ActivityId;
};

export const PART_IDS: readonly PartId[] = [
  'activity',
  'sidebar',
  'editor',
  'panel',
  'status',
  'title',
];
/** Activities in the activity bar, in VS Code order. 'debug' and 'remote' are drawers only. */
export const ACTIVITY_IDS: readonly ActivityId[] = [
  'explorer',
  'search',
  'scm',
  'agent',
  'webviews',
  'extensions',
];

export const PANEL_MIN_HEIGHT = 80;
/** The terminal's two tab rows and a few lines. */
export const PANEL_TYPING_HEIGHT = 180;
export const DEFAULT_PANEL_HEIGHT = 160;
export const PANEL_MAX_FRACTION = 0.75;
/** Initial panel height as a share of the usable window height; the drag handle changes it. */
export const DEFAULT_PANEL_FRACTION = 0.4;
/** Panel tabs + cwd line + input row: what the terminal text does not get. */
export const TERM_CHROME_HEIGHT = 128;
/** KTD14: with the keyboard up the editor keeps this much height, plus the two-row extra-keys bar. */
export const EDITOR_MIN_HEIGHT = 120;
export const EXTRA_KEYS_HEIGHT = 88;
/** Portrait activity-bar height / landscape rail width: 48 dp targets around 24 dp glyphs (U6). */
export const ACTIVITY_BAR_SIZE = 48;
export const STATUS_BAR_HEIGHT = 24;
export const TITLE_BAR_HEIGHT = 48;
export const TAB_BAR_HEIGHT = 40;
/** Title bar, editor tabs, status bar and portrait activity bar. Zoom never changes these four heights. */
export const WORKBENCH_CHROME_HEIGHT = TITLE_BAR_HEIGHT + TAB_BAR_HEIGHT + STATUS_BAR_HEIGHT + ACTIVITY_BAR_SIZE;
export const TITLE_FILE_MAX = 32;
export const SIDEBAR_LANDSCAPE_MAX_FRACTION = 0.36;
export const SIDEBAR_PORTRAIT_FRACTION = 0.78;
/** Android's expanded width class: from here the sidebar sits beside the editor even in portrait. */
export const WIDE_MIN_WIDTH = 840;
/** Caps the side-by-side sidebar on tablets and external displays. */
export const SIDEBAR_MAX_WIDTH = 420;

export const ACTIVITY_LABEL: Record<ActivityId, string> = {
  explorer: 'Explorer',
  search: 'Search',
  scm: 'Source Control',
  debug: 'Run and Debug',
  extensions: 'Extensions',
  agent: 'Agent',
  webviews: 'Extension Views',
  remote: 'Remote Explorer',
};

export const ACTIVITY_ICON: Record<ActivityId, IconName> = {
  explorer: 'files',
  search: 'search',
  scm: 'source-control',
  debug: 'debug-alt',
  extensions: 'extensions',
  agent: 'comment-discussion',
  webviews: 'window',
  remote: 'remote',
};

export const ICON_FONT_SIZE = 24;
export const WRAP_DEFAULT_ON = true;

/** 'landscape' is the side-by-side layout: a landscape screen or a wide one (WIDE_MIN_WIDTH). */
export function orientationOf(width: number, height: number): Orientation {
  return width > height || width >= WIDE_MIN_WIDTH ? 'landscape' : 'portrait';
}

export function asActivityId(value: string): ActivityId {
  return [...ACTIVITY_IDS, 'debug', 'remote'].includes(value as ActivityId) ? (value as ActivityId) : 'explorer';
}

/**
 * `windowHeight` is the safe-area content height. With the keyboard shown the panel also yields
 * to a minimum editor height plus the extra-keys bar (KTD14), even below PANEL_MIN_HEIGHT.
 * `chrome`: the bars above and below, without the activity bar where it is at the side.
 * While the user types in the panel (`typing`) it keeps room for some lines, and the editor yields.
 */
export function clampPanelHeight(px: number, windowHeight: number, keyboardHeight = 0, typing = false, chrome = WORKBENCH_CHROME_HEIGHT): number {
  if (!Number.isFinite(px) || !Number.isFinite(windowHeight) || windowHeight <= 0) {
    return PANEL_MIN_HEIGHT;
  }
  const max = Math.max(PANEL_MIN_HEIGHT, Math.floor(windowHeight * PANEL_MAX_FRACTION));
  const height = Math.min(max, Math.max(PANEL_MIN_HEIGHT, Math.round(px)));
  if (!(keyboardHeight > 0)) {
    return height;
  }
  const free = windowHeight - keyboardHeight - chrome - EXTRA_KEYS_HEIGHT;
  const room = Math.max(free - EDITOR_MIN_HEIGHT, typing ? Math.min(free, PANEL_TYPING_HEIGHT) : 0);
  return Math.max(0, Math.min(height, Math.floor(room)));
}

/** Soft-keyboard height in dp, 0 when hidden. Edge-to-edge disables adjustResize (KTD14). */
export function useKeyboardInset(): number {
  const [height, setHeight] = useState(0);
  useEffect(() => {
    const show = Keyboard.addListener('keyboardDidShow', e => setHeight(e.endCoordinates.height));
    const hide = Keyboard.addListener('keyboardDidHide', () => setHeight(0));
    return () => {
      show.remove();
      hide.remove();
    };
  }, []);
  return height;
}

function middleTruncate(text: string, max: number): string {
  if (text.length <= max) {
    return text;
  }
  const head = Math.ceil((max - 1) / 2);
  return `${text.slice(0, head)}…${text.slice(text.length - (max - 1 - head))}`;
}

/** Title bar text: `folder › file` (dirty dot after the file), just `folder` with no file open. */
export function titleFor(
  folder: string | null | undefined,
  activeFile: {name: string; dirty: boolean} | null | undefined,
): string {
  const base = folder || 'BRcode';
  if (!activeFile) {
    return base;
  }
  return `${base} › ${middleTruncate(activeFile.name, TITLE_FILE_MAX)}${activeFile.dirty ? ' •' : ''}`;
}

export function sidebarWidthPx(orientation: Orientation, windowWidth: number): number {
  if (!Number.isFinite(windowWidth) || windowWidth <= 0) {
    return 0;
  }
  const fraction =
    orientation === 'landscape' ? SIDEBAR_LANDSCAPE_MAX_FRACTION : SIDEBAR_PORTRAIT_FRACTION;
  return orientation === 'landscape'
    ? Math.min(Math.floor(windowWidth * fraction), SIDEBAR_MAX_WIDTH)
    : Math.floor(windowWidth * fraction);
}

export function toLayoutDTO(input: {
  width: number;
  height: number;
  sidebarOpen: boolean;
  panelOpen: boolean;
  panelHeight: number;
  activeActivity: string;
  mode?: 'code' | 'agent';
}): LayoutDTO {
  const byMode = input.mode === 'code' ? 'landscape' : 'portrait';
  return {
    orientation: input.mode ? byMode : orientationOf(input.width, input.height),
    sidebarOpen: input.sidebarOpen,
    panelOpen: input.panelOpen,
    panelHeight: clampPanelHeight(input.panelHeight, input.height),
    activeActivity: asActivityId(input.activeActivity),
  };
}

export function openExplorer(layout: LayoutDTO): LayoutDTO {
  return { ...layout, activeActivity: 'explorer', sidebarOpen: true };
}

export function openSearchActivity(layout: LayoutDTO): LayoutDTO {
  return {...layout, activeActivity: 'search', sidebarOpen: true};
}

export function dismissSidebarAfterPick(
  orientation: Orientation,
  sidebarOpen: boolean,
): boolean {
  return orientation === 'portrait' ? false : sidebarOpen;
}

export type BackTarget = 'overlay' | 'drawer' | 'diff' | 'panel' | 'agents' | 'background';

/**
 * Hardware Back closes the topmost layer; with none open it is the exit gesture (see isSecondBack).
 * 'overlay' covers popup menus, sheets, dialogs and today's Settings modal.
 */
export function backTarget(open: {
  overlay: boolean;
  drawer: boolean;
  diff: boolean;
  panel: boolean;
  /** The Agents Window is open, or shows a file it opened. */
  agents?: boolean;
}): BackTarget {
  if (open.overlay) {
    return 'overlay';
  }
  if (open.drawer) {
    return 'drawer';
  }
  if (open.agents) {
    return open.panel ? 'panel' : 'agents';
  }
  if (open.diff) {
    return 'diff';
  }
  return open.panel ? 'panel' : 'background';
}

/** On the plain editor the first Back arms an exit toast; a Back inside its window exits. */
export function isSecondBack(armedAt: number | null, now: number, windowMs: number): boolean {
  return armedAt !== null && now - armedAt < windowMs;
}

export const PANEL_TABS = ['terminal', 'problems', 'output', 'debug', 'testing'] as const;
export type PanelTabId = (typeof PANEL_TABS)[number];

export function toggleTerminalPanel(
  open: boolean,
  tab: PanelTabId,
): {open: boolean; tab: PanelTabId} {
  if (open && tab === 'terminal') {
    return {open: false, tab};
  }
  return {open: true, tab: 'terminal'};
}
