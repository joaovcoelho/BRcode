/*
 * Copyright (c) 2026 João Vitor Coelho
 * Licensed under the Business Source License 1.1 (BSL 1.1).
 * See LICENSE file in the project root for details.
 */

import { useEffect, useMemo, useRef, useState } from 'react';
import { executeCommand } from '../../host/commands';
import { read } from '../../host/files';
import {
  chordFromNativeEvent,
  commandIdForKey,
  DEFAULT_KEYBINDINGS,
  mergeKeybindings,
  parseKeybindings,
  type Keybinding,
} from '../../host/keybindings';
import { getWorkspaceIdentity } from '../../host/workspace';

type HardwareKeyEvent = {
  nativeEvent: {
    key?: string;
    ctrlKey?: boolean;
    metaKey?: boolean;
    altKey?: boolean;
    shiftKey?: boolean;
  };
};

/** Keyboard shortcuts of the app: the defaults plus the workspace's `.vscode/keybindings.json`. */
export function useKeybindings(workspaceUri: string | null) {
  const [bindings, setBindings] = useState<Keybinding[]>(DEFAULT_KEYBINDINGS);
  const bindingsRef = useRef(bindings);
  bindingsRef.current = bindings;

  useEffect(() => {
    if (!workspaceUri) {
      setBindings(DEFAULT_KEYBINDINGS);
      return;
    }
    const identity = getWorkspaceIdentity();
    const root = identity?.posixRoot?.replace(/\/$/, '');
    if (!root) {
      return;
    }
    void read(`${root}/.vscode/keybindings.json`)
      .then(({text}) => {
        setBindings(mergeKeybindings(DEFAULT_KEYBINDINGS, parseKeybindings(text)));
      })
      .catch(() => {
        setBindings(DEFAULT_KEYBINDINGS);
      });
  }, [workspaceUri]);

  /** Runs the app's command for a chord such as `ctrl+s`; false when it has none. */
  const runChord = (chord: string): boolean => {
    const id = chord ? commandIdForKey(chord, bindingsRef.current) : undefined;
    if (id) {
      void executeCommand(id);
    }
    return !!id;
  };
  const chords = useMemo(() => bindings.map(row => row.key.trim().toLowerCase()), [bindings]);
  return {bindings, runChord, chords, onHardwareKey: (event: HardwareKeyEvent) => void runChord(chordFromNativeEvent(event.nativeEvent))};
}
