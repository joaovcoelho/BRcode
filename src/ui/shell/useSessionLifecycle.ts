/*
 * Copyright (c) 2026 João Vitor Coelho
 * Licensed under the Business Source License 1.1 (BSL 1.1).
 * See LICENSE file for details.
 */

import {useEffect, useRef} from 'react';
import {onExtHostStatus} from '../../host/extHost';
import {reportPanelStates, resetExtWebviews, type ExtWebviewDTO} from '../../host/extWebviews';

export const SESSIONS_CLOSED = 'Extensions restarted. Open sessions were closed.';

/** Tells extensions which panel is on screen, and closes the pages a stopped extension host leaves behind. */
export function useSessionLifecycle(panels: ExtWebviewDTO[], shownPanel: string | null, openViews: number, notice: (text: string) => void) {
  const handles = panels.map(p => p.handle).join('|');
  useEffect(() => reportPanelStates(shownPanel), [handles, shownPanel]);

  const open = useRef(0);
  open.current = panels.length + openViews;
  const say = useRef(notice);
  say.current = notice;
  useEffect(() => {
    let lost = false;
    return onExtHostStatus(status => {
      if (status.state === 'crashed' || status.state === 'stopped') {
        lost = lost || open.current > 0;
        if (status.state === 'crashed') {
          resetExtWebviews();
        }
      } else if (status.state === 'ready' && lost) {
        lost = false;
        say.current(SESSIONS_CLOSED);
      }
    });
  }, []);
}
