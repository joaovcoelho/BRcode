/*
 * Copyright (c) 2026 João Vitor Coelho
 * Licensed under the Business Source License 1.1 (BSL 1.1).
 * See LICENSE file in the project root for details.
 */

import {useState} from 'react';
import {toggleTerminalPanel, type ActivityId, type PanelTabId} from '../layout';
import type {FeedbackPressableProps} from '../Pressable';

export type Pages = {sidebarOpen: boolean; activeActivity: ActivityId; panelOpen: boolean; panelTab: PanelTabId};
/** The bar buttons that open a page: the activity bar's, its panel button, and the title bar's Files and Terminal. */
export type PageButton = ActivityId | 'panel' | 'files' | 'terminal';
export type PagePress = Pick<FeedbackPressableProps, 'onPressIn' | 'onPressOut' | 'onPress' | 'pressRetentionOffset' | 'cancelable'>;

/** How far a finger may slide off the button and still keep the page. */
const KEEP_DP = 30;

export function pagesAfter(button: PageButton, now: Pages): Pages {
  switch (button) {
    case 'panel':
      return {...now, panelOpen: !now.panelOpen};
    case 'terminal': {
      const next = toggleTerminalPanel(now.panelOpen, now.panelTab);
      return {...now, panelOpen: next.open, panelTab: next.tab};
    }
    case 'files':
      return {...now, sidebarOpen: true, activeActivity: 'explorer'};
    default:
      return now.sidebarOpen && now.activeActivity === button
        ? {...now, sidebarOpen: false}
        : {...now, sidebarOpen: true, activeActivity: button};
  }
}

/**
 * What a held page button would show. It is only drawn: `now` changes on the lift, so nothing that follows the open
 * page (a terminal, a request, the keyboard) starts before it, and sliding away has nothing to undo.
 */
export function usePagePreview(now: Pages, keep: (next: Pages) => void) {
  const [held, setHeld] = useState<PageButton | null>(null);
  const press = (button: PageButton): PagePress => ({
    onPressIn: () => setHeld(button),
    // It can come after the next button's press in.
    onPressOut: () => setHeld(current => (current === button ? null : current)),
    onPress: () => {
      setHeld(null);
      keep(pagesAfter(button, now));
    },
    pressRetentionOffset: KEEP_DP,
    cancelable: false,
  });
  return {shown: held ? pagesAfter(held, now) : now, held: held !== null, press};
}
