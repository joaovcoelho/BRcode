/*
 * Copyright (c) 2026 João Vitor Coelho
 * Licensed under the Business Source License 1.1 (BSL 1.1).
 * See LICENSE file in the project root for details.
 */

import {useEffect, useRef} from 'react';
import {Keyboard, ScrollView, StyleSheet, Text, useWindowDimensions, View, type HostInstance, type ScrollViewInstance} from 'react-native';
import {useSafeAreaInsets} from 'react-native-safe-area-context';
import type {Json} from '../../host/configuration';
import {Icon} from '../Icon';
import {SafeModal} from '../overlays/SafeModal';
import {Pressable} from '../Pressable';
import {placeTray, useTrayAnchor} from '../shell/DropTray';
import {useChrome, useStyles, type Chrome} from '../shell/useChrome';

export type Option = {value: Json; label: string; about?: string};

/** A box as wide as its column; its choices float over the page, as VS Code's select box does. */
export function Dropdown({name, options, value, onChoose}: {name: string; options: Option[]; value: Json | undefined; onChoose: (value: Json) => void}) {
  const {tokens, z} = useChrome();
  const styles = useStyles(makeStyles);
  const screen = useWindowDimensions();
  const insets = useSafeAreaInsets();
  const {anchor, open, close} = useTrayAnchor();
  const box = useRef<HostInstance>(null);
  const list = useRef<ScrollViewInstance>(null);
  const shown = options.find(option => option.value === value)?.label ?? (value === undefined || value === '' ? 'Default' : String(value));
  // A turned screen leaves the measured place behind.
  useEffect(close, [screen.width, screen.height]); // eslint-disable-line react-hooks/exhaustive-deps

  const show = () => {
    if (!Keyboard.isVisible()) {
      open(box.current);
      return;
    }
    const hidden = Keyboard.addListener('keyboardDidHide', () => {
      hidden.remove();
      // The page grows back first: measure after that frame.
      requestAnimationFrame(() => open(box.current));
    });
    Keyboard.dismiss();
  };

  return (
    <>
      <Pressable
        ref={box}
        style={styles.box}
        onPress={show}
        accessibilityRole="button"
        accessibilityState={{expanded: !!anchor}}
        accessibilityLabel={`${name}: ${shown}`}>
        <Text style={styles.value}>{shown}</Text>
        <Icon name="chevron-down" size={z(18)} color={tokens.dropdownFg} />
      </Pressable>
      {anchor ? (
        <SafeModal visible fade={false} onRequestClose={close}>
          <Pressable feedback={false} style={styles.outside} onPress={close} accessibilityRole="button" accessibilityLabel="Dismiss menu">
            <View style={[styles.list, {width: anchor.width}, placeTray(anchor, anchor.width, screen, insets.bottom, insets.top)]}>
              <ScrollView ref={list} style={styles.scroll} keyboardShouldPersistTaps="handled">
                {options.map(option => {
                  const on = option.value === value;
                  return (
                    <Pressable
                      key={String(option.value)}
                      style={[styles.option, on && styles.optionOn]}
                      onLayout={on ? event => list.current?.scrollTo({y: event.nativeEvent.layout.y, animated: false}) : undefined}
                      onPress={() => {
                        close();
                        onChoose(option.value);
                      }}
                      accessibilityRole="menuitem"
                      accessibilityState={{selected: on}}
                      accessibilityLabel={option.label}>
                      <Text style={[styles.label, on && styles.labelOn]}>{option.label}</Text>
                      {option.about ? <Text style={[styles.about, on && styles.labelOn]}>{option.about}</Text> : null}
                    </Pressable>
                  );
                })}
              </ScrollView>
            </View>
          </Pressable>
        </SafeModal>
      ) : null}
    </>
  );
}

const makeStyles = ({tokens, z, tap}: Chrome) =>
  StyleSheet.create({
    box: {
      flexDirection: 'row',
      alignItems: 'center',
      gap: z(8),
      minHeight: Math.max(48, tap),
      paddingHorizontal: z(10),
      borderWidth: 1,
      borderColor: tokens.dropdownBorder,
      borderRadius: 4,
      backgroundColor: tokens.dropdownBg,
    },
    value: {flex: 1, color: tokens.dropdownFg, fontSize: z(15)},
    outside: {position: 'absolute', top: 0, left: 0, right: 0, bottom: 0},
    list: {
      position: 'absolute',
      borderWidth: 1,
      borderColor: tokens.dropdownBorder,
      borderRadius: 4,
      backgroundColor: tokens.dropdownList,
      overflow: 'hidden',
    },
    scroll: {flexGrow: 0},
    option: {minHeight: Math.max(48, tap), justifyContent: 'center', paddingHorizontal: z(12), paddingVertical: z(4), borderWidth: 2, borderColor: 'transparent'},
    optionOn: {backgroundColor: tokens.optionSelected, borderColor: tokens.optionSelectedBorder},
    label: {color: tokens.dropdownFg, fontSize: z(15)},
    about: {color: tokens.dropdownFg, fontSize: z(12)},
    labelOn: {color: tokens.optionSelectedFg},
  });
