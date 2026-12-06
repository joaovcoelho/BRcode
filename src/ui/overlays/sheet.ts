/*
 * Copyright (c) 2026 João Vitor Coelho
 * Licensed under the Business Source License 1.1 (BSL 1.1).
 * See LICENSE file in the project root for details.
 */

import {StyleSheet} from 'react-native';
import {useLayoutMode} from '../layout/policy';

const sheet = StyleSheet.create({
  scrim: {flex: 1, justifyContent: 'flex-end', alignItems: 'stretch', padding: 0},
  card: {borderBottomLeftRadius: 0, borderBottomRightRadius: 0, maxHeight: '90%', flexGrow: 0},
});

/** Agent mode hangs an overlay from the bottom edge, in thumb reach; code mode returns no style. SafeModal keeps it above the keyboard. */
export function useSheet() {
  const agent = useLayoutMode() === 'agent';
  return {agent, scrim: agent ? sheet.scrim : undefined, card: agent ? sheet.card : undefined};
}
