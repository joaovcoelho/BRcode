/*
 * Copyright (c) 2026 João Vitor Coelho
 * Licensed under the Business Source License 1.1 (BSL 1.1).
 * See LICENSE file in the project root for details.
 */

import {
  ACTIVITY_GLYPH,
  ACTIVITY_IDS,
  DEFAULT_PANEL_HEIGHT,
  ICON_FONT_SIZE,
  PANEL_MIN_HEIGHT,
  PART_IDS,
  SIDEBAR_LANDSCAPE_MAX_FRACTION,
  WRAP_DEFAULT_ON,
  asActivityId,
  backTarget,
  clampPanelHeight,
  dismissSidebarAfterPick,
  openExplorer,
  openSearchActivity,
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

  test('search activity helper opens search', () => {
    const next = openSearchActivity(
      toLayoutDTO({
        width: 360,
        height: 800,
        sidebarOpen: false,
        panelOpen: false,
        panelHeight: DEFAULT_PANEL_HEIGHT,
        activeActivity: 'explorer',
      }),
    );
    expect(next.activeActivity).toBe('search');
    expect(next.sidebarOpen).toBe(true);
  });

  test('portrait pick dismisses sidebar; landscape keeps it', () => {
    expect(dismissSidebarAfterPick('portrait', true)).toBe(false);
    expect(dismissSidebarAfterPick('landscape', true)).toBe(true);
  });

  test('activity glyphs are distinct and larger than punctuation-only chrome', () => {
    const glyphs = ACTIVITY_IDS.map(id => ACTIVITY_GLYPH[id]);
    expect(new Set(glyphs).size).toBe(5);
    expect(ICON_FONT_SIZE).toBeGreaterThanOrEqual(24);
    expect(WRAP_DEFAULT_ON).toBe(true);
    expect(glyphs).not.toEqual(['☰', '⌕', '⎇', '▷', '▦']);
  });

  test('Back closes one layer at a time, then backgrounds instead of finishing', () => {
    const all = {overlay: true, drawer: true, diff: true, panel: true};
    // Palette open over everything: only the overlay closes.
    expect(backTarget(all)).toBe('overlay');
    expect(backTarget({...all, overlay: false})).toBe('drawer');
    expect(backTarget({overlay: false, drawer: false, diff: true, panel: true})).toBe('diff');
    expect(backTarget({overlay: false, drawer: false, diff: false, panel: true})).toBe('panel');
    expect(backTarget({overlay: false, drawer: false, diff: false, panel: false})).toBe(
      'background',
    );
  });
});
