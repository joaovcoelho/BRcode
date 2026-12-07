/*
 * Copyright (c) 2026 João Vitor Coelho
 * Licensed under the Business Source License 1.1 (BSL 1.1).
 * See LICENSE file in the project root for details.
 */

import { forwardRef } from 'react';
import { Pressable as RNPressable, type HostInstance, type PressableProps } from 'react-native';
import { haptic } from '../host/app';
import { useThemeTokens } from './shell/useChrome';

export type FeedbackPressableProps = PressableProps & {
  /** false turns the press ripple off: full-screen scrims and touch blockers. */
  feedback?: boolean;
};

/** A Pressable with Android's native ripple from the moment the finger lands, and a haptic when a long press fires. */
export const Pressable = forwardRef<HostInstance, FeedbackPressableProps>(function Pressable(
  { feedback = true, onLongPress, ...props },
  ref,
) {
  const { ripple } = useThemeTokens();
  return (
    <RNPressable
      ref={ref}
      android_ripple={feedback ? { color: ripple, foreground: true } : undefined}
      {...props}
      onLongPress={
        onLongPress &&
        ((event) => {
          haptic('longPress');
          onLongPress(event);
        })
      }
    />
  );
});
