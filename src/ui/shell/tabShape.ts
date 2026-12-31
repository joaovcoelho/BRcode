/*
 * Copyright (c) 2026 João Vitor Coelho
 * Licensed under the Business Source License 1.1 (BSL 1.1).
 * See LICENSE file in the project root for details.
 */

import {StyleSheet} from 'react-native';

// The one form of an editor tab, which the terminal tabs share. Zoom does not change it.
export const TAB_HEIGHT = 36;
export const TAB_GAP = 4;
export const TAB_FONT = 13;
export const TAB_NAME_MAX = 140;
export const TAB_BOX = {borderWidth: StyleSheet.hairlineWidth, borderRadius: 4} as const;
export const TAB_SHAPE = {flexDirection: 'row', alignItems: 'center', minHeight: TAB_HEIGHT, paddingLeft: 10, marginRight: TAB_GAP, ...TAB_BOX} as const;
