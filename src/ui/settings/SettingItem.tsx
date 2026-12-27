/*
 * Copyright (c) 2026 João Vitor Coelho
 * Licensed under the Business Source License 1.1 (BSL 1.1).
 * See LICENSE file in the project root for details.
 */

import {useState} from 'react';
import {StyleSheet, Switch, Text, TextInput, View} from 'react-native';
import {clipboardWrite} from '../../host/clipboard';
import type {Json} from '../../host/configuration';
import {userValueOf, type SettingDef} from '../../host/settingsModel';
import {Icon} from '../Icon';
import {Pressable} from '../Pressable';
import {useChrome, useStyles, type Chrome} from '../shell/useChrome';
import {Description, type DescriptionLinks} from './Description';
import {isModified} from './filter';

type ControlProps = {def: SettingDef; onWrite: (value: Json | undefined) => void; onEditJson: (key: string) => void};

/** The one non-null type a control can edit; undefined for objects, arrays and unions. */
function simpleType(def: SettingDef): string | undefined {
  const types = [def.type].flat().filter(type => type !== 'null');
  return types.length === 1 ? types[0] : undefined;
}

export function invalid(def: SettingDef, text: string): string {
  const type = simpleType(def);
  if (type === 'number' || type === 'integer') {
    const value = Number(text);
    if (text.trim() === '' || !Number.isFinite(value)) {
      return 'Value must be a number.';
    }
    if (type === 'integer' && !Number.isInteger(value)) {
      return 'Value must be an integer.';
    }
    if (def.minimum !== undefined && value < def.minimum) {
      return `Value must be greater than or equal to ${def.minimum}.`;
    }
    return def.maximum !== undefined && value > def.maximum ? `Value must be less than or equal to ${def.maximum}.` : '';
  }
  if (!def.pattern) {
    return '';
  }
  try {
    return new RegExp(def.pattern, 'u').test(text) ? '' : def.patternErrorMessage ?? `Value must match ${def.pattern}.`;
  } catch {
    return `The setting's pattern ${def.pattern} is not valid; the value was not saved.`;
  }
}

function TextControl({def, onWrite, value}: Omit<ControlProps, 'onEditJson'> & {value: Json | undefined}) {
  const {tokens} = useChrome();
  const styles = useStyles(makeStyles);
  const [error, setError] = useState('');
  const numeric = simpleType(def) !== 'string';
  const shown = value === undefined || value === null ? '' : String(value);
  return (
    <View>
      <TextInput
        key={shown}
        defaultValue={shown}
        onEndEditing={event => {
          const text = event.nativeEvent.text;
          if (text === shown) {
            setError('');
            return;
          }
          const problem = text === '' ? '' : invalid(def, text);
          setError(problem);
          if (!problem) {
            onWrite(text === '' ? undefined : numeric ? Number(text) : text);
          }
        }}
        keyboardType={numeric ? 'numbers-and-punctuation' : 'default'}
        autoCapitalize="none"
        autoCorrect={false}
        placeholder="Default"
        placeholderTextColor={tokens.placeholder}
        accessibilityLabel={def.key}
        style={[styles.input, !!error && styles.inputError]}
      />
      {error ? <Text style={styles.error}>{error}</Text> : null}
    </View>
  );
}

function EnumControl({def, onWrite, value}: Omit<ControlProps, 'onEditJson'> & {value: Json | undefined}) {
  const styles = useStyles(makeStyles);
  const [open, setOpen] = useState(false);
  const options = def.enum!;
  const label = (option: Json | undefined) => {
    const at = options.indexOf(option as Json);
    return def.enumItemLabels?.[at] ?? (option === undefined || option === '' ? 'Default' : String(option));
  };
  return (
    <View style={styles.dropdown}>
      <Pressable
        style={styles.btn}
        onPress={() => setOpen(!open)}
        accessibilityRole="button"
        accessibilityState={{expanded: open}}
        accessibilityLabel={`${def.key}: ${label(value)}`}>
        <Text style={styles.label}>{`${label(value)} ▾`}</Text>
      </Pressable>
      {open
        ? options.map((option, i) => {
            const about = (def.enumDescriptions ?? def.markdownEnumDescriptions)?.[i];
            return (
              <Pressable
                key={String(option)}
                style={[styles.option, option === value && styles.optionOn]}
                onPress={() => {
                  setOpen(false);
                  onWrite(option);
                }}
                accessibilityRole="menuitem"
                accessibilityState={{selected: option === value}}
                accessibilityLabel={label(option)}>
                <Text style={[styles.label, option === value && styles.labelOn]}>{label(option)}</Text>
                {about ? <Text style={[styles.about, option === value && styles.labelOn]}>{about}</Text> : null}
              </Pressable>
            );
          })
        : null}
    </View>
  );
}

