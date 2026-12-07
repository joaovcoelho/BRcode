/*
 * Copyright (c) 2025 João Vitor Coelho
 * Licensed under the Business Source License 1.1 (BSL 1.1).
 * See LICENSE file for details.
 */

import {useState, type ReactNode} from 'react';
import {BackHandler, ScrollView, StyleSheet, Text, View} from 'react-native';
import {Pressable} from './Pressable';
import {storageGet, storageSet} from '../host/configuration';
import {useStyles, type Chrome} from './shell/useChrome';
import {TERMS_TEXT, TERMS_VERSION} from './terms';

const ACCEPTED_KEY = 'brcode.terms.accepted';

/** Shows TERMS.md until the user accepts this version; declining closes the app. */
export function TermsGate(props: {children: ReactNode}) {
  const styles = useStyles(makeStyles);
  const [accepted, setAccepted] = useState(() => storageGet(ACCEPTED_KEY, 'app') === TERMS_VERSION);
  if (accepted) {
    return <>{props.children}</>;
  }
  return (
    <View style={styles.root} testID="terms-gate">
      <ScrollView contentContainerStyle={styles.body}>
        {TERMS_TEXT.split('\n').map((line, i) => termsLine(line, i, styles))}
      </ScrollView>
      <View style={styles.row}>
        <Pressable
          style={styles.plain}
          accessibilityRole="button"
          accessibilityLabel="Decline the terms and close BRcode"
          onPress={() => BackHandler.exitApp()}
        >
          <Text style={styles.plainText}>Decline</Text>
        </Pressable>
        <Pressable
          style={styles.primary}
          accessibilityRole="button"
          accessibilityLabel="Accept the terms"
          onPress={() => {
            void storageSet(ACCEPTED_KEY, TERMS_VERSION, 'app');
            setAccepted(true);
          }}
        >
          <Text style={styles.primaryText}>Accept</Text>
        </Pressable>
      </View>
    </View>
  );
}

// Plain rendering of the few markdown forms TERMS.md uses: headings, bullets, [text](link).
function termsLine(line: string, key: number, styles: ReturnType<typeof makeStyles>) {
  const text = line.replace(/\[([^\]]+)\]\([^)]+\)/g, '$1');
  if (text.startsWith('# ')) {
    return <Text key={key} style={styles.h1}>{text.slice(2)}</Text>;
  }
  if (text.startsWith('## ')) {
    return <Text key={key} style={styles.h2}>{text.slice(3)}</Text>;
  }
  if (text.startsWith('- ')) {
    return <Text key={key} style={styles.p}>{`• ${text.slice(2)}`}</Text>;
  }
  return text ? <Text key={key} style={styles.p}>{text}</Text> : <View key={key} style={styles.gap} />;
}

const makeStyles = ({tokens}: Chrome) =>
  StyleSheet.create({
    root: {flex: 1, backgroundColor: tokens.bg},
    body: {padding: 20},
    h1: {color: tokens.fg, fontSize: 20, fontWeight: '700', marginBottom: 8},
    h2: {color: tokens.fg, fontSize: 16, fontWeight: '600', marginTop: 8},
    p: {color: tokens.fgDim, lineHeight: 20},
    gap: {height: 8},
    row: {
      flexDirection: 'row',
      justifyContent: 'flex-end',
      gap: 8,
      padding: 12,
      borderTopWidth: 1,
      borderTopColor: tokens.separator,
    },
    primary: {
      minHeight: 44,
      paddingHorizontal: 20,
      justifyContent: 'center',
      backgroundColor: tokens.buttonBg,
      borderRadius: 4,
    },
    primaryText: {color: tokens.buttonFg, fontWeight: '600'},
    plain: {minHeight: 44, paddingHorizontal: 20, justifyContent: 'center'},
    plainText: {color: tokens.fgDim},
  });
