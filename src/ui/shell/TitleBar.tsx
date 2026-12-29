/*
 * Copyright (c) 2026 João Vitor Coelho
 * Licensed under the Business Source License 1.1 (BSL 1.1).
 * See LICENSE file in the project root for details.
 */

import { useMemo, useRef, type ElementRef } from 'react';
import { ScrollView, StyleSheet, Text, View, type ScrollViewInstance } from 'react-native';
import { Pressable } from '../Pressable';
import type { ChromeTokens } from '../../host/themes';
import { Icon } from '../Icon';
import { TITLE_BAR_HEIGHT, titleFor } from '../layout';
import { useTrayAnchor } from './DropTray';
import { RunMenu } from './RunMenu';
import { useChrome, type Chrome } from './useChrome';
import type { PagePress } from './usePagePreview';
import type { MenuCommands } from './WorkbenchMenu';

type Target = ElementRef<typeof Pressable> | null;

type Props = {
  tokens: ChromeTokens;
  workspaceName: string | undefined;
  openFile: { name: string; dirty: boolean } | null;
  debugStopped: boolean;
  commands: MenuCommands;
  press: (button: 'files' | 'terminal') => PagePress;
  onPalette: () => void;
  onRun: () => void;
  onContinueDebug: () => void;
  onStopDebug: () => void;
  /** Opens the menu tray under `target`. */
  onMenu: (target: Target) => void;
};

// Narrow buttons with a hit slop: icons sit close together, each touch target stays 44 dp wide.
const SLOP = { left: 4, right: 4 };

export function TitleBar({
  tokens,
  workspaceName,
  openFile,
  debugStopped,
  commands,
  press,
  onPalette,
  onRun,
  onContinueDebug,
  onStopDebug,
  onMenu,
}: Props) {
  const runTray = useTrayAnchor();
  const runRef = useRef<Target>(null);
  const menuRef = useRef<Target>(null);
  const titleRef = useRef<ScrollViewInstance>(null);
  const { zb } = useChrome();
  const styles = useMemo(() => makeStyles(tokens, zb), [tokens, zb]);
  const icon = zb(ICON_SIZE);
  return (
    <View testID="part-title" style={styles.toolbar}>
      <Pressable {...press('files')} style={styles.iconBtn} hitSlop={SLOP} accessibilityLabel="Files">
        <Icon name="menu" size={icon} />
      </Pressable>
      {/* The whole title, scrolled to its end so the file name shows; swipe left for the folder. */}
      <ScrollView
        ref={titleRef}
        horizontal
        showsHorizontalScrollIndicator={false}
        style={styles.titleScroll}
        contentContainerStyle={styles.titleContent}
        onContentSizeChange={() => titleRef.current?.scrollToEnd({ animated: false })}>
        <Text testID="title-text" style={styles.title} numberOfLines={1}>
          {titleFor(workspaceName, openFile)}
        </Text>
      </ScrollView>
      <Pressable onPress={onPalette} style={styles.iconBtn} hitSlop={SLOP} accessibilityLabel="Command palette">
        <Icon name="keyboard" size={icon} />
      </Pressable>
      {debugStopped ? (
        <>
          <Pressable onPress={onContinueDebug} style={styles.iconBtn} hitSlop={SLOP} accessibilityLabel="Continue">
            <Icon name="debug-continue" size={icon} />
          </Pressable>
          <Pressable onPress={onStopDebug} style={styles.iconBtn} hitSlop={SLOP} accessibilityLabel="Stop">
            <Icon name="debug-stop" size={icon} />
          </Pressable>
        </>
      ) : (
        <Pressable
          ref={runRef}
          testID="run-active"
          onPress={() => runTray.open(runRef.current)}
          onLongPress={onRun}
          style={styles.iconBtn}
          hitSlop={SLOP}
          accessibilityRole="button"
          accessibilityLabel="Run"
          accessibilityHint="Opens the run menu; long press runs the file"
          accessibilityActions={[{ name: 'longpress', label: 'Run File' }]}
          onAccessibilityAction={onRun}>
          <Icon name="play" size={icon} />
        </Pressable>
      )}
      <Pressable {...press('terminal')} style={styles.iconBtn} hitSlop={SLOP} accessibilityLabel="Terminal">
        <Icon name="terminal" size={icon} />
      </Pressable>
      <Pressable ref={menuRef} onPress={() => onMenu(menuRef.current)} style={styles.iconBtn} hitSlop={SLOP} accessibilityLabel="Menu">
        <Icon name="kebab-vertical" size={icon} />
      </Pressable>
      <RunMenu anchor={runTray.anchor} onClose={runTray.close} commands={commands} />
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
      paddingHorizontal: 8,
      backgroundColor: tokens.titleBar,
      borderBottomWidth: StyleSheet.hairlineWidth,
      borderBottomColor: tokens.border,
    },
    iconBtn: { width: 36, height: 44, alignItems: 'center', justifyContent: 'center' },
    titleScroll: { flex: 1, marginHorizontal: 4 },
    titleContent: { alignItems: 'center', flexGrow: 1 },
    title: { color: tokens.fg, fontSize: zb(15), fontWeight: '600' },
  });
