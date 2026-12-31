/*
 * Copyright (c) 2026 João Vitor Coelho
 * Licensed under the Business Source License 1.1 (BSL 1.1).
 * See LICENSE file in the project root for details.
 */

import {StyleSheet, Text, useWindowDimensions, View, type ViewStyle} from 'react-native';
import {Button} from '../Button';
import {Icon} from '../Icon';
import {useKeyboardInset} from '../layout';
import {Pressable} from '../Pressable';
import {useChrome, useStyles, type Chrome} from '../shell/useChrome';
import {answerKeyboard, closeCard, openKeyboardSettings, usePhysical} from './physical';

/**
 * The question about a physical keyboard, or why Android keeps the keyboard shut. It takes no focus and dims nothing.
 * `area`: the free screen, where the caller's window reaches under the bars or the keyboard.
 */
export function PhysicalKeyboardCard({host, area}: {host?: number; area?: ViewStyle}) {
  const {card, modals} = usePhysical();
  const {tokens, z} = useChrome();
  const styles = useStyles(makeStyles);
  const {height} = useWindowDimensions();
  const keyboard = useKeyboardInset();
  if (!card || host !== modals[modals.length - 1]) {
    return null;
  }
  const ask = card.kind === 'ask';
  return (
    <View pointerEvents="box-none" style={[StyleSheet.absoluteFill, styles.layer, card.y > (height - keyboard) / 2 ? styles.top : styles.bottom, area]}>
      <View style={styles.card} accessibilityLiveRegion="polite">
        <View style={styles.row}>
          <Text style={styles.text}>
            {ask
              ? `A physical input device "${card.name}" (HID) has been identified as your keyboard. Keep?`
              : `Android does not let the on-screen keyboard open while "${card.name}" is connected. Turn on "Use on-screen keyboard" in Android's settings.`}
          </Text>
          <Pressable style={styles.close} onPress={closeCard} accessibilityRole="button" accessibilityLabel="Close">
            <Icon name="close" size={z(18)} color={tokens.fg} />
          </Pressable>
        </View>
        {ask ? <Text style={styles.detail}>{"No: the on-screen keyboard opens again. The device's keys still type."}</Text> : null}
        <View style={styles.buttons}>
          {ask ? (
            <>
              <Button label="No" plain onPress={() => void answerKeyboard(false).catch(() => {})} />
              <Button label="Keep" onPress={() => void answerKeyboard(true).catch(() => {})} />
            </>
          ) : (
            <Button label="Open Android settings" onPress={openKeyboardSettings} />
          )}
        </View>
      </View>
    </View>
  );
}

const makeStyles = ({tokens, z}: Chrome) =>
  StyleSheet.create({
    // Over the drawer (10) and the bubble (20).
    layer: {alignItems: 'center', padding: 16, zIndex: 30, elevation: 30},
    top: {justifyContent: 'flex-start'},
    bottom: {justifyContent: 'flex-end'},
    card: {
      width: '100%',
      maxWidth: 360,
      padding: 16,
      borderRadius: 20,
      backgroundColor: tokens.menuBg,
      borderWidth: StyleSheet.hairlineWidth,
      borderColor: tokens.outline,
      elevation: 8,
    },
    row: {flexDirection: 'row', alignItems: 'flex-start', gap: 8},
    text: {flex: 1, color: tokens.fg, fontSize: z(14)},
    detail: {color: tokens.fgDim, fontSize: z(12), marginTop: 6},
    close: {width: 48, height: 48, marginTop: -14, marginRight: -14, alignItems: 'center', justifyContent: 'center'},
    buttons: {flexDirection: 'row', justifyContent: 'flex-end', gap: 8},
  });
