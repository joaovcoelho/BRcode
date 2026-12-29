/*
 * Copyright (c) 2026 João Vitor Coelho
 * Licensed under the Business Source License 1.1 (BSL 1.1).
 * See LICENSE file in the project root for details.
 */

import React, {useState} from 'react';
import {ScrollView, StyleSheet, Text, View} from 'react-native';
import {listCommands} from '../../host/commands';
import {updateConfiguration, type Json} from '../../host/configuration';
import {SafeModal} from '../overlays/SafeModal';
import {Pressable} from '../Pressable';
import {useChrome, useStyles, type Chrome} from '../shell/useChrome';
import {
  CATALOG,
  KEY_NAMES,
  SHORTCUT_MODIFIERS,
  addKey,
  canMove,
  canRemove,
  isFull,
  keysOf,
  moveKey,
  removeKey,
  shortcutValue,
  storedLayout,
  summary,
  type Section,
  type ShortcutModifier,
} from './customize';
import {useBarColours} from './ExtraKeysBar';
import {chartColor} from '../chartColors';
import {Icon} from '../Icon';
import type {IconName} from '../icons';
import type {Key} from './keys';
import {PAGE_KEY_LIMIT, type KeyLayout} from './layout';
import {box} from '../shell/box';
import {TextInput} from '../TextInput';

type NewKey = Omit<Key, 'id'> & {id?: string};
type NewKind = 'key' | 'text' | 'snippet' | 'command';
type Styles = ReturnType<typeof makeStyles>;

const KIND_NAMES: Record<NewKind, string> = {
  key: 'Key or shortcut',
  text: 'Text',
  snippet: 'Snippet',
  command: 'Command',
};

function Button(props: {
  label: string;
  name?: string;
  icon?: IconName;
  /** The icon alone; the label stays the spoken name. */
  iconOnly?: boolean;
  onPress: () => void;
  disabled?: boolean;
  selected?: boolean;
  styles: Styles;
}) {
  const {label, name = label, disabled, selected, styles} = props;
  return (
    <Pressable
      accessibilityRole="button"
      accessibilityLabel={name}
      accessibilityState={{disabled, selected}}
      disabled={disabled}
      style={[styles.button, selected && styles.selected, disabled && styles.disabled]}
      onPress={props.onPress}
    >
      {props.icon ? <Icon name={props.icon} size={18} /> : null}
      {props.iconOnly ? null : (
        <Text style={styles.text} numberOfLines={1}>
          {label}
        </Text>
      )}
    </Pressable>
  );
}

function Field(props: {name: string; value: string; onChange: (text: string) => void; multiline?: boolean; styles: Styles}) {
  const {tokens} = useChrome();
  return (
    <TextInput
      accessibilityLabel={props.name}
      placeholder={props.name}
      placeholderTextColor={tokens.placeholder}
      value={props.value}
      onChangeText={props.onChange}
      multiline={props.multiline}
      style={props.styles.field}
    />
  );
}

