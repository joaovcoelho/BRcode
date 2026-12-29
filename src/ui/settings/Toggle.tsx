/*
 * Copyright (c) 2026 João Vitor Coelho
 * Licensed under the Business Source License 1.1 (BSL 1.1).
 * See LICENSE file in the project root for details.
 */

import {StyleSheet, View} from 'react-native';
import {Pressable} from '../Pressable';
import {useStyles, type Chrome} from '../shell/useChrome';

/** A switch drawn here: Android multiplies its own track with a see-through image, so theme colours come out faint. */
export function Toggle({name, value, onChange}: {name: string; value: boolean; onChange: (value: boolean) => void}) {
  const styles = useStyles(makeStyles);
  return (
    <Pressable
      style={styles.touch}
      onPress={() => onChange(!value)}
      accessibilityRole="switch"
      accessibilityState={{checked: value}}
      accessibilityLabel={name}>
      <View style={[styles.pill, value && styles.pillOn]}>
        <View style={[styles.thumb, value && styles.thumbOn]} />
      </View>
    </Pressable>
  );
}

const makeStyles = ({tokens, z, tap}: Chrome) =>
  StyleSheet.create({
    touch: {alignSelf: 'flex-start', minWidth: Math.max(48, tap), minHeight: Math.max(48, tap), justifyContent: 'center'},
    pill: {width: z(44), height: z(24), borderRadius: z(12), borderWidth: 1, borderColor: tokens.fieldBorder, paddingHorizontal: z(3), justifyContent: 'center'},
    pillOn: {backgroundColor: tokens.switchOn},
    thumb: {width: z(16), height: z(16), borderRadius: z(8), backgroundColor: tokens.fieldBorder},
    thumbOn: {alignSelf: 'flex-end', backgroundColor: tokens.switchThumbOn},
  });
