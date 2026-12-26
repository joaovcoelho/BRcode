/*
 * Copyright (c) 2026 João Vitor Coelho
 * Licensed under the Business Source License 1.1 (BSL 1.1).
 * See LICENSE file in the project root for details.
 */

import { useEffect, useState } from 'react';
import { ScrollView, StyleSheet, Switch, Text, TextInput, View } from 'react-native';
import { Pressable } from './Pressable';
import { getConfiguration, updateConfiguration, type Json } from '../host/configuration';
import { COLOR_THEME_IDS } from '../host/themes';
import { SafeModal } from './overlays/SafeModal';
import { onEscapeKey } from './overlays/CardModal';
import { MAX_ZOOM_LEVEL, MIN_ZOOM_LEVEL, useChrome, useStyles, type Chrome } from './shell/useChrome';
import { useConfigVersion } from './shell/useConfigVersion';

type Control =
  | { kind: 'stepper'; min: number; max: number; step: number }
  | { kind: 'choice'; options: Array<string | number>; fallback?: string | number }
  | { kind: 'switch' }
  | { kind: 'dropdown'; options: Array<{ value: string; label: string }> }
  | { kind: 'text' };

type SettingRow = { id: string; title: string; control: Control };

const SETTINGS: SettingRow[] = [
  { id: 'editor.fontSize', title: 'Editor: Font Size', control: { kind: 'stepper', min: 6, max: 40, step: 1 } },
  { id: 'editor.fontFamily', title: 'Editor: Font Family', control: { kind: 'text' } },
  {
    id: 'editor.wordWrap',
    title: 'Editor: Word Wrap',
    // The editor wraps by default here, unlike desktop VS Code.
    control: { kind: 'choice', options: ['off', 'on', 'wordWrapColumn', 'bounded'], fallback: 'on' },
  },
  { id: 'editor.tabSize', title: 'Editor: Tab Size', control: { kind: 'choice', options: [2, 4, 8] } },
  { id: 'editor.lineNumbers', title: 'Editor: Line Numbers', control: { kind: 'choice', options: ['on', 'off', 'relative'] } },
  { id: 'editor.minimap.enabled', title: 'Editor > Minimap: Enabled', control: { kind: 'switch' } },
  { id: 'workbench.colorTheme', title: 'Workbench: Color Theme', control: { kind: 'choice', options: COLOR_THEME_IDS } },
  { id: 'window.autoDetectColorScheme', title: 'Window: Auto Detect Color Scheme', control: { kind: 'switch' } },
  { id: 'window.zoomLevel', title: 'Window: Zoom Level', control: { kind: 'stepper', min: MIN_ZOOM_LEVEL, max: MAX_ZOOM_LEVEL, step: 1 } },
  { id: 'terminal.integrated.fontSize', title: 'Terminal > Integrated: Font Size', control: { kind: 'stepper', min: 6, max: 100, step: 1 } },
  {
    id: 'files.autoSave',
    title: 'Files: Auto Save',
    control: { kind: 'choice', options: ['off', 'afterDelay', 'onFocusChange'] },
  },
  {
    id: 'brcode.keyboard.openOn',
    title: 'Open keyboard with',
    control: { kind: 'dropdown', options: [{ value: 'doubleTap', label: 'Double tap' }, { value: 'singleTap', label: 'Single tap' }] },
  },
  { id: 'brcode.extraKeys.background', title: 'Extra keys: Background colour (#rrggbb)', control: { kind: 'text' } },
  { id: 'brcode.extraKeys.foreground', title: 'Extra keys: Key colour (#rrggbb)', control: { kind: 'text' } },
  { id: 'brcode.openLinks', title: 'BRcode: Open Links', control: { kind: 'choice', options: ['inApp', 'browser'] } },
];

export function filterSettings(query: string): SettingRow[] {
  const needle = query.trim().toLowerCase();
  return SETTINGS.filter((row) => !needle || row.title.toLowerCase().includes(needle) || row.id.toLowerCase().includes(needle));
}

function read(id: string): Json | undefined {
  try {
    return getConfiguration(id);
  } catch {
    return undefined;
  }
}

