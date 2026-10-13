/*
 * Copyright (c) 2026 João Vitor Coelho
 * Licensed under the Business Source License 1.1 (BSL 1.1).
 * See LICENSE file in the project root for details.
 */

export type PartId = 'activity' | 'sidebar' | 'editor' | 'panel' | 'status' | 'title';
export type ActivityId = 'explorer' | 'search' | 'scm' | 'debug' | 'extensions';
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
export const ACTIVITY_IDS: readonly ActivityId[] = [
  'explorer',
  'search',
  'scm',
  'debug',
  'extensions',
];

export const PANEL_MIN_HEIGHT = 80;
export const DEFAULT_PANEL_HEIGHT = 160;
export const PANEL_MAX_FRACTION = 0.5;
export const SIDEBAR_LANDSCAPE_MAX_FRACTION = 0.36;
export const SIDEBAR_PORTRAIT_FRACTION = 0.78;

export const ACTIVITY_LABEL: Record<ActivityId, string> = {
  explorer: 'Explorer',
  search: 'Search',
  scm: 'Source Control',
  debug: 'Run and Debug',
  extensions: 'Extensions',
};

export const ACTIVITY_GLYPH: Record<ActivityId, string> = {
  explorer: '📁',
  search: '🔍',
  scm: '⎇',
  debug: '▶',
  extensions: '🧩',
};

export const ICON_FONT_SIZE = 24;
export const WRAP_DEFAULT_ON = true;

export function orientationOf(width: number, height: number): Orientation {
  return width > height ? 'landscape' : 'portrait';
}

export function asActivityId(value: string): ActivityId {
  return (ACTIVITY_IDS as readonly string[]).includes(value) ? (value as ActivityId) : 'explorer';
}

export function clampPanelHeight(px: number, windowHeight: number): number {
  if (!Number.isFinite(px) || !Number.isFinite(windowHeight) || windowHeight <= 0) {
    return PANEL_MIN_HEIGHT;
  }
  const max = Math.max(PANEL_MIN_HEIGHT, Math.floor(windowHeight * PANEL_MAX_FRACTION));
  return Math.min(max, Math.max(PANEL_MIN_HEIGHT, Math.round(px)));
}

export function sidebarWidthPx(orientation: Orientation, windowWidth: number): number {
  if (!Number.isFinite(windowWidth) || windowWidth <= 0) {
    return 0;
  }
  const fraction =
    orientation === 'landscape' ? SIDEBAR_LANDSCAPE_MAX_FRACTION : SIDEBAR_PORTRAIT_FRACTION;
  return Math.floor(windowWidth * fraction);
}

export function toLayoutDTO(input: {
  width: number;
  height: number;
  sidebarOpen: boolean;
  panelOpen: boolean;
  panelHeight: number;
  activeActivity: string;
}): LayoutDTO {
  return {
    orientation: orientationOf(input.width, input.height),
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

export type BackTarget = 'overlay' | 'drawer' | 'diff' | 'panel' | 'background';

/** Hardware Back closes the topmost layer; with none open the app backgrounds (R2). */
export function backTarget(open: {
  overlay: boolean;
  drawer: boolean;
  diff: boolean;
  panel: boolean;
}): BackTarget {
  if (open.overlay) {
    return 'overlay';
  }
  if (open.drawer) {
    return 'drawer';
  }
  if (open.diff) {
    return 'diff';
  }
  return open.panel ? 'panel' : 'background';
}
