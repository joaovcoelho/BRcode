/*
 * Copyright (c) 2026 João Vitor Coelho
 * Licensed under the Business Source License 1.1 (BSL 1.1).
 * See LICENSE file in the project root for details.
 */

import { useMemo, useState } from 'react';
import { Pressable, StyleSheet, Text, View } from 'react-native';
import type { ChromeTokens } from '../../host/themes';
import { Icon } from '../Icon';
import { titleFor } from '../layout';
import { RunMenu } from './RunMenu';
import { useShared } from './styles';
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
  const { z, tap } = useChrome();
  const shared = useShared();
  const styles = useMemo(() => makeStyles(tokens, z, tap), [tokens, z, tap]);
  const icon = z(ICON_SIZE);
  return (
    <View testID="part-title" style={styles.toolbar}>
      <Pressable onPress={onFiles} style={shared.iconBtn} accessibilityLabel="Files">
        <Icon name="menu" size={icon} />
      </Pressable>
      <Text testID="title-text" style={styles.title} numberOfLines={1} ellipsizeMode="head">
        {titleFor(workspaceName, openFile)}
      </Text>
      <Pressable onPress={onPalette} style={shared.iconBtn} accessibilityLabel="Command palette">
        <Icon name="keyboard" size={icon} />
      </Pressable>
      <Pressable
        testID="run-active"
        onPress={onRun}
        onLongPress={() => setRunMenuOpen(true)}
        style={shared.iconBtn}
        accessibilityLabel="Run"
        accessibilityActions={[{name: 'longpress', label: 'Run menu'}]}
        onAccessibilityAction={() => setRunMenuOpen(true)}>
        <Icon name="play" size={icon} />
      </Pressable>
      {debugStopped ? null : (
        <Pressable
          testID="run-menu"
          onPress={() => setRunMenuOpen(true)}
          style={shared.iconBtn}
          accessibilityRole="button"
          accessibilityLabel="Run menu">
          <Icon name="chevron-down" size={icon} />
        </Pressable>
      )}
      {debugStopped ? (
        <>
          <Pressable onPress={onContinueDebug} style={shared.iconBtn} accessibilityLabel="Continue">
            <Icon name="debug-continue" size={icon} />
          </Pressable>
          <Pressable onPress={onStopDebug} style={shared.iconBtn} accessibilityLabel="Stop">
            <Icon name="debug-stop" size={icon} />
          </Pressable>
        </>
      ) : null}
      <Pressable onPress={onTerminal} style={shared.iconBtn} accessibilityLabel="Terminal">
        <Icon name="terminal" size={icon} />
      </Pressable>
      <Pressable onPress={onMenu} style={shared.iconBtn} accessibilityLabel="Menu">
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

const makeStyles = (tokens: ChromeTokens, z: Chrome['z'], tap: number) =>
  StyleSheet.create({
    toolbar: {
      flexDirection: 'row',
      alignItems: 'center',
      minHeight: Math.max(tap + 4, z(48)),
      paddingHorizontal: z(4),
      backgroundColor: tokens.titleBar,
      borderBottomWidth: StyleSheet.hairlineWidth,
      borderBottomColor: tokens.border,
      gap: z(4),
    },
    title: { color: tokens.fg, fontSize: z(15), fontWeight: '600', flex: 1 },
  });
