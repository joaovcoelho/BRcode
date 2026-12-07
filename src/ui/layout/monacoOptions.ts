/*
 * Copyright (c) 2026 João Vitor Coelho
 * Licensed under the Business Source License 1.1 (BSL 1.1).
 * See LICENSE file in the project root for details.
 */

import {getConfiguration} from '../../host/configuration';
import {WRAP_DEFAULT_ON} from '../layout';
import type {LayoutMode} from './policy';

type MonacoOptions = Record<string, unknown>;

// Code mode lists Monaco's own defaults so a switch back from agent mode restores them.
const MODE_OPTIONS: Record<LayoutMode, MonacoOptions> = {
  code: {
    minimap: {enabled: false},
    lineNumbersMinChars: 5,
    glyphMargin: true,
    folding: true,
    scrollBeyondLastLine: true,
    lineDecorationsWidth: 10,
  },
  agent: {
    minimap: {enabled: false},
    lineNumbersMinChars: 3,
    // Breakpoints are set by tapping this margin.
    glyphMargin: true,
    folding: true,
    scrollBeyondLastLine: false,
    lineDecorationsWidth: 4,
  },
};

const OVERRIDABLE = ['glyphMargin', 'folding', 'scrollBeyondLastLine', 'lineNumbersMinChars', 'lineDecorationsWidth'];

function readConfig(key: string): unknown {
  try {
    return getConfiguration(key);
  } catch {
    return undefined;
  }
}

/** The `editor.wordWrap` value the user set, if any. */
export function wordWrapSetting(read: (key: string) => unknown = readConfig): string | undefined {
  const value = read('editor.wordWrap');
  return typeof value === 'string' && value ? value : undefined;
}

/** Whether the toolbar wrap state starts on for that setting: anything but 'off', and on when unset. */
export const wrapStateFor = (setting: string | undefined): boolean => (setting ? setting !== 'off' : WRAP_DEFAULT_ON);

/** The mode defaults, with each `editor.*` setting the user set replacing its default. */
export function monacoOptionsFor(mode: LayoutMode, read: (key: string) => unknown = readConfig): MonacoOptions {
  const options = {...MODE_OPTIONS[mode]};
  for (const key of OVERRIDABLE) {
    const value = read(`editor.${key}`);
    if (typeof value === typeof options[key]) {
      options[key] = value;
    }
  }
  for (const key of ['fontFamily', 'wordWrap', 'lineNumbers']) {
    const value = read(`editor.${key}`);
    if (typeof value === 'string' && value) {
      options[key] = value;
    }
  }
  const tabSize = read('editor.tabSize');
  if (typeof tabSize === 'number') {
    options.tabSize = tabSize;
  }
  const minimap = read('editor.minimap.enabled');
  if (typeof minimap === 'boolean') {
    options.minimap = {enabled: minimap};
  }
  return options;
}