/** The add-key form: a built-in key, or a new one. */
function Picker({section, onAdd, onClose, styles}: {section: Section; onAdd: (key: NewKey) => void; onClose: () => void; styles: Styles}) {
  const snippetsOnly = section.type === 'snippets';
  const [tab, setTab] = useState<'catalog' | 'new'>(snippetsOnly ? 'new' : 'catalog');
  const [query, setQuery] = useState('');
  const [kind, setKind] = useState<NewKind>(snippetsOnly ? 'snippet' : 'key');
  const [label, setLabel] = useState('');
  const [typed, setTyped] = useState('');
  const [keyName, setKeyName] = useState('');
  const [mods, setMods] = useState<ShortcutModifier[]>([]);
  const matches = (name: string) => name.toLowerCase().includes(query.trim().toLowerCase());
  const value = kind === 'key' ? shortcutValue(mods, keyName) : typed;
  const added = (): void => {
    if (value) {
      const fallback = kind === 'key' ? summary({id: '', label: '', kind, value}).replace(/^(Key|Shortcut) /, '') : value;
      onAdd({kind, value, label: label.trim() || fallback});
    }
  };

  return (
    <ScrollView keyboardShouldPersistTaps="handled" contentContainerStyle={styles.content}>
      <View style={styles.line}>
        {snippetsOnly ? null : (
          <>
            <Button styles={styles} label="Catalog" selected={tab === 'catalog'} onPress={() => setTab('catalog')} />
            <Button styles={styles} label="New" selected={tab === 'new'} onPress={() => setTab('new')} />
          </>
        )}
        <Button styles={styles} label="Back" name="Back to the layout" onPress={onClose} />
      </View>
      {tab === 'catalog' ? (
        <>
          <Field styles={styles} name="Search keys" value={query} onChange={setQuery} />
          <View style={styles.line}>
            {CATALOG.filter(k => matches(k.label) || matches(summary(k))).map(k => (
              <Button styles={styles} key={k.id} label={k.label} name={`Add ${summary(k)}`} onPress={() => onAdd(k)} />
            ))}
          </View>
        </>
      ) : (
        <>
          {snippetsOnly ? null : (
            <View style={styles.line}>
              {(Object.keys(KIND_NAMES) as NewKind[]).map(k => (
                <Button
                  styles={styles}
                  key={k}
                  label={KIND_NAMES[k]}
                  name={`Kind ${KIND_NAMES[k]}`}
                  selected={kind === k}
                  onPress={() => {
                    setKind(k);
                    setTyped('');
                  }}
                />
              ))}
            </View>
          )}
          <Field styles={styles} name="Label (optional)" value={label} onChange={setLabel} />
          {kind === 'key' ? (
            <>
              <View style={styles.line}>
                {SHORTCUT_MODIFIERS.map(m => (
                  <Button
                    styles={styles}
                    key={m}
                    label={m}
                    name={`Modifier ${m}`}
                    selected={mods.includes(m)}
                    onPress={() => setMods(mods.includes(m) ? mods.filter(x => x !== m) : [...mods, m])}
                  />
                ))}
              </View>
              <Field styles={styles} name="Key: one character or a name" value={keyName} onChange={setKeyName} />
              <View style={styles.line}>
                {KEY_NAMES.map(n => (
                  <Button styles={styles} key={n} label={n} name={`Key name ${n}`} selected={keyName === n} onPress={() => setKeyName(n)} />
                ))}
              </View>
            </>
          ) : kind === 'command' ? (
            <>
              <Field styles={styles} name="Search commands" value={query} onChange={setQuery} />
              <View style={styles.line}>
                {listCommands()
                  .filter(c => matches(c.title))
                  .map(c => (
                    <Button
                      styles={styles}
                      key={c.id}
                      label={c.title}
                      name={`Add command ${c.title}`}
                      onPress={() => onAdd({kind, value: c.id, label: label.trim() || c.title})}
                    />
                  ))}
              </View>
            </>
          ) : (
            <Field styles={styles} name={`${KIND_NAMES[kind]} to type`} value={typed} onChange={setTyped} multiline={kind === 'snippet'} />
          )}
          {kind === 'command' ? null : (
            <>
              {value ? null : (
                <Text style={styles.hint}>
                  {kind === 'key' ? 'Type one character or pick a key name.' : 'Type the text to send.'}
                </Text>
              )}
              <Button styles={styles} label="Add" name="Add new key" disabled={!value} onPress={added} />
            </>
          )}
        </>
      )}
    </ScrollView>
  );
}

