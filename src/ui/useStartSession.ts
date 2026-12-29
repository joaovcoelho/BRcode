/*
 * Copyright (c) 2026 João Vitor Coelho
 * Licensed under the Business Source License 1.1 (BSL 1.1).
 * See LICENSE file for details.
 */

import {useRef, useState} from 'react';
import {executeCommand} from '../host/commands';
import {newSessionOf, openSessionTab} from './agentSessions';
import {visibleViews, type ViewGroup, type ViewRow} from './WebviewViewsPane';

export type Starting = {group: ViewGroup; failed: boolean};

/** Starts a session of an agent: a further tab when the extension offers one, else its view with a new conversation. */
export function useStartSession(onOpen: (view: ViewRow) => void, onSelectPanel: (handle: string) => void) {
  const [starting, setStarting] = useState<Starting | null>(null);
  const running = useRef(new Set<string>());
  const start = async (group: ViewGroup) => {
    // A second tap while the first is still opening is not a second session.
    if (running.current.has(group.extensionId)) {
      return;
    }
    running.current.add(group.extensionId);
    try {
      await open(group);
    } finally {
      running.current.delete(group.extensionId);
    }
  };
  const open = async (group: ViewGroup) => {
    setStarting(null);
    const {command, opensTab} = await newSessionOf(group.extensionId);
    if (opensTab && command) {
      setStarting({group, failed: false});
      const handle = await openSessionTab(group.extensionId, command);
      setStarting(handle ? null : {group, failed: true});
      if (handle) {
        onSelectPanel(handle);
      }
      return;
    }
    // The view opens first, so a command that never settles cannot keep it closed.
    onOpen(visibleViews(group.views)[0] ?? group.views[0]);
    if (command) {
      executeCommand(command).catch(() => {});
    }
  };
  return {starting, start};
}
