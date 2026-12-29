/*
 * Copyright (c) 2026 João Vitor Coelho
 * Licensed under the Business Source License 1.1 (BSL 1.1).
 * See LICENSE file in the project root for details.
 */

import React from 'react';
import ReactTestRenderer from 'react-test-renderer';

const keyboardListeners: Record<string, (e: {endCoordinates: {height: number}}) => void> = {};
jest.mock('react-native/Libraries/Components/Keyboard/Keyboard', () => ({
  __esModule: true,
  default: {
    addListener: (name: string, fn: (e: {endCoordinates: {height: number}}) => void) => {
      keyboardListeners[name] = fn;
      return {remove: () => delete keyboardListeners[name]};
    },
  },
}));

import {
  ACTIVITY_ICON,
  ACTIVITY_IDS,
  DEFAULT_PANEL_HEIGHT,
  EDITOR_MIN_HEIGHT,
  EXTRA_KEYS_HEIGHT,
  ICON_FONT_SIZE,
  PANEL_MAX_FRACTION,
  ACTIVITY_BAR_SIZE,
  WORKBENCH_CHROME_HEIGHT,
  PANEL_MIN_HEIGHT,
  PART_IDS,
  SIDEBAR_LANDSCAPE_MAX_FRACTION,
  SIDEBAR_MAX_WIDTH,
  SIDEBAR_PORTRAIT_FRACTION,
  WRAP_DEFAULT_ON,
  asActivityId,
  backTarget,
  clampPanelHeight,
  dismissSidebarAfterPick,
  isSecondBack,
  openExplorer,
  openSearchActivity,
  orientationOf,
  sidebarWidthPx,
  titleFor,
  toLayoutDTO,
  useKeyboardInset,
} from '../layout';

