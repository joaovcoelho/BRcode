/*
 * Copyright (c) 2026 João Vitor Coelho
 * Licensed under the Business Source License 1.1 (BSL 1.1).
 * See LICENSE file in the project root for details.
 */

import {StyleSheet, useWindowDimensions} from 'react-native';
import {useLayoutMode} from '../layout/policy';

const sheet = StyleSheet.create({
  scrim: {flex: 1, justifyContent: 'flex-end', alignItems: 'stretch', padding: 0},
  card: {borderBottomLeftRadius: 0, borderBottomRightRadius: 0, flexGrow: 0},
});

export const SHEET_MAX_HEIGHT = 0.7;

/**
 * Agent mode hangs an overlay from the bottom edge, in thumb reach. Both modes cap the card at 70% of the
 * window so content scrolls inside it. SafeModal keeps it above the keyboard.
 */
export function useSheet() {
  const agent = useLayoutMode() === 'agent';
  const cap = {maxHeight: useWindowDimensions().height * SHEET_MAX_HEIGHT};
  return {agent, scrim: agent ? sheet.scrim : undefined, card: agent ? [sheet.card, cap] : cap};
}
