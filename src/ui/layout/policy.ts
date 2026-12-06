/*
 * Copyright (c) 2026 João Vitor Coelho
 * Licensed under the Business Source License 1.1 (BSL 1.1).
 * See LICENSE file in the project root for details.
 */

import {useEffect, useState} from 'react';
import {useWindowDimensions} from 'react-native';
import {getConfiguration, onConfigurationChange} from '../../host/configuration';
import {orientationOf} from '../layout';

export type LayoutMode = 'code' | 'agent';
export type LayoutSetting = 'auto' | 'code' | 'agent';

export const LAYOUT_SETTING = 'brcode.layout.mode';

export function resolveLayoutMode(
  setting: unknown,
  window: {width: number; height: number},
): LayoutMode {
  if (setting === 'code' || setting === 'agent') {
    return setting;
  }
  // auto keeps the layout users already know: side-by-side on landscape or wide screens.
  return orientationOf(window.width, window.height) === 'landscape' ? 'code' : 'agent';
}

// Before the host boots there are no settings yet: undefined means auto.
function readSetting(): unknown {
  try {
    return getConfiguration(LAYOUT_SETTING);
  } catch {
    return undefined;
  }
}

export function useLayoutMode(): LayoutMode {
  const window = useWindowDimensions();
  const [setting, setSetting] = useState(readSetting);
  useEffect(() => onConfigurationChange(() => setSetting(readSetting())), []);
  return resolveLayoutMode(setting, window);
}
