/*
 * Copyright (c) 2026 João Vitor Coelho
 * Licensed under the Business Source License 1.1 (BSL 1.1).
 * See LICENSE file in the project root for details.
 */

import {forwardRef, type ReactNode} from 'react';
import {StyleSheet, View, type HostInstance, type PressableProps} from 'react-native';
import type {ChromeTokens} from '../host/themes';
import {Icon} from './Icon';
import {Pressable} from './Pressable';
import {useChrome, useStyles, type Chrome} from './shell/useChrome';
import {treePad} from './TreeGuides';
import {TREE} from './treeValues';

/** How a row is the current one: the user tapped it, or its file came on screen another way (VS Code's focused and unfocused list). */
export type Current = 'focused' | 'unfocused' | null;

/** The text colour of a row. */
export const rowColor = (tokens: ChromeTokens, current: Current): string => (current === 'focused' ? tokens.rowFocusedFg : current ? tokens.rowUnfocusedFg : tokens.fg);

type Props = Omit<PressableProps, 'style' | 'children'> & {
  depth: number;
  current: Current;
  lifted?: boolean;
  target?: boolean;
  /** A list of fixed row heights sets its own. */
  style?: {height: number; minHeight: number};
  children: ReactNode;
};

/** A row of a tree with VS Code's inset, rounded background. A finger on it draws VS Code's hover. */
export const TreeRow = forwardRef<HostInstance, Props>(function TreeRow({depth, current, lifted, target, style, children, ...press}, ref) {
  const styles = useStyles(makeStyles);
  return (
    <Pressable ref={ref} feedback={false} accessibilityRole="button" {...press} style={[styles.row, styles.at(depth), lifted && styles.lifted, style]}>
      {({pressed}) => (
        <>
          {current || target ? <View testID="row-box" pointerEvents="none" style={[styles.box, current && styles[current], target && styles.target]} /> : null}
          {pressed || lifted ? <View testID="row-hover" pointerEvents="none" style={[styles.box, styles.hover]} /> : null}
          {children}
        </>
      )}
    </Pressable>
  );
});

/** VS Code's arrow of a folder or group. */
export function Twistie({open, color}: {open: boolean; color?: string}) {
  const {z} = useChrome();
  return (
    <View style={{transform: [{translateX: z(TREE.twistieShift)}]}}>
      <Icon name={open ? 'chevron-down' : 'chevron-right'} size={z(TREE.twistie)} color={color} />
    </View>
  );
}

const makeStyles = ({tokens, z, tap}: Chrome) => ({
  ...StyleSheet.create({
    row: {flexDirection: 'row', alignItems: 'center', minHeight: tap, paddingRight: z(12), gap: z(TREE.twistieGap)},
    box: {position: 'absolute', top: 0, bottom: 0, left: z(TREE.rowInset), right: z(TREE.rowInset), borderRadius: z(TREE.rowCorner)},
    focused: {backgroundColor: tokens.rowFocused},
    unfocused: {backgroundColor: tokens.rowUnfocused},
    hover: {backgroundColor: tokens.rowHover},
    lifted: {opacity: 0.5},
    target: {backgroundColor: tokens.rowDrop, borderWidth: 1, borderColor: tokens.accent},
  }),
  at: (depth: number) => ({paddingLeft: treePad(depth, z)}),
});
