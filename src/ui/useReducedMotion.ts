/*
 * Copyright (c) 2026 João Vitor Coelho
 * Licensed under the Business Source License 1.1 (BSL 1.1).
 * See LICENSE file in the project root for details.
 */

import {useEffect, useRef} from 'react';
import {AccessibilityInfo} from 'react-native';

/** Whether the user turned animations off in Android; read it when an animation starts. */
export function useReducedMotion() {
  const still = useRef(false);
  useEffect(() => {
    void AccessibilityInfo.isReduceMotionEnabled().then(on => (still.current = on));
    const listener = AccessibilityInfo.addEventListener('reduceMotionChanged', on => (still.current = on));
    return () => listener.remove();
  }, []);
  return still;
}
