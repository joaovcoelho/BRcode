/*
 * Copyright (c) 2026 João Vitor Coelho
 * Licensed under the Business Source License 1.1 (BSL 1.1).
 * See LICENSE file in the project root for details.
 */

import {useEffect, useRef, useState, type RefObject} from 'react';
import {Animated, Easing, StyleSheet, Text, useWindowDimensions, View, type ViewStyle} from 'react-native';
import {Button} from '../Button';
import {Icon} from '../Icon';
import {useKeyboardInset} from '../layout';
import {Pressable} from '../Pressable';
import {useChrome, useStyles, type Chrome} from '../shell/useChrome';
import {useReducedMotion} from '../useReducedMotion';
import {BEAT_MS, BEAT_SINK_MS, KeyboardArt, WAVE_MS} from './KeyboardArt';
import {answerKeyboard, closeCard, openKeyboardSettings, usePhysical, type Card} from './physical';

const ARRIVE_MS = 300;
const WAVE_DELAY_MS = 200;
const FADE_MS = 150;
const TRAVEL = 12;
/** A lower free screen, or larger text, has no room for the drawing. */
const DRAWING_SCREEN_DP = 400;
const DRAWING_FONT = 1.3;
/** A phone held sideways: the card is wide and flat, with its buttons beside the last line. */
const FLAT_SCREEN_DP = 200;
/** A card that moves to a dialog's window does not arrive again. */
const welcomed = new WeakSet<Card>();

type ViewProps = {card: Card; leaving: boolean; onGone: () => void; still: RefObject<boolean>; keyboard: number; area?: ViewStyle};

function CardView({card, leaving, onGone, still, keyboard, area}: ViewProps) {
  const {tokens, z} = useChrome();
  const styles = useStyles(makeStyles);
  const {height, fontScale} = useWindowDimensions();
  const ask = card.kind === 'ask';
  const atTop = card.y > (height - keyboard) / 2;
  const drawn = ask && height - keyboard >= DRAWING_SCREEN_DP && fontScale <= DRAWING_FONT;
  const flat = height - keyboard < FLAT_SCREEN_DP;
  const [fresh] = useState(() => ask && !welcomed.has(card));
  const [{arrive, wave, beat, away}] = useState(() => ({
    arrive: new Animated.Value(fresh ? 0 : 1),
    wave: new Animated.Value(fresh ? 0 : 1),
    beat: new Animated.Value(0),
    away: new Animated.Value(0),
  }));
  const kept = useRef(false);

  useEffect(() => {
    if (!fresh) {
      return;
    }
    welcomed.add(card);
    if (still.current) {
      arrive.setValue(1);
      wave.setValue(1);
      return;
    }
    const run = Animated.parallel([
      Animated.timing(arrive, {toValue: 1, duration: ARRIVE_MS, easing: Easing.out(Easing.back(1)), useNativeDriver: true}),
      Animated.timing(wave, {toValue: 1, delay: WAVE_DELAY_MS, duration: WAVE_MS, easing: Easing.linear, useNativeDriver: true}),
    ]);
    run.start();
    return () => run.stop();
  }, [fresh, card, arrive, wave, still]);

  useEffect(() => {
    if (!leaving) {
      return;
    }
    if (!ask || still.current) {
      onGone();
      return;
    }
    const run = Animated.timing(kept.current ? beat : away, {
      toValue: 1,
      duration: kept.current ? BEAT_MS : FADE_MS,
      easing: Easing.linear,
      useNativeDriver: true,
    });
    run.start(({finished}) => finished && onGone());
    return () => run.stop();
  }, [leaving, ask, beat, away, still, onGone]);

  const sink = beat.interpolate({inputRange: [0, BEAT_SINK_MS / BEAT_MS, 1], outputRange: [0, 0, TRAVEL]});
  const motion = ask && {
    opacity: Animated.multiply(
      arrive.interpolate({inputRange: [0, 1], outputRange: [0, 1], extrapolate: 'clamp'}),
      Animated.multiply(
        beat.interpolate({inputRange: [0, BEAT_SINK_MS / BEAT_MS, 1], outputRange: [1, 1, 0]}),
        away.interpolate({inputRange: [0, 1], outputRange: [1, 0]}),
      ),
    ),
    transform: [
      {translateY: Animated.add(arrive.interpolate({inputRange: [0, 1], outputRange: [atTop ? -TRAVEL : TRAVEL, 0]}), sink)},
      {scale: arrive.interpolate({inputRange: [0, 1], outputRange: [0.92, 1]})},
    ],
  };
  const message = (
    <Text style={[styles.text, !drawn && styles.grow]}>
      {ask
        ? `A physical input device "${card.name}" (HID) has been identified as your keyboard. Keep?`
        : `Android does not let the on-screen keyboard open while "${card.name}" is connected. Turn on "Use on-screen keyboard" in Android's settings.`}
    </Text>
  );
  const close = (
    <Pressable style={styles.close} onPress={closeCard} accessibilityRole="button" accessibilityLabel="Close">
      <Icon name="close" size={z(18)} color={tokens.fg} />
    </Pressable>
  );
  return (
    <View pointerEvents={leaving ? 'none' : 'box-none'} style={[StyleSheet.absoluteFill, styles.layer, flat && styles.flatLayer, atTop ? styles.top : styles.bottom, area]}>
      <Animated.View testID="keyboard-card" renderToHardwareTextureAndroid={ask} style={[styles.card, flat && styles.flatCard, motion]} accessibilityLiveRegion="polite">
        {drawn ? (
          <>
            <View style={styles.welcome}>
              <KeyboardArt wave={wave} beat={beat} />
              {close}
            </View>
            {message}
          </>
        ) : (
          <View style={styles.row}>
            {message}
            {close}
          </View>
        )}
        <View style={flat && styles.beside}>
          {ask ? <Text style={[styles.detail, flat && styles.grow]}>{"No: the on-screen keyboard opens again. The device's keys still type."}</Text> : null}
          <View style={styles.buttons}>
            {ask ? (
              <>
                <Button label="No" plain onPress={() => void answerKeyboard(false).catch(() => {})} />
                <Button
                  label="Keep"
                  onPress={() => {
                    kept.current = true;
                    void answerKeyboard(true).catch(() => {});
                  }}
                />
              </>
            ) : (
              <Button label="Open Android settings" onPress={openKeyboardSettings} />
            )}
          </View>
        </View>
      </Animated.View>
    </View>
  );
}

