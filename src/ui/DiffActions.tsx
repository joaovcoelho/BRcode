/*
 * Copyright (c) 2026 João Vitor Coelho
 * Licensed under the Business Source License 1.1 (BSL 1.1).
 * See LICENSE file for details.
 */

// The answers an extension offers for the comparison on screen, such as Accept and Reject for a proposed change:
// its editor title buttons whose condition holds here and would not hold for just any comparison.

import {useEffect, useReducer, useState} from 'react';
import {StyleSheet, Text, View} from 'react-native';
import type {Json} from '../core/commands';
import {evaluateWhen} from '../core/when';
import {executeCommand, getContext, subscribeContext} from '../host/commands';
import {getConfiguration} from '../host/configuration';
import {listExtensions, readTitleActions, type TitleAction} from '../host/extensions';
import {Pressable} from './Pressable';
import {useStyles, type Chrome} from './shell/useChrome';

const TARGET = 48;

const setting = (key: string): Json | undefined => (key.startsWith('config.') ? getConfiguration(key.slice('config.'.length)) ?? null : undefined);
/** Any comparison: a button that needs no more than this is a general tool, not an answer. */
const inAnyComparison = (key: string): Json => (key === 'isInDiffEditor' ? true : setting(key) ?? null);
const inComparison = (uri: string) => (key: string): Json => {
  const known: Record<string, Json> = {resourceScheme: uri.slice(0, uri.indexOf(':')), resource: uri, isInDiffEditor: true};
  return known[key] ?? setting(key) ?? getContext(key);
};

export function actionsFor(actions: TitleAction[], uri: string): TitleAction[] {
  const here = inComparison(uri);
  return actions.filter(
    (action, i) =>
      !!action.when && evaluateWhen(action.when, here) && !evaluateWhen(action.when, inAnyComparison) && actions.findIndex(a => a.command === action.command) === i,
  );
}

/** "Agent: Accept Proposed Changes" becomes "Accept" when no other button starts with that word. */
export function shortLabels(actions: TitleAction[]): string[] {
  const titles = actions.map(a => a.title.replace(/^[^:]+:\s*/, ''));
  const first = titles.map(t => t.split(' ')[0]);
  return titles.map((title, i) => (actions.length > 1 && first.filter(word => word === first[i]).length === 1 ? first[i] : title));
}

export function DiffActions({uri}: {uri: string}) {
  const styles = useStyles(makeStyles);
  const [offered, setOffered] = useState<TitleAction[]>([]);
  const [busy, setBusy] = useState(false);
  const [, refresh] = useReducer((n: number) => n + 1, 0);
  useEffect(() => subscribeContext(refresh), []);
  useEffect(() => {
    let live = true;
    void Promise.all(listExtensions().filter(e => e.enablement === 'enabled').map(readTitleActions)).then(all => live && setOffered(all.flat()));
    return () => {
      live = false;
    };
  }, [uri]);
  const actions = actionsFor(offered, uri);
  if (!actions.length) {
    return null;
  }
  const labels = shortLabels(actions);
  const answer = async (command: string) => {
    setBusy(true);
    await executeCommand(command);
    setBusy(false);
  };
  return (
    <View testID="diff-actions" style={styles.row}>
      {actions.map((action, i) => (
        <Pressable
          key={action.command}
          testID={`diff-action-${action.command}`}
          accessibilityRole="button"
          accessibilityLabel={action.title}
          accessibilityState={{disabled: busy}}
          disabled={busy}
          style={[styles.button, i === 0 && styles.primary, busy && styles.busy]}
          onPress={() => void answer(action.command)}>
          <Text numberOfLines={1} style={[styles.label, i === 0 && styles.primaryLabel]}>
            {labels[i]}
          </Text>
        </Pressable>
      ))}
    </View>
  );
}

const makeStyles = ({tokens, z}: Chrome) =>
  StyleSheet.create({
    row: {flexDirection: 'row', gap: z(8), paddingHorizontal: z(12), paddingVertical: z(6), backgroundColor: tokens.titleBar},
    button: {
      flex: 1,
      minHeight: Math.max(TARGET, z(TARGET)),
      alignItems: 'center',
      justifyContent: 'center',
      paddingHorizontal: z(8),
      borderWidth: 1,
      borderColor: tokens.fgMuted,
      borderRadius: 4,
    },
    primary: {backgroundColor: tokens.primaryBg, borderColor: tokens.primaryBg},
    busy: {opacity: 0.5},
    label: {color: tokens.fg, fontSize: z(15), fontWeight: '600'},
    primaryLabel: {color: tokens.buttonFg},
  });