function SettingControl(props: { row: SettingRow; onWrite: (value: Json | undefined) => void }) {
  const { row, onWrite } = props;
  const { control } = row;
  const { tokens } = useChrome();
  const styles = useStyles(makeStyles);
  const value = read(row.id);
  const [open, setOpen] = useState(false);
  if (control.kind === 'stepper') {
    const current = typeof value === 'number' ? value : control.min;
    const bump = (delta: number) => onWrite(Math.min(control.max, Math.max(control.min, current + delta)));
    return (
      <View style={styles.controlRow}>
        <Pressable
          style={styles.btn}
          onPress={() => bump(-control.step)}
          accessibilityRole="button"
          accessibilityLabel={`Decrease ${row.id}`}
        >
          <Text style={styles.label}>−</Text>
        </Pressable>
        <Text style={[styles.label, styles.value]}>{current}</Text>
        <Pressable
          style={styles.btn}
          onPress={() => bump(control.step)}
          accessibilityRole="button"
          accessibilityLabel={`Increase ${row.id}`}
        >
          <Text style={styles.label}>+</Text>
        </Pressable>
      </View>
    );
  }
  if (control.kind === 'choice') {
    const current = value ?? control.fallback;
    return (
      <View style={styles.controlRow}>
        {control.options.map((option) => (
          <Pressable
            key={option}
            style={[styles.btn, current === option && styles.btnOn]}
            onPress={() => onWrite(option)}
            accessibilityRole="button"
            accessibilityState={{ selected: current === option }}
            accessibilityLabel={`${row.id}: ${option}`}
          >
            <Text style={[styles.label, current === option && styles.labelOn]}>{option}</Text>
          </Pressable>
        ))}
      </View>
    );
  }
  if (control.kind === 'dropdown') {
    // The first option is the contributed default.
    const current = control.options.find((option) => option.value === value) ?? control.options[0];
    return (
      <View style={styles.dropdown}>
        <Pressable
          style={styles.btn}
          onPress={() => setOpen(!open)}
          accessibilityRole="button"
          accessibilityState={{ expanded: open }}
          accessibilityLabel={`${row.id}: ${current.label}`}
        >
          <Text style={styles.label}>{`${current.label} ▾`}</Text>
        </Pressable>
        {open
          ? control.options.map((option) => (
              <Pressable
                key={option.value}
                style={[styles.btn, option === current && styles.btnOn]}
                onPress={() => {
                  setOpen(false);
                  onWrite(option.value);
                }}
                accessibilityRole="menuitem"
                accessibilityState={{ selected: option === current }}
                accessibilityLabel={option.label}
              >
                <Text style={[styles.label, option === current && styles.labelOn]}>{option.label}</Text>
              </Pressable>
            ))
          : null}
      </View>
    );
  }
  if (control.kind === 'switch') {
    return (
      <Switch
        value={value === true}
        onValueChange={onWrite}
        accessibilityLabel={row.id}
      />
    );
  }
  return (
    <TextInput
      defaultValue={typeof value === 'string' ? value : ''}
      onEndEditing={(event) => {
        const text = event.nativeEvent.text;
        if (text !== (typeof value === 'string' ? value : '')) {
          onWrite(text === '' ? undefined : text);
        }
      }}
      autoCapitalize="none"
      autoCorrect={false}
      placeholder="Default"
      placeholderTextColor={tokens.placeholder}
      accessibilityLabel={row.id}
      style={styles.input}
    />
  );
}

