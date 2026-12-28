/*
 * Copyright (c) 2026 João Vitor Coelho
 * Licensed under the Business Source License 1.1 (BSL 1.1).
 * See LICENSE file in the project root for details.
 */

import type { ComponentProps } from 'react';
import { StyleSheet, View, type PanResponderInstance } from 'react-native';
import type { ChromeTokens } from '../../host/themes';
import { clampPanelHeight } from '../layout';
import { HANDLE_STEP_FRACTION } from '../overlays/drawerGestures';
import { PanelHost } from '../panelHost';
import { useStyles, type Chrome } from './useChrome';

const HANDLE_BODY = 14;
const HANDLE_SLOP_TOP = 12;

/** One adjustable step: 5% of the window height, clamped like a drag. */
export function stepPanelHeight(current: number, windowHeight: number, direction: 1 | -1): number {
  return clampPanelHeight(current + direction * Math.round(windowHeight * HANDLE_STEP_FRACTION), windowHeight);
}

type PanelHandleProps = {
  panHandlers: PanResponderInstance['panHandlers'];
  /** Adjustable action: 1 grows the panel by one step, -1 shrinks it. */
  onStep: (direction: 1 | -1) => void;
  /** Current panel height and the usable height it is clamped against. */
  height: number;
  usableHeight: number;
};

export function PanelHandle({ panHandlers, onStep, height, usableHeight }: PanelHandleProps) {
  const styles = useStyles(makeStyles);
  return (
    <View
      testID="panel-resize"
      accessibilityLabel="Resize panel"
      accessibilityRole="adjustable"
      accessibilityValue={{
        min: clampPanelHeight(0, usableHeight),
        max: clampPanelHeight(Number.MAX_SAFE_INTEGER, usableHeight),
        now: height,
      }}
      accessibilityActions={[{ name: 'increment' }, { name: 'decrement' }]}
      onAccessibilityAction={({ nativeEvent: { actionName } }) => {
        if (actionName === 'increment' || actionName === 'decrement') {
          onStep(actionName === 'increment' ? 1 : -1);
        }
      }}
      hitSlop={{ top: HANDLE_SLOP_TOP }}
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
  const styles = useStyles(makeStyles);
  const panelSize = panelOpen ? { height: panelHeight } : styles.panelShut;
  return (
    <View
      testID="part-panel"
      style={[styles.panel, panelSize, {backgroundColor: tokens.panel}]}
      pointerEvents={panelOpen ? 'auto' : 'none'}
    >
      <PanelHost open={hostOpen} {...host} />
    </View>
  );
}

const makeStyles = ({ tokens }: Chrome) =>
  StyleSheet.create({
    panel: {
      backgroundColor: tokens.panel,
      overflow: 'hidden',
      borderTopWidth: StyleSheet.hairlineWidth,
      borderTopColor: tokens.border,
    },
    panelShut: { height: 0 },
    panelHandle: { height: HANDLE_BODY, alignItems: 'center', justifyContent: 'center', backgroundColor: tokens.sidebar },
    panelGrip: { width: 36, height: 4, borderRadius: 2, backgroundColor: tokens.grip },
  });
