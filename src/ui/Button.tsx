/*
 * Copyright (c) 2026 João Vitor Coelho
 * Licensed under the Business Source License 1.1 (BSL 1.1).
 * See LICENSE file in the project root for details.
 */

import {StyleSheet, Text, View, type StyleProp, type ViewStyle} from 'react-native';
import {Icon} from './Icon';
import type {IconName} from './icons';
import {Pressable, type FeedbackPressableProps} from './Pressable';
import {useChrome, useStyles, type Chrome} from './shell/useChrome';

type Props = Omit<FeedbackPressableProps, 'style' | 'children'> & {
  label: string;
  icon?: IconName;
  /** No fill: Cancel, Later. */
  plain?: boolean;
  fill?: string;
  ink?: string;
  /** Work is in flight: dimmed and not pressable. */
  busy?: boolean;
  /** The touch area: where the button sits. */
  style?: StyleProp<ViewStyle>;
  /** The drawn button: a border. */
  faceStyle?: StyleProp<ViewStyle>;
};

/** The house button: drawn 38 dp, at most 40 dp unless its text needs more. Its own box is the 48 dp touch area, because hitSlop stops at the parent's edge. */
export function Button({label, icon, plain, fill, ink, busy, disabled, style, faceStyle, ...props}: Props) {
  const {tokens, z} = useChrome();
  const styles = useStyles(makeStyles);
  const off = !!disabled || !!busy;
  const color = ink ?? (plain ? tokens.menuFg : tokens.buttonFg);
  return (
    <Pressable
      accessibilityRole="button"
      accessibilityLabel={label}
      {...props}
      accessibilityState={{disabled: off, busy}}
      disabled={off}
      style={[styles.touch, style]}>
      <View testID="button-face" style={[styles.face, !plain && {backgroundColor: fill ?? tokens.buttonBg}, faceStyle, off && styles.off]}>
        {icon ? <Icon name={icon} size={z(16)} color={color} /> : null}
        <Text style={[styles.label, {color}]}>{label}</Text>
      </View>
    </Pressable>
  );
}

const makeStyles = ({z}: Chrome) =>
  StyleSheet.create({
    touch: {minHeight: 48, minWidth: 48, justifyContent: 'center', flexShrink: 1},
    face: {
      flexDirection: 'row',
      alignItems: 'center',
      justifyContent: 'center',
      gap: z(6),
      minHeight: Math.min(40, z(38)),
      paddingHorizontal: z(12),
      paddingVertical: 4,
      borderRadius: 4,
    },
    label: {flexShrink: 1, textAlign: 'center', fontSize: z(13), fontWeight: '600'},
    off: {opacity: 0.5},
  });