/** Edits a draft of `brcode.extraKeys.layout`; nothing is written before Save. */
export function CustomizeKeys({onClose, onOpenSettings}: {onClose: () => void; onOpenSettings: () => void}) {
  const styles = useStyles(makeStyles);
  const colours = useBarColours();
  const {themeId} = useChrome();
  const [stored] = useState(storedLayout);
  const [draft, setDraft] = useState<KeyLayout>(stored.layout);
  const [adding, setAdding] = useState<Section>();
  const [resetting, setResetting] = useState(false);
  const [failure, setFailure] = useState('');

  const write = (value: KeyLayout | undefined) =>
    updateConfiguration('brcode.extraKeys.layout', value as unknown as Json | undefined, 'user').then(
      onClose,
      (err: unknown) => setFailure(err instanceof Error ? err.message : String(err)),
    );
  const setGroups = (more: KeyLayout['more']) => setDraft({...draft, more});

  const rows = (section: Section, where: string) =>
    keysOf(draft, section).map((key, i) => {
      const name = `${summary(key)}, ${where}`;
      return (
        <View key={`${key.id}-${i}`} style={styles.item}>
          <View style={styles.itemText}>
            <Text style={styles.text} numberOfLines={1}>
              {key.label}
            </Text>
            <Text style={styles.hint} numberOfLines={1}>
              {summary(key)}
            </Text>
          </View>
          <Button styles={styles} icon="arrow-up" iconOnly label="Move up" name={`Move up ${name}`} disabled={!canMove(draft, section, i, -1)} onPress={() => setDraft(moveKey(draft, section, i, -1))} />
          <Button styles={styles} icon="arrow-down" iconOnly label="Move down" name={`Move down ${name}`} disabled={!canMove(draft, section, i, 1)} onPress={() => setDraft(moveKey(draft, section, i, 1))} />
          <Button styles={styles} icon="trash" iconOnly label="Remove" name={`Remove ${name}`} disabled={!canRemove(draft, section, key)} onPress={() => setDraft(removeKey(draft, section, i))} />
        </View>
      );
    });
  const addButton = (section: Section, where: string) => (
    <>
      {isFull(draft, section) ? <Text style={styles.hint}>A page holds up to {PAGE_KEY_LIMIT} keys.</Text> : null}
      <Button styles={styles} icon="add" label="Add key" name={`Add key to ${where}`} disabled={isFull(draft, section)} onPress={() => setAdding(section)} />
    </>
  );
  const header = (title: string, n: number) => (
    <Text accessibilityRole="header" style={[styles.header, {color: chartColor(themeId, n)}]}>
      {title}
    </Text>
  );
  const strip = (keys: Key[], id: React.Key) => (
    <View key={id} style={[styles.strip, {backgroundColor: colours.bg}]}>
      {keys.map((k, i) => (
        <Text key={i} style={[styles.preview, {color: colours.fg}]} numberOfLines={1}>
          {k.label}
        </Text>
      ))}
    </View>
  );

  return (
    <SafeModal visible onRequestClose={() => (adding ? setAdding(undefined) : onClose())}>
      <View style={styles.screen}>
        <View style={styles.line}>
          <Text accessibilityRole="header" style={[styles.header, styles.itemText]}>
            Customize Extra Keys
          </Text>
          <Button styles={styles} label="Cancel" onPress={onClose} />
          <Button styles={styles} label="Save" onPress={() => void write(draft)} />
        </View>
        {stored.error ? (
          <Text style={styles.error}>Your extra keys layout is invalid: {stored.error}. Using the default.</Text>
        ) : null}
        {failure ? <Text style={styles.error}>{failure}</Text> : null}
        <View accessibilityLabel="Preview">
          {strip(draft.row, 'row')}
          <ScrollView horizontal>{draft.pages.map((page, i) => strip([draft.nav, ...page], i))}</ScrollView>
        </View>
        {adding ? (
          <Picker
            styles={styles}
            section={adding}
            onClose={() => setAdding(undefined)}
            onAdd={key => {
              setDraft(addKey(draft, adding, key));
              setAdding(undefined);
            }}
          />
        ) : (
          <ScrollView keyboardShouldPersistTaps="handled" contentContainerStyle={styles.content}>
            {header('Top row', 0)}
            {rows({type: 'row', index: 0}, 'Top row')}
            {addButton({type: 'row', index: 0}, 'Top row')}

            {header('Swipe pages', 1)}
            {draft.pages.map((_, i) => (
              <View key={i} style={[styles.sub, {borderLeftColor: chartColor(themeId, 1)}]}>
                <View style={styles.line}>
                  <Text accessibilityRole="header" style={[styles.subheader, styles.itemText]}>Page {i + 1}</Text>
                  <Button
                    styles={styles}
                    label="Remove page"
                    name={`Remove page ${i + 1}`}
                    disabled={draft.pages.length === 1}
                    onPress={() => setDraft({...draft, pages: draft.pages.filter((__, p) => p !== i)})}
                  />
                </View>
                {rows({type: 'page', index: i}, `Page ${i + 1}`)}
                {addButton({type: 'page', index: i}, `Page ${i + 1}`)}
              </View>
            ))}
            <Button styles={styles} icon="add" label="Add page" onPress={() => setAdding({type: 'page', index: draft.pages.length})} />

            {header('More menu', 2)}
            {draft.more.map((group, i) => (
              <View key={i} style={[styles.sub, {borderLeftColor: chartColor(themeId, 2)}]}>
                <View style={styles.line}>
                  <View style={styles.itemText}>
                    <Field
                      styles={styles}
                      name={`Name of More group ${i + 1}`}
                      value={group.title}
                      onChange={title => setGroups(draft.more.map((g, n) => (n === i ? {...g, title} : g)))}
                    />
                  </View>
                  <Button styles={styles} label="Remove group" name={`Remove More group ${i + 1}`} onPress={() => setGroups(draft.more.filter((__, n) => n !== i))} />
                </View>
                {rows({type: 'group', index: i}, `More group ${i + 1}`)}
                {addButton({type: 'group', index: i}, `More group ${i + 1}`)}
              </View>
            ))}
            <Button styles={styles} icon="add" label="Add group" onPress={() => setGroups([...draft.more, {title: 'New group', keys: []}])} />

            {header('Snippets', 3)}
            {rows({type: 'snippets', index: 0}, 'Snippets')}
            {addButton({type: 'snippets', index: 0}, 'Snippets')}

            {header('Layout', 4)}
            <View style={styles.line}>
              {resetting ? (
                <>
                  <Text style={styles.text}>Replace your layout with the default?</Text>
                  <Button styles={styles} label="Reset" name="Confirm reset" onPress={() => void write(undefined)} />
                  <Button styles={styles} label="Keep" name="Keep my layout" onPress={() => setResetting(false)} />
                </>
              ) : (
                <Button styles={styles} label="Reset to default" onPress={() => setResetting(true)} />
              )}
              <Button
                styles={styles}
                label="Edit in settings.json"
                onPress={() => {
                  onClose();
                  onOpenSettings();
                }}
              />
            </View>
          </ScrollView>
        )}
      </View>
    </SafeModal>
  );
}

