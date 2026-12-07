/*
 * Copyright (c) 2026 João Vitor Coelho
 * Licensed under the Business Source License 1.1 (BSL 1.1).
 * See LICENSE file in the project root for details.
 */

import { useState } from 'react';
import { Pressable, StyleSheet, Text, View } from 'react-native';
import type { ChromeTokens } from '../../host/themes';
import { Icon } from '../Icon';
import { titleFor } from '../layout';
import { RunMenu } from './RunMenu';
import { shared } from './styles';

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
  return (
    <View testID="part-title" style={[styles.toolbar, {backgroundColor: tokens.bg}]}>
      <Pressable onPress={onFiles} style={shared.iconBtn} accessibilityLabel="Files">
        <Icon name="menu" />
      </Pressable>
      <Text testID="title-text" style={styles.title} numberOfLines={1} ellipsizeMode="head">
        {titleFor(workspaceName, openFile)}
      </Text>
      <Pressable onPress={onPalette} style={shared.iconBtn} accessibilityLabel="Command palette">
        <Icon name="keyboard" />
      </Pressable>
      <Pressable
        testID="run-active"
        onPress={onRun}
        onLongPress={() => setRunMenuOpen(true)}
        style={shared.iconBtn}
        accessibilityLabel="Run"
        accessibilityActions={[{name: 'longpress', label: 'Run menu'}]}
        onAccessibilityAction={() => setRunMenuOpen(true)}>
        <Icon name="play" />
      </Pressable>
      {debugStopped ? null : (
        <Pressable
          testID="run-menu"
          onPress={() => setRunMenuOpen(true)}
          style={shared.iconBtn}
          accessibilityRole="button"
          accessibilityLabel="Run menu">
          <Icon name="chevron-down" />
        </Pressable>
      )}
      {debugStopped ? (
        <>
          <Pressable onPress={onContinueDebug} style={shared.iconBtn} accessibilityLabel="Continue">
            <Icon name="debug-continue" />
          </Pressable>
          <Pressable onPress={onStopDebug} style={shared.iconBtn} accessibilityLabel="Stop">
            <Icon name="debug-stop" />
          </Pressable>
        </>
      ) : null}
      <Pressable onPress={onTerminal} style={shared.iconBtn} accessibilityLabel="Terminal">
        <Icon name="terminal" />
      </Pressable>
      <Pressable onPress={onMenu} style={shared.iconBtn} accessibilityLabel="Menu">
        <Icon name="kebab-vertical" />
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

const styles = StyleSheet.create({
  toolbar: {
    flexDirection: 'row',
    alignItems: 'center',
    minHeight: 48,
    paddingHorizontal: 4,
    backgroundColor: '#2d2d2d',
    borderBottomWidth: StyleSheet.hairlineWidth,
    borderBottomColor: '#111',
    gap: 4,
  },
  title: { color: '#fff', fontSize: 15, fontWeight: '600', flex: 1 },
});
