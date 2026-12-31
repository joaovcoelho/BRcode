/*
 * Copyright (c) 2026 João Vitor Coelho
 * Licensed under the Business Source License 1.1 (BSL 1.1).
 * See LICENSE file in the project root for details.
 */

import {useEffect} from 'react';
import {StyleSheet, Text, View} from 'react-native';
import {useSshSessions} from '../../host/ssh/link';
import {list, write} from '../../host/terminals';
import {getKeyboardState, hide} from '../keyboard/controller';
import {Pressable} from '../Pressable';
import {useStyles, type Chrome} from '../shell/useChrome';

/** Under the terminal whose connection ended: Reconnect sends the line its script waits for. */
export function SshLostBar({ptyId}: {ptyId?: string | null}) {
  const styles = useStyles(makeStyles);
  const lost = useSshSessions(s => !!ptyId && !!s.lost[s.nonces[ptyId]]);
  const entry = lost ? list().find(e => e.ptyId === ptyId) : undefined;
  const closed = !!entry && entry.exitCode === undefined;
  // Nothing can be typed until Reconnect, and the keyboard leaves little room. Once per loss: a later tap may open it.
  useEffect(() => {
    const keyboard = getKeyboardState();
    if (closed && keyboard.visible && keyboard.surface === 'terminal') {
      useSshSessions.setState(s => ({reopen: {...s.reopen, [ptyId!]: true}}));
      hide();
    }
  }, [closed, ptyId]);
  if (!entry || !closed) {
    return null;
  }
  return (
    <View style={styles.bar} accessibilityLiveRegion="polite">
      <Text style={styles.text} numberOfLines={2}>
        Connection to {entry.name} closed
      </Text>
      <Pressable
        style={styles.button}
        onPress={() => {
          useSshSessions.setState(({reopen: {[entry.ptyId]: wasOpen, ...reopen}}) => ({
            reopen,
            keyboardFor: wasOpen ? entry.ptyId : null,
          }));
          void write(entry.id, '\n').catch(() => {});
        }}
        accessibilityRole="button"
        accessibilityLabel="Reconnect">
        <Text style={styles.label}>Reconnect</Text>
      </Pressable>
    </View>
  );
}

const makeStyles = ({tokens, z, tap}: Chrome) =>
  StyleSheet.create({
    // One row: a second one would take the height of two more terminal lines.
    bar: {flexDirection: 'row', alignItems: 'center', gap: z(8), paddingHorizontal: z(12)},
    text: {flex: 1, color: tokens.fg, fontSize: z(13)},
    button: {minHeight: Math.max(48, tap), minWidth: 48, justifyContent: 'center', paddingHorizontal: z(16), backgroundColor: tokens.primaryBg},
    label: {color: tokens.buttonFg, fontWeight: '700', fontSize: z(14)},
  });
