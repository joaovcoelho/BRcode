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
import { useTouched } from './useTouched';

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
  /** A preview of the closed panel: handle and panel lie over the editor, which keeps its size. */
  over?: boolean;
  hidden?: boolean;
};

export function PanelHandle({ panHandlers, onStep, height, usableHeight, over, hidden }: PanelHandleProps) {
  const styles = useStyles(makeStyles);
  const { touched, touch } = useTouched();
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
      style={[styles.panelHandle, over && { marginTop: -(HANDLE_BODY + height) }, hidden && styles.hidden]}
      {...touch}
      {...panHandlers}
    >
      <View testID="panel-grip" style={[styles.panelGrip, touched && styles.touched]} />
    </View>
  );
}

type Props = Omit<ComponentProps<typeof PanelHost>, 'open'> & {
  tokens: ChromeTokens;
  panelOpen: boolean;
  /** What a held page button would leave; the same as `panelOpen` when none is held. */
  shownOpen: boolean;
  panelHeight: number;
  /** Whether the hosted panel may take input focus. */
  hostOpen: boolean;
};

export function PanelArea({ tokens, panelOpen, shownOpen, panelHeight, hostOpen, ...host }: Props) {
  const styles = useStyles(makeStyles);
  const panelSize = panelOpen || shownOpen ? { height: panelHeight } : styles.panelShut;
  return (
    <View
      testID="part-panel"
      style={[styles.panel, panelSize, {backgroundColor: tokens.panel}, panelOpen && !shownOpen && styles.hidden]}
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
    hidden: { opacity: 0 },
    touched: { backgroundColor: tokens.accent },
    panelHandle: { height: HANDLE_BODY, alignItems: 'center', justifyContent: 'center', backgroundColor: tokens.sidebar },
    panelGrip: { width: 36, height: 4, borderRadius: 2, backgroundColor: tokens.grip },
  });
