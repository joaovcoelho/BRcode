/*
 * Copyright (c) 2026 João Vitor Coelho
 * Licensed under the Business Source License 1.1 (BSL 1.1).
 * See LICENSE file in the project root for details.
 */

export type Keybinding = {key: string; command: string};

export const DEFAULT_KEYBINDINGS: Keybinding[] = [
  {key: 'ctrl+s', command: 'workbench.action.files.save'},
  {key: 'ctrl+p', command: 'workbench.action.quickOpen'},
  {key: 'ctrl+shift+p', command: 'workbench.action.showCommands'},
  {key: 'ctrl+shift+v', command: 'markdown.togglePreview'},
  {key: 'ctrl+f', command: 'actions.find'},
  {key: 'ctrl+h', command: 'editor.action.startFindReplaceAction'},
  {key: 'ctrl+g', command: 'workbench.action.gotoLine'},
  {key: 'ctrl+shift+f', command: 'workbench.action.findInFiles'},
  {key: 'ctrl+shift+h', command: 'workbench.action.replaceInFiles'},
  {key: 'ctrl+n', command: 'workbench.action.files.newFile'},
  {key: 'ctrl+w', command: 'workbench.action.closeActiveEditor'},
  {key: 'ctrl+`', command: 'workbench.action.terminal.toggleTerminal'},
  {key: 'ctrl+=', command: 'editor.action.fontZoomIn'},
  {key: 'ctrl+-', command: 'editor.action.fontZoomOut'},
];

export function parseKeybindings(raw: string): Keybinding[] {
  try {
    const parsed: unknown = JSON.parse(raw);
    if (!Array.isArray(parsed)) {
      return [];
    }
    const out: Keybinding[] = [];
    for (const row of parsed) {
      if (
        row &&
        typeof row === 'object' &&
        typeof (row as Keybinding).key === 'string' &&
        typeof (row as Keybinding).command === 'string'
      ) {
        out.push({key: (row as Keybinding).key, command: (row as Keybinding).command});
      }
    }
    return out;
  } catch {
    return [];
  }
}

export function commandIdForKey(key: string, bindings: Keybinding[] = DEFAULT_KEYBINDINGS): string | undefined {
  const want = key.trim().toLowerCase();
  const hit = bindings.find(row => row.key.toLowerCase() === want);
  return hit?.command;
}

export function chordFromNativeEvent(event: {
  key?: string;
  ctrlKey?: boolean;
  metaKey?: boolean;
  altKey?: boolean;
  shiftKey?: boolean;
}): string {
  const key = (event.key ?? '').trim().toLowerCase();
  if (!key || key === 'control' || key === 'ctrl' || key === 'shift' || key === 'alt' || key === 'meta') {
    return '';
  }
  const parts: string[] = [];
  if (event.ctrlKey || event.metaKey) {
    parts.push('ctrl');
  }
  if (event.shiftKey) {
    parts.push('shift');
  }
  if (event.altKey) {
    parts.push('alt');
  }
  parts.push(key === ' ' ? 'space' : key);
  return parts.join('+');
}

export function mergeKeybindings(...layers: Keybinding[][]): Keybinding[] {
  const map = new Map<string, string>();
  for (const layer of layers) {
    for (const row of layer) {
      map.set(row.key.toLowerCase(), row.command);
    }
  }
  return [...map.entries()].map(([key, command]) => ({key, command}));
}
