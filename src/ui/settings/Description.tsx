/*
 * Copyright (c) 2026 João Vitor Coelho
 * Licensed under the Business Source License 1.1 (BSL 1.1).
 * See LICENSE file in the project root for details.
 */

import {useState} from 'react';
import {StyleSheet, Text} from 'react-native';
import type {Json} from '../../core/commands';
import {openExternal} from '../../host/app';
import {parseHintText} from '../overlays/hint';
import {useStyles, type Chrome} from '../shell/useChrome';

export type DescriptionLinks = {
  onSetting: (key: string) => void;
  onCommand: (id: string, args?: Json[]) => void;
};

// VS Code's description markdown: `#setting.id#` links, inline code, bold and web links.
const MARKS = /(`#[\w.-]+#`|#[a-zA-Z][\w-]*(?:\.[\w-]+)+#|`[^`]+`|\*\*[^*]+\*\*|\[[^\]]+\]\(https?:[^)\s]+\))/;

export function Description(props: DescriptionLinks & {text: string; markdown: boolean}) {
  const styles = useStyles(makeStyles);
  const [pressed, setPressed] = useState<string | null>(null);
  if (!props.markdown) {
    return <Text style={styles.text}>{props.text}</Text>;
  }
  const link = (key: string, text: string, label: string, onPress: () => void) => (
    <Text
      key={key}
      style={[styles.link, pressed === key && styles.pressed]}
      onPressIn={() => setPressed(key)}
      onPressOut={() => setPressed(null)}
      onPress={onPress}
      accessibilityRole="link"
      accessibilityLabel={label}>
      {text}
    </Text>
  );
  const inline = (text: string, at: number) =>
    text.split(MARKS).map((part, i) => {
      const key = `${at}.${i}`;
      if (i % 2 === 0) {
        return part;
      }
      const setting = /^`?#(.+?)#`?$/.exec(part)?.[1];
      if (setting) {
        return link(key, setting, `Show setting ${setting}`, () => props.onSetting(setting));
      }
      const web = /^\[([^\]]+)\]\((.+)\)$/.exec(part);
      if (web) {
        return link(key, web[1], web[1], () => void openExternal(web[2]).catch(() => {}));
      }
      return part.startsWith('`') ? (
        <Text key={key} style={styles.code}>{part.slice(1, -1)}</Text>
      ) : (
        <Text key={key} style={styles.bold}>{part.slice(2, -2)}</Text>
      );
    });
  return (
    <Text style={styles.text}>
      {parseHintText(props.text).map((part, i) =>
        part.command ? link(String(i), part.text, part.text, () => props.onCommand(part.command!, part.args)) : inline(part.text, i),
      )}
    </Text>
  );
}

const makeStyles = ({tokens, z}: Chrome) =>
  StyleSheet.create({
    text: {color: tokens.fgMuted, fontSize: z(14), lineHeight: z(20)},
    link: {color: tokens.link},
    pressed: {backgroundColor: tokens.ripple},
    code: {color: tokens.fgSoft, backgroundColor: tokens.hover, fontFamily: 'monospace'},
    bold: {fontWeight: '700'},
  });
