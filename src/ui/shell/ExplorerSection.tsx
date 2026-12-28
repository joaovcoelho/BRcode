/*
 * Copyright (c) 2026 João Vitor Coelho
 * Licensed under the Business Source License 1.1 (BSL 1.1).
 * See LICENSE file in the project root for details.
 */

import {useEffect, useState, type ReactNode} from 'react';
import {StyleSheet, Text, View} from 'react-native';
import {storageGet, storageSet} from '../../host/configuration';
import {Icon} from '../Icon';
import {Pressable} from '../Pressable';
import {treePad} from '../TreeGuides';
import {TREE} from '../treeValues';
import {useStyles, type Chrome} from './useChrome';

const CLOSED_KEY = 'explorer.sectionClosed';

const readClosed = () => {
  try {
    return storageGet(CLOSED_KEY, 'workspace') === true;
  } catch {
    return false;
  }
};

/** Whether the project's rows show; kept per project. A row to reveal opens them. */
export function useExplorerSection(revealUri: string | null) {
  const [closed, setClosed] = useState(readClosed);
  const close = (value: boolean) => {
    setClosed(value);
    void storageSet(CLOSED_KEY, value, 'workspace').catch(() => {});
  };
  useEffect(() => {
    if (revealUri && closed) {
      close(false);
    }
  }, [revealUri, closed]);
  return {closed, close};
}

/** VS Code's section row: the project's name opens and closes its rows, and the actions follow it. They go under it when the name has no room. */
export function ExplorerSectionHeader({name, closed, onToggle, children}: {name: string; closed: boolean; onToggle: () => void; children: ReactNode}) {
  const styles = useStyles(makeStyles);
  return (
    <View style={styles.row}>
      <Pressable
        testID="explorer-section"
        style={styles.name}
        onPress={onToggle}
        accessibilityRole="button"
        accessibilityLabel={name}
        accessibilityState={{expanded: !closed}}>
        <Icon name={closed ? 'chevron-right' : 'chevron-down'} size={TREE.twistie} />
        <Text style={styles.text} numberOfLines={1}>
          {name}
        </Text>
      </Pressable>
      {children}
    </View>
  );
}

const MIN_NAME = 48;

const makeStyles = ({tokens, z, tap}: Chrome) => {
  const beforeName = treePad(0, z) + z(TREE.twistie + TREE.twistieGap);
  return StyleSheet.create({
    row: {flexDirection: 'row', flexWrap: 'wrap', alignItems: 'center', justifyContent: 'flex-end'},
    name: {
      flexGrow: 1,
      flexShrink: 1,
      flexBasis: beforeName + z(MIN_NAME),
      flexDirection: 'row',
      alignItems: 'center',
      gap: z(TREE.twistieGap),
      paddingLeft: treePad(0, z),
      minHeight: Math.max(48, tap),
    },
    text: {flexShrink: 1, color: tokens.fg, fontWeight: '700', fontSize: z(14)},
  });
};
