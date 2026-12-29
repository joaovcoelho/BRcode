/*
 * Copyright (c) 2026 João Vitor Coelho
 * Licensed under the Business Source License 1.1 (BSL 1.1).
 * See LICENSE file in the project root for details.
 */

import {useEffect, useState} from 'react';
import {StyleSheet, Text, View} from 'react-native';
import {allowedPages, onPageScripts, revokePageScripts} from '../../host/pageScripts';
import {Pressable} from '../Pressable';
import {useStyles, type Chrome} from '../shell/useChrome';

/** Every page the user let run code, in any project, and the way to take it back. */
export function PageScripts() {
  const styles = useStyles(makeStyles);
  const [pages, setPages] = useState(allowedPages);
  useEffect(() => onPageScripts(() => setPages(allowedPages())), []);
  return (
    <View testID="page-scripts" style={styles.row}>
      <Text style={styles.title}>Pages that may run scripts</Text>
      {pages.length ? null : <Text style={styles.about}>No page may run scripts.</Text>}
      {pages.map(page => (
        <View key={`${page.root}\n${page.file}`} style={styles.page}>
          <View style={styles.names}>
            <Text style={styles.file}>{page.file}</Text>
            <Text style={styles.about}>{page.project}</Text>
          </View>
          <Pressable
            style={styles.revoke}
            onPress={() => void revokePageScripts(page)}
            accessibilityRole="button"
            accessibilityLabel={`Revoke ${page.file} in ${page.project}`}
          >
            <Text style={styles.link}>Revoke</Text>
          </Pressable>
        </View>
      ))}
    </View>
  );
}

const makeStyles = ({tokens, z, tap}: Chrome) =>
  StyleSheet.create({
    row: {paddingHorizontal: z(12), paddingVertical: z(10), gap: z(4)},
    title: {color: tokens.headerFg, fontSize: z(16), fontWeight: '700'},
    about: {color: tokens.fg, fontSize: z(12)},
    page: {flexDirection: 'row', alignItems: 'center', gap: z(8)},
    names: {flex: 1},
    file: {color: tokens.fg, fontSize: z(14)},
    revoke: {minWidth: 48, minHeight: Math.max(48, tap), justifyContent: 'center', paddingHorizontal: z(8)},
    link: {color: tokens.link, fontSize: z(15)},
  });
