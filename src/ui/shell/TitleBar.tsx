/*
 * Copyright (c) 2026 João Vitor Coelho
 * Licensed under the Business Source License 1.1 (BSL 1.1).
 * See LICENSE file in the project root for details.
 */

import { useMemo, useRef, useState, type ElementRef } from 'react';
import { type GestureResponderEvent, ScrollView, StyleSheet, Text, useWindowDimensions, View, type ScrollViewInstance } from 'react-native';
import { Pressable } from '../Pressable';
import type { ChromeTokens } from '../../host/themes';
import { Icon } from '../Icon';
import { TITLE_BAR_HEIGHT, titleFor } from '../layout';
import type { Anchor } from '../quickAccess';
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
  /** A tap on the search box; `anchor` is where the box is in the window. */
  onSearch: (anchor?: Anchor) => void;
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
  onSearch,
  onRun,
  onContinueDebug,
  onStopDebug,
  onMenu,
}: Props) {
  const runTray = useTrayAnchor();
  const runRef = useRef<Target>(null);
  const menuRef = useRef<Target>(null);
  const { zb } = useChrome();
  const styles = useMemo(() => makeStyles(tokens, zb), [tokens, zb]);
  const icon = zb(ICON_SIZE);
  return (
    <View testID="part-title" style={styles.toolbar}>
      <Pressable {...press('files')} style={styles.iconBtn} hitSlop={SLOP} accessibilityLabel="Files">
        <Icon name="menu" size={icon} />
      </Pressable>
      <SearchBox tokens={tokens} workspaceName={workspaceName} openFile={openFile} onSearch={onSearch} />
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
const WIDE_DP = 600;
const SWIPE_DP = 12;

/** VS Code's Command Center: folder and file, and a tap opens the list of files and commands. */
function SearchBox({ tokens, workspaceName, openFile, onSearch }: Pick<Props, 'tokens' | 'workspaceName' | 'openFile' | 'onSearch'>) {
  const { zb } = useChrome();
  const styles = useMemo(() => makeStyles(tokens, zb), [tokens, zb]);
  const { width } = useWindowDimensions();
  const [down, setDown] = useState(false);
  const [slot, setSlot] = useState({ x: 0, width: 0 });
  const box = useRef<ElementRef<typeof View>>(null);
  const anchor = useRef<Anchor>(undefined);
  const startX = useRef<number>(undefined);
  const titleRef = useRef<ScrollViewInstance>(null);
  // On a wide window the box sits in the middle of the bar, as far as the buttons leave room.
  const boxWidth = Math.min(Math.max(width * 0.38, 240), 600, slot.width || width);
  const centred = width >= WIDE_DP && slot.width > 0;
  const press = {
    onPressIn: (event?: GestureResponderEvent) => {
      startX.current = event?.nativeEvent?.pageX;
      setDown(true);
      box.current?.measureInWindow((x, _y, w) => (anchor.current = { x, width: w }));
    },
    onPressOut: () => setDown(false),
    // A name that fits has nothing to scroll, so a sideways swipe on it ends here as a press.
    onPress: (event?: GestureResponderEvent) => {
      const moved = Math.abs((event?.nativeEvent?.pageX ?? 0) - (startX.current ?? event?.nativeEvent?.pageX ?? 0));
      if (moved < SWIPE_DP) {
        onSearch(anchor.current);
      }
    },
  };
  const color = down ? tokens.ccActiveFg : tokens.ccFg;
  const spoken = `Search ${workspaceName || 'BRcode'}` + (openFile ? `, ${openFile.name}${openFile.dirty ? ', unsaved changes' : ''}` : '');
  return (
    <View style={styles.slot} onLayout={(e) => setSlot({ x: e.nativeEvent.layout.x, width: e.nativeEvent.layout.width })}>
      <Pressable
        {...press}
        feedback={false}
        style={[styles.boxTouch, centred && { width: boxWidth, marginLeft: Math.min(Math.max((width - boxWidth) / 2 - slot.x, 0), slot.width - boxWidth) }]}
        accessibilityRole="button"
        accessibilityLabel={spoken}>
        <View ref={box} testID="search-box" style={[styles.box, down && styles.boxDown]}>
          <Icon name="search" size={zb(16)} color={color} />
          {/* The whole title, scrolled to its end so the file name shows; swipe for the folder. */}
          <ScrollView
            ref={titleRef}
            horizontal
            showsHorizontalScrollIndicator={false}
            style={styles.titleScroll}
            contentContainerStyle={styles.titleContent}
            onContentSizeChange={() => titleRef.current?.scrollToEnd({ animated: false })}>
            <Pressable {...press} feedback={false} accessible={false} style={styles.titlePress}>
              <Text testID="title-text" style={[styles.title, { color }]} numberOfLines={1}>
                {titleFor(workspaceName, openFile)}
              </Text>
            </Pressable>
          </ScrollView>
        </View>
      </Pressable>
    </View>
  );
}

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
    slot: { flex: 1, marginHorizontal: 4 },
    boxTouch: { height: 48, justifyContent: 'center' },
    box: {
      height: 32,
      flexDirection: 'row',
      alignItems: 'center',
      justifyContent: 'center',
      gap: 6,
      paddingHorizontal: 8,
      borderRadius: 6,
      borderWidth: 1,
      borderColor: tokens.ccBorder,
      backgroundColor: tokens.ccBg,
    },
    boxDown: { backgroundColor: tokens.ccActiveBg, borderColor: tokens.ccActiveBorder },
    titleScroll: { flexGrow: 0, flexShrink: 1 },
    titleContent: { alignItems: 'center' },
    titlePress: { height: 30, justifyContent: 'center' },
    title: { fontSize: zb(14) },
  });
