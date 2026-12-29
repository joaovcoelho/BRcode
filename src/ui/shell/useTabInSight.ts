/*
 * Copyright (c) 2026 João Vitor Coelho
 * Licensed under the Business Source License 1.1 (BSL 1.1).
 * See LICENSE file in the project root for details.
 */

import {useLayoutEffect, useRef} from 'react';
import type {HostInstance, ScrollViewInstance} from 'react-native';

type Span = {x: number; width: number};

// Layout reads are rounded to whole dp.
const inside = (tab: Span, bar: Span) => tab.x >= bar.x - 1 && tab.x + tab.width <= bar.x + bar.width + 1;

/** Where the bar must be for the tab to show, the nearest such place, or null to stay: VS Code's rule in multiEditorTabsControl.doLayoutTabs. */
export function slideTo(tab: Span, bar: Span): number | null {
  const fits = tab.width <= bar.width;
  const right = tab.x + tab.width - bar.width;
  if (fits && right > bar.x + 1) {
    return right;
  }
  return tab.x < bar.x - 1 || (!fits && tab.x > bar.x + 1) ? tab.x : null;
}

/**
 * Slides the bar to the shown tab when that tab changes, is opened again or the bar's width changes.
 * `inset`: room at the bar's right end that something covers.
 * A bar the user slid stays, but a tab that was in sight stays in sight when its title or a neighbour changes.
 */
export function useTabInSight(shown: string | null, opened: number | undefined, inset: number, node: (key: string) => HostInstance | null | undefined) {
  const barRef = useRef<ScrollViewInstance>(null);
  const last = useRef<{shown: string; opened?: number; width: number; tab: Span} | null>(null);
  // Runs on every render: nothing else says that a neighbour closed or a title grew.
  useLayoutEffect(() => {
    const strip = barRef.current;
    const tabNode = shown === null ? null : node(shown);
    if (!strip || !tabNode || shown === null) {
      last.current = null;
      return;
    }
    const bar = {x: strip.scrollLeft, width: strip.clientWidth - inset};
    const tab = {x: tabNode.offsetLeft, width: tabNode.offsetWidth};
    const was = last.current;
    last.current = {shown, opened, width: bar.width, tab};
    const stays = was?.shown === shown && was.opened === opened && was.width === bar.width && !inside(was.tab, bar);
    // The content got shorter: Android leaves the bar past its end until the next touch, and then it jumps.
    const end = Math.max(0, strip.scrollWidth - strip.clientWidth);
    const x = (stays ? null : slideTo(tab, bar)) ?? (bar.x > end + 1 ? end : null);
    if (x !== null) {
      // Android runs a command before the layout of the same commit, when a new tab is not there yet.
      requestAnimationFrame(() => barRef.current?.scrollTo({x, animated: true}));
    }
  });
  return barRef;
}
