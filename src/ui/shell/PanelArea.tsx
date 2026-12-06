/*
 * Copyright (c) 2026 João Vitor Coelho
 * Licensed under the Business Source License 1.1 (BSL 1.1).
 * See LICENSE file in the project root for details.
 */

import type { ComponentProps } from 'react';
import { StyleSheet, View, type PanResponderInstance } from 'react-native';
import type { ChromeTokens } from '../../host/themes';
import { PanelHost } from '../panelHost';

export function PanelHandle({ panHandlers }: { panHandlers: PanResponderInstance['panHandlers'] }) {
  return (
    <View
      testID="panel-resize"
      accessibilityLabel="Resize panel"
      hitSlop={{ top: 15, bottom: 15 }}
      style={styles.panelHandle}
      {...panHandlers}
    >
      <View style={styles.panelGrip} />
    </View>
  );
}

type Props = Omit<ComponentProps<typeof PanelHost>, 'open'> & {
  tokens: ChromeTokens;
  panelOpen: boolean;
  panelHeight: number;
  /** Whether the hosted panel may take input focus. */
  hostOpen: boolean;
};

export function PanelArea({ tokens, panelOpen, panelHeight, hostOpen, ...host }: Props) {
  const panelSize = panelOpen ? { height: panelHeight } : styles.panelShut;
  return (
    <View
      testID="part-panel"
      style={[styles.panel, panelSize, {backgroundColor: tokens.bg}]}
      pointerEvents={panelOpen ? 'auto' : 'none'}
    >
      <PanelHost open={hostOpen} {...host} />
    </View>
  );
}

const styles = StyleSheet.create({
  panel: {
    backgroundColor: '#1e1e1e',
    overflow: 'hidden',
    borderTopWidth: StyleSheet.hairlineWidth,
    borderTopColor: '#111',
  },
  panelShut: { height: 0 },
  panelHandle: { height: 14, alignItems: 'center', justifyContent: 'center', backgroundColor: '#252526' },
  panelGrip: { width: 36, height: 4, borderRadius: 2, backgroundColor: '#5a5a5a' },
});
