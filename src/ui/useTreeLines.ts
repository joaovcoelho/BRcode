/*
 * Copyright (c) 2026 João Vitor Coelho
 * Licensed under the Business Source License 1.1 (BSL 1.1).
 * See LICENSE file in the project root for details.
 */

import {useEffect, useRef, useState} from 'react';
import {AccessibilityInfo, Animated, AppState, type ScrollViewProps} from 'react-native';
import {getConfiguration, onConfigurationChange} from '../host/configuration';
import {TREE} from './treeValues';

const SETTING = 'workbench.tree.renderIndentGuides';
/** VS Code hides the other folders' lines when the pointer leaves the list. A finger leaves after every tap, so they stay a moment. */
const LINGER_MS = 1500;

export type LineMode = 'none' | 'onHover' | 'always';
export type TreeLines = {mode: LineMode; /** Opacity of the lines of the folders that are not active. */ others: Animated.Value};

function readMode(): LineMode {
  try {
    const mode = getConfiguration(SETTING);
    return mode === 'none' || mode === 'always' ? mode : 'onHover';
  } catch {
    return 'onHover';
  }
}

/** The lines of one tree list, and the props its ScrollView needs: a finger on the list stands in for VS Code's hover. */
export function useTreeLines(): {lines: TreeLines; touch: Partial<ScrollViewProps>} {
  const [mode, setMode] = useState(readMode);
  useEffect(() => onConfigurationChange(() => setMode(readMode())), []);
  const [hover] = useState(() => new Animated.Value(0));
  const [always] = useState(() => new Animated.Value(1));
  const still = useRef(false);
  useEffect(() => {
    void AccessibilityInfo.isReduceMotionEnabled().then(on => (still.current = on));
    const listener = AccessibilityInfo.addEventListener('reduceMotionChanged', on => (still.current = on));
    return () => listener.remove();
  }, []);

  const [touch] = useState(() => {
    const on = {finger: false, scroll: false};
    let timer: ReturnType<typeof setTimeout> | undefined;
    const fade = (toValue: number) => Animated.timing(hover, {toValue, duration: still.current ? 0 : TREE.lineFadeMs, useNativeDriver: true}).start();
    const set = (what: keyof typeof on, value: boolean) => () => {
      on[what] = value;
      clearTimeout(timer);
      if (value) {
        fade(1);
      } else if (!on.finger && !on.scroll) {
        timer = setTimeout(() => fade(0), LINGER_MS);
      }
    };
    return {
      /** Back to rest at once: the finger's end never arrives when another app takes the screen. */
      rest: () => {
        on.finger = on.scroll = false;
        clearTimeout(timer);
        hover.stopAnimation();
        hover.setValue(0);
      },
      props: {
        onTouchStart: set('finger', true),
        onTouchEnd: set('finger', false),
        // A native scroll cancels the touch and reports itself with onScrollBeginDrag.
        onTouchCancel: set('finger', false),
        onScrollBeginDrag: set('scroll', true),
        onScrollEndDrag: set('scroll', false),
        onMomentumScrollBegin: set('scroll', true),
        onMomentumScrollEnd: set('scroll', false),
      },
    };
  });
  useEffect(() => {
    const listener = AppState.addEventListener('change', state => state !== 'active' && touch.rest());
    return () => {
      listener.remove();
      touch.rest();
    };
  }, [touch]);

  return {lines: {mode, others: mode === 'always' ? always : hover}, touch: touch.props};
}
