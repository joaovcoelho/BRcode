/*
 * Copyright (c) 2026 João Vitor Coelho
 * Licensed under the Business Source License 1.1 (BSL 1.1).
 * See LICENSE file in the project root for details.
 */

import {useEffect, useState} from 'react';
import {StyleSheet, View} from 'react-native';
import {getConfiguration, onConfigurationChange} from '../host/configuration';
import {useChrome} from './shell/useChrome';

const INDENT_GUIDES_SETTING = 'workbench.tree.renderIndentGuides';

/** Touch has no hover, so `onHover` draws like `always`; only `none` hides the guides. */
export function guidesVisible(setting: unknown): boolean {
  return setting !== 'none';
}

function readVisible(): boolean {
  try {
    return guidesVisible(getConfiguration(INDENT_GUIDES_SETTING));
  } catch {
    return true;
  }
}

export function useGuidesVisible(): boolean {
  const [visible, setVisible] = useState(readVisible);
  useEffect(() => onConfigurationChange(() => setVisible(readVisible())), []);
  return visible;
}

/** One of VS Code's tree lines at `left`, bright for the active folder. */
function Guide({left, active}: {left: number; active: boolean}) {
  const {tokens} = useChrome();
  return (
    <View
      testID="indent-guide"
      pointerEvents="none"
      style={[styles.rail, styles.thin, {left, backgroundColor: tokens.guide, opacity: active ? 1 : INACTIVE_OPACITY}]}
    />
  );
}

/** The lines of one row in a flat list: one per folder in `path` (its ancestors, outermost first), bright for `active`. */
export function IndentGuides({path, active}: {path: string[]; active: string | null}) {
  const {z} = useChrome();
  return guideXs(path.length, z).map((left, level) => <Guide key={path[level]} left={left} active={path[level] === active} />);
}

/** The line of one open folder, down the whole view that holds its rows at `depth`. */
export function LevelGuide({depth, active}: {depth: number; active: boolean}) {
  const {z} = useChrome();
  return <Guide left={guideXs(depth, z)[depth - 1]} active={active} />;
}

/** The menu's L connector at `x`: down the whole row (├), or to its middle for the `last` row (└), then across to `tickEnd`. */
export function MenuConnector({x, tickEnd, last}: {x: number; tickEnd: number; last: boolean}) {
  const {tokens} = useChrome();
  const color = {backgroundColor: tokens.guide};
  return (
    <>
      <View testID="indent-guide" pointerEvents="none" style={[styles.rail, color, {left: x}, last && styles.half]} />
      <View testID="guide-tick" pointerEvents="none" style={[styles.tick, color, {left: x, width: Math.max(0, tickEnd - x)}]} />
    </>
  );
}

export const CHEVRON_SIZE = 16;

const identity = (px: number) => px;

// VS Code's TreeRenderer.DefaultIndent and the transparency of tree.inactiveIndentGuidesStroke.
const INDENT = 8;
const INACTIVE_OPACITY = 0.4;

export function treePad(depth: number, z: (px: number) => number = identity): number {
  return z(12 + depth * INDENT);
}

/** One guide per ancestor level, centred under that level's chevron. */
export function guideXs(depth: number, z: (px: number) => number = identity): number[] {
  return Array.from({length: depth}, (_, level) => treePad(level, z) + z(CHEVRON_SIZE) / 2);
}

export const GUIDE_WIDTH = 2;

const styles = StyleSheet.create({
  rail: {position: 'absolute', top: 0, bottom: 0, width: GUIDE_WIDTH},
  thin: {width: 1},
  half: {bottom: '50%'},
  tick: {position: 'absolute', top: '50%', height: GUIDE_WIDTH, marginTop: -GUIDE_WIDTH / 2},
});
