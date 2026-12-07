/*
 * Copyright (c) 2026 João Vitor Coelho
 * Licensed under the Business Source License 1.1 (BSL 1.1).
 * See LICENSE file in the project root for details.
 */

import type { ComponentProps } from 'react';
import { StyleSheet, View, type PanResponderInstance } from 'react-native';
import type { ChromeTokens } from '../../host/themes';
import { clampPanelHeight } from '../layout';
import { HANDLE_HIT_SIZE, HANDLE_STEP_FRACTION } from '../overlays/drawerGestures';
import { PanelHost } from '../panelHost';

const HANDLE_BODY = 14;
const HANDLE_SLOP = (HANDLE_HIT_SIZE - HANDLE_BODY) / 2;

/** One adjustable step: 5% of the window height, clamped like a drag. */
export function stepPanelHeight(current: number, windowHeight: number, direction: 1 | -1): number {
  return clampPanelHeight(current + direction * Math.round(windowHeight * HANDLE_STEP_FRACTION), windowHeight);
}

type PanelHandleProps = {
  panHandlers: PanResponderInstance['panHandlers'];
  /** Adjustable action: 1 grows the panel by one step, -1 shrinks it. */
  onStep: (direction: 1 | -1) => void;
};

export function PanelHandle({ panHandlers, onStep }: PanelHandleProps) {
  return (
    <View
      testID="panel-resize"
      accessibilityLabel="Resize panel"
      accessibilityRole="adjustable"
      accessibilityActions={[{ name: 'increment' }, { name: 'decrement' }]}
      onAccessibilityAction={(event) => onStep(event.nativeEvent.actionName === 'increment' ? 1 : -1)}
      hitSlop={{ top: HANDLE_SLOP, bottom: HANDLE_SLOP }}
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
  panelHandle: { height: HANDLE_BODY, alignItems: 'center', justifyContent: 'center', backgroundColor: '#252526' },
  panelGrip: { width: 36, height: 2, backgroundColor: '#5a5a5a' },
});