function Control({def, onWrite, onEditJson}: ControlProps) {
  const styles = useStyles(makeStyles);
  const value = userValueOf(def) ?? def.default;
  if (def.enum) {
    return <EnumControl def={def} value={value} onWrite={onWrite} />;
  }
  const type = simpleType(def);
  if (type === 'boolean') {
    return <Switch style={styles.switch} value={value === true} onValueChange={onWrite} accessibilityLabel={def.key} />;
  }
  if (type === 'string' || type === 'number' || type === 'integer') {
    return <TextControl def={def} value={value} onWrite={onWrite} />;
  }
  return (
    <Pressable style={styles.jsonLink} onPress={() => onEditJson(def.key)} accessibilityRole="link" accessibilityLabel={`Edit ${def.key} in settings.json`}>
      <Text style={styles.link}>Edit in settings.json</Text>
    </Pressable>
  );
}

export function SettingItem(props: ControlProps & DescriptionLinks) {
  const styles = useStyles(makeStyles);
  const [menu, setMenu] = useState(false);
  const {def} = props;
  const modified = isModified(def);
  const colon = def.title.indexOf(': ');
  const action = (label: string, run: () => void) => (
    <Pressable
      style={styles.option}
      onPress={() => {
        setMenu(false);
        run();
      }}
      accessibilityRole="menuitem"
      accessibilityLabel={label}>
      <Text style={styles.label}>{label}</Text>
    </Pressable>
  );
  const deprecation = def.markdownDeprecationMessage ?? def.deprecationMessage;
  return (
    <View style={[styles.row, modified && styles.rowModified]}>
      <View style={styles.titleRow}>
        <Text style={styles.title}>
          {colon < 0 ? null : <Text style={styles.category}>{def.title.slice(0, colon + 2)}</Text>}
          {colon < 0 ? def.title : def.title.slice(colon + 2)}
        </Text>
        {modified ? <Text style={styles.chip}>Modified</Text> : null}
        <Pressable
          style={styles.more}
          onPress={() => setMenu(!menu)}
          accessibilityRole="button"
          accessibilityState={{expanded: menu}}
          accessibilityLabel={`More actions for ${def.key}`}>
          <Icon name="settings-gear" size={16} />
        </Pressable>
      </View>
      {menu ? (
        <View style={styles.menu}>
          {action('Reset Setting', () => props.onWrite(undefined))}
          {action('Copy Setting ID', () => clipboardWrite(def.key))}
          {action('Copy Setting as JSON', () => clipboardWrite(`${JSON.stringify(def.key)}: ${JSON.stringify(userValueOf(def) ?? def.default ?? null, null, 2)}`))}
        </View>
      ) : null}
      {deprecation ? <Text style={styles.error}>{deprecation}</Text> : null}
      <Description
        text={def.markdownDescription ?? def.description ?? ''}
        markdown={def.markdownDescription !== undefined}
        onSetting={props.onSetting}
        onCommand={props.onCommand}
      />
      <Text style={styles.key}>{def.key}</Text>
      <Control def={def} onWrite={props.onWrite} onEditJson={props.onEditJson} />
    </View>
  );
}

const makeStyles = ({tokens, z, tap}: Chrome) =>
  StyleSheet.create({
    row: {paddingVertical: z(10), paddingHorizontal: z(12), borderLeftWidth: z(3), borderLeftColor: 'transparent', gap: z(4)},
    rowModified: {borderLeftColor: tokens.accent},
    titleRow: {flexDirection: 'row', alignItems: 'center', gap: z(8)},
    title: {flex: 1, color: tokens.fg, fontSize: z(16), fontWeight: '700'},
    category: {color: tokens.fgMuted, fontWeight: '400'},
    chip: {color: tokens.link, fontSize: z(12)},
    more: {minWidth: tap, minHeight: tap, alignItems: 'center', justifyContent: 'center'},
    menu: {alignSelf: 'flex-end', borderWidth: 1, borderColor: tokens.outline, borderRadius: 4, backgroundColor: tokens.card},
    key: {color: tokens.fgMuted, fontSize: z(12)},
    dropdown: {alignSelf: 'flex-start', minWidth: z(200), maxWidth: '100%', gap: z(2)},
    btn: {minHeight: tap, justifyContent: 'center', paddingHorizontal: z(12), borderWidth: 1, borderColor: tokens.outline, borderRadius: 4, backgroundColor: tokens.card},
    option: {minHeight: tap, justifyContent: 'center', paddingHorizontal: z(12), paddingVertical: z(4)},
    optionOn: {backgroundColor: tokens.accent},
    label: {color: tokens.fgSoft, fontSize: z(15)},
    labelOn: {color: tokens.buttonFg},
    about: {color: tokens.fgMuted, fontSize: z(12)},
    switch: {alignSelf: 'flex-start', minHeight: tap},
    input: {backgroundColor: tokens.card, borderWidth: tokens.fieldBorderWidth, borderColor: tokens.outline, color: tokens.fg, minHeight: tap, paddingHorizontal: z(10), borderRadius: 4},
    inputError: {borderWidth: 1, borderColor: tokens.error},
    error: {color: tokens.error, fontSize: z(13)},
    jsonLink: {alignSelf: 'flex-start', minHeight: tap, justifyContent: 'center'},
    link: {color: tokens.link, fontSize: z(15)},
  });