/**
 * The question about a physical keyboard, or why Android keeps the keyboard shut. It takes no focus and dims nothing.
 * `area`: the free screen, where the caller's window reaches under the bars or the keyboard.
 */
export function PhysicalKeyboardCard({host, area}: {host?: number; area?: ViewStyle}) {
  const {card, modals} = usePhysical();
  const still = useReducedMotion();
  // Measured here: the card comes after the keyboard and would never hear its height.
  const keyboard = useKeyboardInset();
  const mine = host === modals[modals.length - 1];
  // Kept while it leaves.
  const [held, setHeld] = useState<{card: Card; id: number} | null>(null);
  if (mine && card && card !== held?.card) {
    setHeld({card, id: (held?.id ?? 0) + 1});
  } else if (!mine && held) {
    setHeld(null);
  }
  const [gone] = useState(() => () => setHeld(null));
  return mine && held ? <CardView key={held.id} card={card ?? held.card} leaving={!card} onGone={gone} still={still} keyboard={keyboard} area={area} /> : null;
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
      borderWidth: 1,
      borderColor: tokens.contrastLine,
      elevation: 8,
    },
    row: {flexDirection: 'row', alignItems: 'flex-start', gap: 8},
    welcome: {flexDirection: 'row', alignItems: 'flex-start', justifyContent: 'space-between', marginBottom: 8},
    text: {color: tokens.fg, fontSize: z(14)},
    grow: {flex: 1},
    beside: {flexDirection: 'row', alignItems: 'center', justifyContent: 'flex-end', gap: 8},
    flatLayer: {padding: 4},
    flatCard: {maxWidth: 600, paddingVertical: 6},
    detail: {color: tokens.fgDim, fontSize: z(12), marginTop: 6},
    close: {width: 48, height: 48, marginTop: -14, marginRight: -14, alignItems: 'center', justifyContent: 'center'},
    buttons: {flexDirection: 'row', justifyContent: 'flex-end', gap: 8},
  });
