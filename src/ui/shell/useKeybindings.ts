/*
 * Copyright (c) 2026 João Vitor Coelho
 * Licensed under the Business Source License 1.1 (BSL 1.1).
 * See LICENSE file in the project root for details.
 */

import { useEffect, useRef, useState } from 'react';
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

/** Hardware-keyboard shortcuts: the defaults plus the workspace's `.vscode/keybindings.json`. */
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

  return (event: HardwareKeyEvent) => {
    const chord = chordFromNativeEvent(event.nativeEvent);
    if (!chord) {
      return;
    }
    const id = commandIdForKey(chord, bindingsRef.current);
    if (id) {
      void executeCommand(id);
    }
  };
}
