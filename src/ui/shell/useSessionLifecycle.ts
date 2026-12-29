/*
 * Copyright (c) 2026 João Vitor Coelho
 * Licensed under the Business Source License 1.1 (BSL 1.1).
 * See LICENSE file for details.
 */

import {useEffect, useRef} from 'react';
import {onExtHostStatus} from '../../host/extHost';
import {reportPanelStates, resetExtWebviews, type ExtWebviewDTO} from '../../host/extWebviews';

export const SESSIONS_CLOSED = 'Extensions restarted. Open sessions were closed.';

/** Tells extensions which panel is on screen, and closes the panels and `sessionViews` a stopped extension host leaves behind. */
export function useSessionLifecycle(
  panels: ExtWebviewDTO[],
  shownPanel: string | null,
  sessionViews: string[],
  closeView: (viewType: string) => void,
  notice: (text: string) => void,
) {
  const handles = panels.map(p => p.handle).join('|');
  useEffect(() => reportPanelStates(shownPanel), [handles, shownPanel]);

  const latest = useRef({panels, sessionViews, closeView, notice});
  latest.current = {panels, sessionViews, closeView, notice};
  useEffect(() => {
    let lost = false;
    return onExtHostStatus(status => {
      if (status.state === 'crashed' || status.state === 'stopped') {
        const now = latest.current;
        lost = lost || now.panels.length + now.sessionViews.length > 0;
        now.sessionViews.forEach(now.closeView);
        resetExtWebviews();
      } else if (status.state === 'ready' && lost) {
        lost = false;
        latest.current.notice(SESSIONS_CLOSED);
      }
    });
  }, []);
}
