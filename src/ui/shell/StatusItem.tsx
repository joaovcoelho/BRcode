/*
 * Copyright (c) 2026 João Vitor Coelho
 * Licensed under the Business Source License 1.1 (BSL 1.1).
 * See LICENSE file in the project root for details.
 */

import {useRef} from 'react';
import {Pressable, StyleSheet, Text, type GestureResponderEvent, type HostInstance} from 'react-native';

type Props = {
  label: string;
  text: string;
  color?: string;
  /** Without it the item is not a button, but a long press still opens its menu. */
  onPress?: () => void;
  onMenu: (target: HostInstance | null, touchX?: number) => void;
};

const none = () => undefined;

/** One status bar item: tap runs its command, long press opens its menu. */
export function StatusItem({label, text, color, onPress, onMenu}: Props) {
  const ref = useRef<HostInstance>(null);
  const openMenu = (e?: GestureResponderEvent) => onMenu(ref.current, e?.nativeEvent?.pageX);
  return (
    <Pressable
      ref={ref}
      accessibilityRole={onPress ? 'button' : undefined}
      accessibilityLabel={label}
      accessibilityActions={[{name: 'statusMenu', label: 'Item menu'}]}
      onAccessibilityAction={() => openMenu()}
      hitSlop={{top: 10, bottom: 10, left: 6, right: 6}}
      onPress={onPress ?? none}
      onLongPress={openMenu}>
      <Text numberOfLines={1} style={[styles.text, color ? {color} : null]}>
        {text}
      </Text>
    </Pressable>
  );
}

const styles = StyleSheet.create({text: {color: '#fff', fontSize: 12}});
