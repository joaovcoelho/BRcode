/*
 * Copyright (c) 2026 João Vitor Coelho
 * Licensed under the Business Source License 1.1 (BSL 1.1).
 * See LICENSE file for details.
 */

import {useEffect, useRef} from 'react';
import {AccessibilityInfo} from 'react-native';
import {listOpenViewWebviews, setWebviewOnScreen} from '../../host/extWebviews';
import {SIGNAL_TEXT, type AgentSession} from '../agentSessions';

/** Sessions off screen that want the user. Says each new one once to a screen reader, and never moves the screen. */
export function useSessionSignals(sessions: AgentSession[], activeViewId: string | null, shownPanel: string | null): AgentSession[] {
  const shown = activeViewId ? (listOpenViewWebviews().find(w => w.viewType === activeViewId)?.handle ?? null) : shownPanel;
  useEffect(() => setWebviewOnScreen(shown), [shown]);

  const calling = sessions.filter(s => s.signal && !(s.kind === 'view' ? s.id === activeViewId : !activeViewId && s.id === shownPanel));
  const key = calling.map(s => `${s.key}=${s.signal}`).join('|');
  const said = useRef(new Set<string>());
  useEffect(() => {
    const now = new Set(key ? key.split('|') : []);
    for (const s of calling) {
      if (!said.current.has(`${s.key}=${s.signal}`)) {
        AccessibilityInfo.announceForAccessibility(`${s.title}, ${SIGNAL_TEXT[s.signal!].toLowerCase()}`);
      }
    }
    said.current = now;
    // eslint-disable-next-line react-hooks/exhaustive-deps -- key stands for calling
  }, [key]);
  return calling;
}