describe('layout', () => {
  test('activity and part ids match C-UI-LAYOUT', () => {
    expect(ACTIVITY_IDS).toEqual(['explorer', 'search', 'scm', 'agent', 'webviews', 'extensions']);
    expect(PART_IDS).toEqual(['activity', 'sidebar', 'editor', 'panel', 'status', 'title']);
    expect(asActivityId('scm')).toBe('scm');
    expect(asActivityId('debug')).toBe('debug');
    expect(asActivityId('nope')).toBe('explorer');
  });

  test('clamps panel height and survives bad input', () => {
    expect(clampPanelHeight(50, 800)).toBe(PANEL_MIN_HEIGHT);
    expect(clampPanelHeight(160, 800)).toBe(160);
    expect(clampPanelHeight(10_000, 800)).toBe(600);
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
      panelHeight: 600,
      activeActivity: 'explorer',
    });
    expect(orientationOf(800, 360)).toBe('landscape');
    expect(sidebarWidthPx('landscape', 1000)).toBe(
      Math.floor(1000 * SIDEBAR_LANDSCAPE_MAX_FRACTION),
    );
    expect(sidebarWidthPx('landscape', 1000) / 1000).toBeLessThanOrEqual(0.36);
  });

  test('a wide portrait screen gets the side-by-side layout, a phone does not', () => {
    expect(orientationOf(900, 1200)).toBe('landscape');
    expect(orientationOf(411, 891)).toBe('portrait');
    expect(orientationOf(839, 1000)).toBe('portrait');
    expect(sidebarWidthPx('landscape', 2560)).toBe(SIDEBAR_MAX_WIDTH);
    expect(sidebarWidthPx('portrait', 411)).toBe(Math.floor(411 * SIDEBAR_PORTRAIT_FRACTION));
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

  test('activity icons are the VS Code codicons at 24 dp', () => {
    expect(ACTIVITY_IDS.map(id => ACTIVITY_ICON[id])).toEqual([
      'files',
      'search',
      'source-control',
      'comment-discussion',
      'window',
      'extensions',
    ]);
    expect(ICON_FONT_SIZE).toBe(24);
    expect(WRAP_DEFAULT_ON).toBe(true);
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

  test('backTarget picks the topmost open layer for every combination', () => {
    const order = ['overlay', 'drawer', 'diff', 'panel'] as const;
    const flags = [false, true];
    for (const overlay of flags) {
      for (const drawer of flags) {
        for (const diff of flags) {
          for (const panel of flags) {
            const open = {overlay, drawer, diff, panel};
            expect(backTarget(open)).toBe(order.find(layer => open[layer]) ?? 'background');
          }
        }
      }
    }
  });

  test('a second Back inside the toast window exits; after the window the first Back re-arms', () => {
    expect(isSecondBack(null, 5000, 4000)).toBe(false);
    expect(isSecondBack(1000, 4999, 4000)).toBe(true);
    expect(isSecondBack(1000, 5000, 4000)).toBe(false);
  });

  test('clampPanelHeight stays within 80 px and three quarters of the window on small and tall windows', () => {
    for (const h of [320, 480, 914, 1400]) {
      for (const px of [0, 80, DEFAULT_PANEL_HEIGHT, 600, 5000]) {
        const got = clampPanelHeight(px, h);
        expect(got).toBeGreaterThanOrEqual(PANEL_MIN_HEIGHT);
        expect(got).toBeLessThanOrEqual(Math.max(PANEL_MIN_HEIGHT, h * PANEL_MAX_FRACTION));
      }
    }
  });

  test('with the keyboard shown the panel leaves 120 dp of editor plus the extra-keys row', () => {
    const reserved = WORKBENCH_CHROME_HEIGHT + EDITOR_MIN_HEIGHT + EXTRA_KEYS_HEIGHT;
    expect(EDITOR_MIN_HEIGHT).toBe(120);
    for (const [h, kb] of [
      [866, 300],
      [866, 420],
      [640, 270],
    ]) {
      const got = clampPanelHeight(400, h, kb);
      expect(got).toBeGreaterThanOrEqual(0);
      expect(h - kb - got).toBeGreaterThanOrEqual(reserved);
    }
    // A short window cannot fit both: the 88 dp bar leaves the editor under 120 dp even with the panel gone.
    expect(clampPanelHeight(400, 640, 280)).toBe(0);
    expect(640 - 280 - WORKBENCH_CHROME_HEIGHT - EXTRA_KEYS_HEIGHT).toBeLessThan(EDITOR_MIN_HEIGHT);
    // No room at all: the panel collapses rather than eat the editor.
    expect(clampPanelHeight(400, 500, 300)).toBe(0);
    // A tablet on its side: too low for both, so the one in use stays.
    expect(clampPanelHeight(400, 750, 340)).toBeLessThan(PANEL_MIN_HEIGHT);
    expect(clampPanelHeight(400, 750, 340, true)).toBeGreaterThanOrEqual(PANEL_MIN_HEIGHT);
    // The activity bar at the side takes no height.
    expect(clampPanelHeight(400, 750, 430, true, WORKBENCH_CHROME_HEIGHT - ACTIVITY_BAR_SIZE)).toBe(clampPanelHeight(400, 750, 430, true) + ACTIVITY_BAR_SIZE);
    // Room for both: typing in the panel does not take the editor's.
    expect(clampPanelHeight(400, 866, 300, true)).toBe(clampPanelHeight(400, 866, 300));
    // Room to spare: the default height is kept.
    expect(clampPanelHeight(DEFAULT_PANEL_HEIGHT, 866, 300)).toBe(DEFAULT_PANEL_HEIGHT);
    // Keyboard hidden: the plain clamp applies.
    expect(clampPanelHeight(400, 866, 0)).toBe(clampPanelHeight(400, 866));
  });

  test('useKeyboardInset is the keyboard height while shown and 0 after hide', async () => {
    const seen: number[] = [];
    function Probe() {
      seen.push(useKeyboardInset());
      return null;
    }
    let root: ReactTestRenderer.ReactTestRenderer | undefined;
    await ReactTestRenderer.act(() => {
      root = ReactTestRenderer.create(React.createElement(Probe));
    });
    expect(seen[seen.length - 1]).toBe(0);
    await ReactTestRenderer.act(() => keyboardListeners.keyboardDidShow({endCoordinates: {height: 312}}));
    expect(seen[seen.length - 1]).toBe(312);
    await ReactTestRenderer.act(() => keyboardListeners.keyboardDidHide({endCoordinates: {height: 0}}));
    expect(seen[seen.length - 1]).toBe(0);
    await ReactTestRenderer.act(() => root?.unmount());
    expect(Object.keys(keyboardListeners)).toEqual([]);
  });

  test('titleFor shows folder › file, a dirty dot, and middle-truncates long names', () => {
    expect(titleFor('demo', {name: 'index.ts', dirty: false})).toBe('demo › index.ts');
    expect(titleFor('demo', null)).toBe('demo');
    expect(titleFor('demo', {name: 'index.ts', dirty: true})).toBe('demo › index.ts •');
    const long = titleFor('demo', {name: 'a-very-long-component-file-name-for-testing.tsx', dirty: false});
    expect(long.startsWith('demo › a-very')).toBe(true);
    expect(long.endsWith('testing.tsx')).toBe(true);
    expect(long).toContain('…');
    expect(long.length).toBeLessThan('demo › a-very-long-component-file-name-for-testing.tsx'.length);
    expect(titleFor(undefined, null)).toBe('BRcode');
  });
});