/** Full-screen VS Code-style Settings page over the user settings. */
export function SettingsView(props: {
  visible: boolean;
  initialQuery?: string;
  onClose: () => void;
  onOpenLicenses: () => void;
  onCheckUpdates: () => void;
  onEditSettingsJson: () => void;
}) {
  useConfigVersion();
  const { tokens } = useChrome();
  const styles = useStyles(makeStyles);
  const [query, setQuery] = useState('');
  useEffect(() => {
    // A link's filter is for that visit only; a typed search stays.
    if (props.initialQuery) {
      setQuery(props.visible ? props.initialQuery : '');
    }
  }, [props.visible, props.initialQuery]);
  const [error, setError] = useState('');

  const write = (id: string, value: Json | undefined) => {
    updateConfiguration(id, value, 'user').then(
      () => setError(''),
      (err: unknown) => setError(err instanceof Error ? err.message : String(err)),
    );
  };

  const rows = filterSettings(query);
  const link = (label: string, onPress: () => void, testID?: string) => (
    <Pressable style={styles.link} onPress={onPress} accessibilityRole="button" accessibilityLabel={label} testID={testID}>
      <Text style={styles.label}>{label}</Text>
    </Pressable>
  );

  return (
    <SafeModal visible={props.visible} onRequestClose={props.onClose}>
      <View style={styles.page}>
        <View style={styles.header}>
          <Pressable style={styles.back} onPress={props.onClose} accessibilityRole="button" accessibilityLabel="Close settings">
            <Text style={styles.title}>←</Text>
          </Pressable>
          <Text style={styles.title}>Settings</Text>
        </View>
        <TextInput
          value={query}
          onChangeText={setQuery}
          onKeyPress={onEscapeKey(props.onClose)}
          autoCapitalize="none"
          autoCorrect={false}
          placeholder="Search settings"
          placeholderTextColor={tokens.placeholder}
          accessibilityLabel="Search settings"
          style={styles.search}
        />
        {error ? <Text style={styles.error}>{error}</Text> : null}
        <ScrollView keyboardShouldPersistTaps="handled" contentContainerStyle={styles.body}>
          {rows.length > 0 ? <Text style={styles.section}>Commonly Used</Text> : null}
          {rows.map((row) => (
            <View key={row.id} style={styles.row}>
              <Text style={styles.rowTitle}>{row.title}</Text>
              <Text style={styles.rowId}>{row.id}</Text>
              <SettingControl row={row} onWrite={(value) => write(row.id, value)} />
            </View>
          ))}
          <Text style={styles.section}>About</Text>
          {link('Edit in settings.json', props.onEditSettingsJson, 'settings-edit-json')}
          {link(
            'Open-source licenses',
            () => {
              props.onClose();
              props.onOpenLicenses();
            },
            'settings-licenses',
          )}
          {link(
            'Check for updates',
            () => {
              props.onClose();
              props.onCheckUpdates();
            },
            'settings-check-updates',
          )}
        </ScrollView>
      </View>
    </SafeModal>
  );
}

const makeStyles = ({ tokens, z, tap }: Chrome) =>
  StyleSheet.create({
    page: { flex: 1, backgroundColor: tokens.bg },
    header: { flexDirection: 'row', alignItems: 'center', paddingHorizontal: z(4) },
    back: { minWidth: tap, minHeight: tap, alignItems: 'center', justifyContent: 'center' },
    title: { color: tokens.fg, fontSize: z(18), fontWeight: '600' },
    search: {
      backgroundColor: tokens.card,
      borderWidth: tokens.fieldBorderWidth,
      borderColor: tokens.outline,
      color: tokens.fg,
      minHeight: tap,
      marginHorizontal: z(16),
      paddingHorizontal: z(10),
      borderRadius: 4,
    },
    error: { color: tokens.error, paddingHorizontal: z(16), paddingVertical: z(4), fontSize: z(14) },
    body: { padding: z(16) },
    section: { color: tokens.fgMuted, fontSize: z(13), fontWeight: '700', marginTop: z(16), marginBottom: z(8) },
    row: { paddingVertical: z(10), borderBottomWidth: 1, borderBottomColor: tokens.card },
    rowTitle: { color: tokens.fgSoft, fontSize: z(16) },
    rowId: { color: tokens.fgMuted, fontSize: z(12), marginBottom: z(8) },
    controlRow: { flexDirection: 'row', alignItems: 'center', flexWrap: 'wrap', gap: z(8) },
    dropdown: { alignSelf: 'flex-start', minWidth: z(180), gap: z(2) },
    btn: {
      minHeight: tap,
      minWidth: z(56),
      alignItems: 'center',
      justifyContent: 'center',
      paddingHorizontal: z(16),
      borderWidth: 1,
      borderColor: tokens.outline,
      borderRadius: 4,
      backgroundColor: tokens.card,
    },
    btnOn: { backgroundColor: tokens.accent, borderColor: tokens.accent },
    label: { color: tokens.fgSoft, fontSize: z(16) },
    labelOn: { color: tokens.buttonFg },
    value: { minWidth: z(40), textAlign: 'center' },
    input: { backgroundColor: tokens.card, borderWidth: tokens.fieldBorderWidth, borderColor: tokens.outline, color: tokens.fg, minHeight: tap, paddingHorizontal: z(10), borderRadius: 4 },
    link: {
      minHeight: tap,
      justifyContent: 'center',
      paddingHorizontal: z(12),
      marginTop: z(8),
      borderWidth: 1,
      borderColor: tokens.outline,
      borderRadius: 4,
      backgroundColor: tokens.card,
    },
  });
