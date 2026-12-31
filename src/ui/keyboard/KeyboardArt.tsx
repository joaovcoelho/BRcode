/*
 * Copyright (c) 2026 João Vitor Coelho
 * Licensed under the Business Source License 1.1 (BSL 1.1).
 * See LICENSE file in the project root for details.
 */

import {Animated, Easing, StyleSheet} from 'react-native';
import {useStyles, type Chrome} from '../shell/useChrome';

const BOX_W = 64;
const BORDER = 1.5;
const KEY = 6;
const GAP = 2;
const TOP = 5;
const SPACE_W = 30;

const SPREAD_MS = 500;
const UP_MS = 120;
const DOWN_MS = 180;
const RELIGHT_MS = 80;
export const WAVE_MS = SPREAD_MS + UP_MS + DOWN_MS + RELIGHT_MS;
export const BEAT_MS = 440;
/** When the drawing is back down after "Keep", and the card starts to leave. */
export const BEAT_SINK_MS = 240;

export type Key = {x: number; y: number; width: number; start: number; stays: boolean};

/** Rows of 7, 6 and 5 and the space bar, in dp from the box's corner. `start`: ms into the wave, by place from left to right. */
export function keyboardKeys(): Key[] {
  const row = (count: number) => {
    const left = (BOX_W - count * KEY - (count - 1) * GAP) / 2;
    return Array.from({length: count}, (_, i) => ({x: left + i * (KEY + GAP), width: KEY}));
  };
  const keys = [row(7), row(6), row(5), [{x: (BOX_W - SPACE_W) / 2, width: SPACE_W}]].flatMap((r, line) =>
    r.map(k => ({...k, y: TOP + line * (KEY + GAP)})),
  );
  const centres = keys.map(k => k.x + k.width / 2);
  const first = Math.min(...centres);
  const span = Math.max(...centres) - first;
  const ease = Easing.inOut(Easing.ease);
  return keys.map((k, i) => ({
    ...k,
    start: Math.round(SPREAD_MS * ease((centres[i] - first) / span)),
    // The top right key stays lit.
    stays: k.y === TOP && centres[i] === first + span,
  }));
}

const KEYS = keyboardKeys();

/** A drawn keyboard. `wave` lights the keys once from left to right; `beat` lights them all and lifts the drawing. */
export function KeyboardArt({wave, beat}: {wave: Animated.Value; beat: Animated.Value}) {
  const styles = useStyles(makeStyles);
  const lift = beat.interpolate({inputRange: [0, UP_MS / BEAT_MS, BEAT_SINK_MS / BEAT_MS, 1], outputRange: [0, -4, 0, 0]});
  const all = beat.interpolate({inputRange: [0, UP_MS / BEAT_MS, 1], outputRange: [0, 1, 1]});
  return (
    <Animated.View
      testID="keyboard-art"
      renderToHardwareTextureAndroid
      importantForAccessibility="no-hide-descendants"
      accessibilityElementsHidden
      style={[styles.box, {transform: [{translateY: lift}]}]}>
      {KEYS.map(key => {
        const at = (ms: number[]) => ms.map(m => (key.start + m) / WAVE_MS);
        const up = [0, UP_MS, UP_MS + DOWN_MS];
        const light = wave.interpolate({
          inputRange: at(key.stays ? [...up, UP_MS + DOWN_MS + RELIGHT_MS] : up),
          outputRange: key.stays ? [0, 1, 0, 1] : [0, 1, 0],
          extrapolate: 'clamp',
        });
        const rise = wave.interpolate({inputRange: at(up), outputRange: [0, -2, 0], extrapolate: 'clamp'});
        return (
          <Animated.View
            key={`${key.x}:${key.y}`}
            testID="key"
            style={[styles.key, {left: key.x - BORDER, top: key.y - BORDER, width: key.width, transform: [{translateY: rise}]}]}>
            <Animated.View testID="key-light" style={[styles.light, {opacity: Animated.add(light, all)}]} />
          </Animated.View>
        );
      })}
    </Animated.View>
  );
}

const makeStyles = ({tokens}: Chrome) =>
  StyleSheet.create({
    box: {width: BOX_W, height: 40, borderRadius: 8, borderWidth: BORDER, borderColor: tokens.accent},
    key: {position: 'absolute', height: KEY, borderRadius: 2, backgroundColor: tokens.fgMuted},
    light: {position: 'absolute', top: 0, left: 0, right: 0, bottom: 0, borderRadius: 2, backgroundColor: tokens.accent},
  });
