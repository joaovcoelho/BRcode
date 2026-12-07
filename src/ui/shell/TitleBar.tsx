/*
 * Copyright (c) 2026 João Vitor Coelho
 * Licensed under the Business Source License 1.1 (BSL 1.1).
 * See LICENSE file in the project root for details.
 */

import { useMemo, useState } from 'react';
import { Pressable, StyleSheet, Text, View } from 'react-native';
import type { ChromeTokens } from '../../host/themes';
import { Icon } from '../Icon';
import { TITLE_BAR_HEIGHT, titleFor } from '../layout';
import { RunMenu } from './RunMenu';
import { useChrome, type Chrome } from './useChrome';

type Props = {
  tokens: ChromeTokens;
  workspaceName: string | undefined;
  openFile: { name: string; dirty: boolean } | null;
  debugStopped: boolean;
  onFiles: () => void;
  onPalette: () => void;
  onRun: () => void;
  onStartDebugging: () => void;
  onRunAndDebug: () => void;
  onContinueDebug: () => void;
  onStopDebug: () => void;
  onTerminal: () => void;
  onMenu: () => void;
};

export function TitleBar({
  tokens,
  workspaceName,
  openFile,
  debugStopped,
  onFiles,
  onPalette,
  onRun,
  onStartDebugging,
  onRunAndDebug,
  onContinueDebug,
  onStopDebug,
  onTerminal,
  onMenu,
}: Props) {
  const [runMenuOpen, setRunMenuOpen] = useState(false);
  const { zb } = useChrome();
  const styles = useMemo(() => makeStyles(tokens, zb), [tokens, zb]);
  const icon = zb(ICON_SIZE);
  return (
    <View testID="part-title" style={styles.toolbar}>
      <Pressable onPress={onFiles} style={styles.iconBtn} accessibilityLabel="Files">
        <Icon name="menu" size={icon} />
      </Pressable>
      <Text testID="title-text" style={styles.title} numberOfLines={1} ellipsizeMode="head">
        {titleFor(workspaceName, openFile)}
      </Text>
      <Pressable onPress={onPalette} style={styles.iconBtn} accessibilityLabel="Command palette">
        <Icon name="keyboard" size={icon} />
      </Pressable>
      <Pressable
        testID="run-active"
        onPress={onRun}
        onLongPress={() => setRunMenuOpen(true)}
        style={styles.iconBtn}
        accessibilityLabel="Run"
        accessibilityActions={[{name: 'longpress', label: 'Run menu'}]}
        onAccessibilityAction={() => setRunMenuOpen(true)}>
        <Icon name="play" size={icon} />
      </Pressable>
      {debugStopped ? null : (
        <Pressable
          testID="run-menu"
          onPress={() => setRunMenuOpen(true)}
          style={styles.iconBtn}
          accessibilityRole="button"
          accessibilityLabel="Run menu">
          <Icon name="chevron-down" size={icon} />
        </Pressable>
      )}
      {debugStopped ? (
        <>
          <Pressable onPress={onContinueDebug} style={styles.iconBtn} accessibilityLabel="Continue">
            <Icon name="debug-continue" size={icon} />
          </Pressable>
          <Pressable onPress={onStopDebug} style={styles.iconBtn} accessibilityLabel="Stop">
            <Icon name="debug-stop" size={icon} />
          </Pressable>
        </>
      ) : null}
      <Pressable onPress={onTerminal} style={styles.iconBtn} accessibilityLabel="Terminal">
        <Icon name="terminal" size={icon} />
      </Pressable>
      <Pressable onPress={onMenu} style={styles.iconBtn} accessibilityLabel="Menu">
        <Icon name="kebab-vertical" size={icon} />
      </Pressable>
      <RunMenu
        visible={runMenuOpen}
        onClose={() => setRunMenuOpen(false)}
        onRunFile={onRun}
        onStartDebugging={onStartDebugging}
        onRunAndDebug={onRunAndDebug}
      />
    </View>
  );
}

const ICON_SIZE = 24;

// The bar and its buttons keep their size at every zoom level: only the glyphs and the title text grow.
const makeStyles = (tokens: ChromeTokens, zb: Chrome['zb']) =>
  StyleSheet.create({
    toolbar: {
      flexDirection: 'row',
      alignItems: 'center',
      height: TITLE_BAR_HEIGHT,
      paddingHorizontal: 4,
      backgroundColor: tokens.titleBar,
      borderBottomWidth: StyleSheet.hairlineWidth,
      borderBottomColor: tokens.border,
      gap: 4,
    },
    iconBtn: { minWidth: 44, minHeight: 44, alignItems: 'center', justifyContent: 'center' },
    title: { color: tokens.fg, fontSize: zb(15), fontWeight: '600', flex: 1 },
  });
