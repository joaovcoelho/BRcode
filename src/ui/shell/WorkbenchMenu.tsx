/*
 * Copyright (c) 2026 João Vitor Coelho
 * Licensed under the Business Source License 1.1 (BSL 1.1).
 * See LICENSE file in the project root for details.
 */

import {Fragment, useMemo, useState} from 'react';
import {LayoutAnimation, StyleSheet, Text} from 'react-native';
import {Pressable} from '../Pressable';
import type {ChromeTokens} from '../../host/themes';
import {Icon} from '../Icon';
import {DropTray, TrayRow, TraySeparator, type TrayAnchor} from './DropTray';
import {MENUBAR, menuGroups} from './menubar';
import {useShared} from './styles';
import {useChrome} from './useChrome';

export type MenuCommands = {
  has: (command: string) => boolean;
  run: (command: string) => void;
  /** A toggle's state, or undefined for a plain command. */
  checked: (command: string) => boolean | undefined;
  enabled: (command: string) => boolean;
};

/** The title bar menu: VS Code's menu bar stacked, each menu unfolding its commands in place. */
export function WorkbenchMenu({anchor, onClose, commands}: {anchor: TrayAnchor | null; onClose: () => void; commands: MenuCommands}) {
  const [expanded, setExpanded] = useState<string | null>(null);
  const {tokens, z} = useChrome();
  const shared = useShared();
  const styles = useMemo(() => makeStyles(tokens), [tokens]);
  const menus = MENUBAR.map(m => ({...m, groups: menuGroups(m.items, commands.has)})).filter(m => m.groups.length);
  const close = () => {
    setExpanded(null);
    onClose();
  };
  return (
    <DropTray anchor={anchor} label="Menu" onClose={close}>
      {menus.map(menu => {
        const open = expanded === menu.id;
        return (
          <Fragment key={menu.id}>
            <Pressable
              testID={`menubar-${menu.id}`}
              style={[shared.menuRow, styles.head]}
              onPress={() => {
                LayoutAnimation.configureNext(LayoutAnimation.create(160, 'easeInEaseOut', 'opacity'));
                setExpanded(open ? null : menu.id);
              }}
              accessibilityRole="button"
              accessibilityLabel={menu.title}
              accessibilityState={{expanded: open}}>
              <Text style={[shared.menuLabel, styles.grow, open && styles.strong]}>{menu.title}</Text>
              <Icon name={open ? 'chevron-down' : 'chevron-right'} size={z(16)} color={tokens.fgMuted} />
            </Pressable>
            {open
              ? menu.groups.map((group, i) => (
                  <Fragment key={group[0].group}>
                    {i > 0 ? <TraySeparator nested /> : null}
                    {group.map((it, j) => (
                      <TrayRow
                        key={it.command}
                        inset
                        guide={{last: i === menu.groups.length - 1 && j === group.length - 1}}
                        title={it.title}
                        checked={commands.checked(it.command)}
                        disabled={!commands.enabled(it.command)}
                        onPress={() => {
                          close();
                          commands.run(it.command);
                        }}
                      />
                    ))}
                  </Fragment>
                ))
              : null}
          </Fragment>
        );
      })}
    </DropTray>
  );
}

const makeStyles = (tokens: ChromeTokens) =>
  StyleSheet.create({
    head: {flexDirection: 'row', alignItems: 'center', gap: 8},
    grow: {flex: 1},
    strong: {fontWeight: '600', color: tokens.fg},
  });