const makeStyles = ({tokens, z, tap}: Chrome) =>
  StyleSheet.create({
    screen: {flex: 1, backgroundColor: tokens.card, padding: z(12), gap: z(8)},
    content: {gap: z(8)},
    line: {flexDirection: 'row', flexWrap: 'wrap', alignItems: 'center', gap: z(8)},
    item: {
      flexDirection: 'row',
      alignItems: 'center',
      gap: z(4),
      paddingVertical: z(4),
      borderBottomWidth: StyleSheet.hairlineWidth,
      borderBottomColor: tokens.outline,
    },
    sub: {gap: z(8), borderLeftWidth: 3, paddingLeft: z(10), marginTop: z(8)},
    subheader: {color: tokens.fg, fontWeight: '600', fontSize: z(14)},
    itemText: {flex: 1},
    header: {
      color: tokens.fg,
      fontWeight: '700',
      fontSize: z(16),
      marginTop: z(20),
      paddingTop: z(14),
      borderTopWidth: 1,
      borderTopColor: tokens.outline,
    },
    text: {color: tokens.fgSoft, fontSize: z(14)},
    hint: {color: tokens.placeholder, fontSize: z(12)},
    error: {color: tokens.fg, fontSize: z(14), fontWeight: '600'},
    button: {
      minWidth: tap,
      minHeight: tap,
      flexDirection: 'row',
      gap: z(6),
      alignItems: 'center',
      justifyContent: 'center',
      paddingHorizontal: z(8),
      borderRadius: 4,
      ...box(tokens),
    },
    selected: {borderWidth: 2, borderColor: tokens.fg},
    disabled: {opacity: 0.4},
    field: {
      color: tokens.fg,
      minHeight: tap,
      paddingHorizontal: z(8),
      borderRadius: 4,
      borderWidth: 1,
      borderColor: tokens.fieldBorder,
      backgroundColor: tokens.inputBg,
    },
    strip: {flexDirection: 'row', flexWrap: 'wrap', gap: z(4), marginRight: z(12)},
    preview: {color: tokens.fgSoft, fontFamily: 'monospace', fontSize: z(12), minWidth: z(32), textAlign: 'center'},
  });
