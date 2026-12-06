/*
 * Copyright (c) 2026 João Vitor Coelho
 * Licensed under the Business Source License 1.1 (BSL 1.1).
 * See LICENSE file in the project root for details.
 */

import {useEffect, useState} from 'react';
import {useWindowDimensions} from 'react-native';
import {getConfiguration, onConfigurationChange} from '../../host/configuration';

export type LayoutMode = 'code' | 'agent';
export type LayoutSetting = 'auto' | 'code' | 'agent';

export const LAYOUT_SETTING = 'brcode.layout.mode';

const MIN_CODE_SHORT_SIDE_DP = 600;

export function resolveLayoutMode(
  setting: unknown,
  window: {width: number; height: number},
): LayoutMode {
  if (setting === 'code' || setting === 'agent') {
    return setting;
  }
  const landscape = window.width > window.height;
  return landscape && Math.min(window.width, window.height) >= MIN_CODE_SHORT_SIDE_DP
    ? 'code'
    : 'agent';
}

export function useLayoutMode(): LayoutMode {
  const window = useWindowDimensions();
  const [setting, setSetting] = useState(() => getConfiguration(LAYOUT_SETTING));
  useEffect(
    () => onConfigurationChange(() => setSetting(getConfiguration(LAYOUT_SETTING))),
    [],
  );
  return resolveLayoutMode(setting, window);
}
