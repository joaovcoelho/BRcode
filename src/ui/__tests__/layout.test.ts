/*
 * Copyright (c) 2026 João Vitor Coelho
 * Licensed under the Business Source License 1.1 (BSL 1.1).
 * See LICENSE file in the project root for details.
 */

import {
  ACTIVITY_IDS,
  DEFAULT_PANEL_HEIGHT,
  PANEL_MIN_HEIGHT,
  PART_IDS,
  SIDEBAR_LANDSCAPE_MAX_FRACTION,
  asActivityId,
  clampPanelHeight,
  openExplorer,
  orientationOf,
  sidebarWidthPx,
  toLayoutDTO,
} from '../layout';

describe('layout', () => {
  test('activity and part ids match C-UI-LAYOUT', () => {
    expect(ACTIVITY_IDS).toEqual(['explorer', 'search', 'scm', 'debug', 'extensions']);
    expect(PART_IDS).toEqual(['activity', 'sidebar', 'editor', 'panel', 'status', 'title']);
    expect(asActivityId('scm')).toBe('scm');
    expect(asActivityId('nope')).toBe('explorer');
  });

  test('clamps panel height and survives bad input', () => {
    expect(clampPanelHeight(50, 800)).toBe(PANEL_MIN_HEIGHT);
    expect(clampPanelHeight(160, 800)).toBe(160);
    expect(clampPanelHeight(10_000, 800)).toBe(400);
    expect(clampPanelHeight(Number.NaN, 800)).toBe(PANEL_MIN_HEIGHT);
    expect(clampPanelHeight(200, 0)).toBe(PANEL_MIN_HEIGHT);
    expect(clampPanelHeight(200, Number.NaN)).toBe(PANEL_MIN_HEIGHT);
  });

  test('LayoutDTO round-trip uses only registry fields', () => {
    const dto = toLayoutDTO({
      width: 360,
      height: 800,
      sidebarOpen: false,
      panelOpen: false,
      panelHeight: 99_999,
      activeActivity: 'explorer',
    });
    expect(Object.keys(dto).sort()).toEqual([
      'activeActivity',
      'orientation',
      'panelHeight',
      'panelOpen',
      'sidebarOpen',
    ]);
    expect(dto).toEqual({
      orientation: 'portrait',
      sidebarOpen: false,
      panelOpen: false,
      panelHeight: 400,
      activeActivity: 'explorer',
    });
    expect(orientationOf(800, 360)).toBe('landscape');
    expect(sidebarWidthPx('landscape', 1000)).toBe(
      Math.floor(1000 * SIDEBAR_LANDSCAPE_MAX_FRACTION),
    );
    expect(sidebarWidthPx('landscape', 1000) / 1000).toBeLessThanOrEqual(0.36);
  });

  test('burger maps to explorer with sidebar open', () => {
    const next = openExplorer(
      toLayoutDTO({
        width: 360,
        height: 800,
        sidebarOpen: false,
        panelOpen: false,
        panelHeight: DEFAULT_PANEL_HEIGHT,
        activeActivity: 'search',
      }),
    );
    expect(next.activeActivity).toBe('explorer');
    expect(next.sidebarOpen).toBe(true);
  });
});
