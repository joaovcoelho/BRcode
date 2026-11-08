/*
 * Copyright (c) 2026 João Vitor Coelho
 * Licensed under the Business Source License 1.1 (BSL 1.1).
 * See LICENSE file in the project root for details.
 */

import {useState} from 'react';
import {Pressable, ScrollView, StyleSheet, Text, TextInput, useWindowDimensions, View} from 'react-native';
import {useExtensionPrompts, type PickItem, type Prompt} from '../../host/quickInput';
import {useExtensionFocus} from '../../services/extensionFocus';
import {safeName, shortName} from '../../services/extensionName';
import {hideChip, showRequest, usePanels} from '../../services/panels';
import {ExtensionName} from '../ExtensionName';
import {ACTIVITY_BAR_SIZE, EXTRA_KEYS_HEIGHT, orientationOf, STATUS_BAR_HEIGHT, useKeyboardInset} from '../layout';
import {SafeModal} from './SafeModal';

type Pick = Extract<Prompt, {kind: 'pick'}>;
type Input = Extract<Prompt, {kind: 'input'}>;
type Message = Extract<Prompt, {kind: 'message'}>;

function answer<T>(resolve: (v: T | undefined) => void, value: T | undefined): void {
  useExtensionPrompts.setState({prompt: undefined});
  resolve(value);
}

function Card(props: {extensionName: string; reason: string; onDismiss: () => void; children: React.ReactNode}) {
  return (
    <SafeModal visible onRequestClose={props.onDismiss}>
      <Pressable style={styles.scrim} onPress={props.onDismiss}>
        <Pressable style={styles.card} onPress={() => undefined}>
          <ExtensionName>{props.extensionName}</ExtensionName>
          <Text style={styles.reason}>{props.reason}</Text>
          {props.children}
        </Pressable>
      </Pressable>
    </SafeModal>
  );
}

function Row(props: {label: string; onPress: () => void; detail?: string}) {
  return (
    <Pressable style={styles.row} onPress={props.onPress} accessibilityLabel={props.label}>
      <Text style={styles.label}>{props.label}</Text>
      {props.detail ? <Text style={styles.detail}>{props.detail}</Text> : null}
    </Pressable>
  );
}

function MessageCard({prompt}: {prompt: Message}) {
  const dismiss = () => answer(prompt.resolve, undefined);
  return (
    <Card extensionName={prompt.extensionName} reason={prompt.reason} onDismiss={dismiss}>
      {prompt.detail ? <Text style={styles.detail}>{prompt.detail}</Text> : null}
      {prompt.items.map(item => (
        <Row key={item.handle} label={item.title} onPress={() => answer(prompt.resolve, item.handle)} />
      ))}
      <Row label="Close" onPress={dismiss} />
    </Card>
  );
}

function escapeKey(onDismiss: () => void) {
  return (e: {nativeEvent: {key: string}}) => {
    if (e.nativeEvent.key === 'Escape') {
      onDismiss();
    }
  };
}

function PickCard({prompt}: {prompt: Pick}) {
  const [filter, setFilter] = useState('');
  const [chosen, setChosen] = useState<number[]>(() => prompt.items.filter(i => i.picked).map(i => i.handle));
  const dismiss = () => answer(prompt.resolve, undefined);
  const needle = filter.toLowerCase();
  const shown = prompt.items.filter(i => `${i.label} ${i.description ?? ''}`.toLowerCase().includes(needle));
  const press = (item: PickItem) =>
    prompt.canPickMany
      ? setChosen(c => (c.includes(item.handle) ? c.filter(h => h !== item.handle) : [...c, item.handle]))
      : answer(prompt.resolve, item.handle);
  return (
    <Card extensionName={prompt.extensionName} reason={prompt.reason} onDismiss={dismiss}>
      <TextInput
        value={filter}
        onChangeText={setFilter}
        onKeyPress={escapeKey(dismiss)}
        autoFocus
        autoCapitalize="none"
        autoCorrect={false}
        placeholder={prompt.placeHolder}
        placeholderTextColor="#777"
        accessibilityLabel="Filter"
        style={styles.input}
      />
      <ScrollView style={styles.list} keyboardShouldPersistTaps="handled">
        {shown.map(item => (
          <Row
            key={item.handle}
            label={prompt.canPickMany && chosen.includes(item.handle) ? `${item.label} (selected)` : item.label}
            detail={item.description ?? item.detail}
            onPress={() => press(item)}
          />
        ))}
      </ScrollView>
      {prompt.canPickMany ? <Row label="OK" onPress={() => answer(prompt.resolve, chosen)} /> : null}
    </Card>
  );
}

function InputCard({prompt}: {prompt: Input}) {
  const [text, setText] = useState(prompt.value ?? '');
  const done = (value: string | undefined) => {
    setText('');
    answer(prompt.resolve, value);
  };
  const dismiss = () => done(undefined);
  const submit = () => done(text);
  return (
    <Card extensionName={prompt.extensionName} reason={prompt.reason} onDismiss={dismiss}>
      <TextInput
        value={text}
        onChangeText={setText}
        onSubmitEditing={submit}
        onKeyPress={escapeKey(dismiss)}
        autoFocus
        autoCapitalize="none"
        placeholder={prompt.placeHolder}
        placeholderTextColor="#777"
        accessibilityLabel="Input"
        style={styles.input}
        {...(prompt.password
          ? {secureTextEntry: true, autoCorrect: false, autoComplete: 'off', importantForAutofill: 'no', contextMenuHidden: true}
          : {})}
      />
      <Row label="OK" onPress={submit} />
    </Card>
  );
}

/** Picker or input card for showQuickPick and showInputBox. */
export function QuickInput() {
  const prompt = useExtensionPrompts(s => s.prompt);
  if (!prompt) {
    return null;
  }
  return prompt.kind === 'pick' ? (
    <PickCard prompt={prompt} />
  ) : prompt.kind === 'message' ? (
    <MessageCard prompt={prompt} />
  ) : (
    <InputCard prompt={prompt} />
  );
}

/** One line for the newest withProgress entry. */
export function ExtensionProgress() {
  const progress = useExtensionPrompts(s => s.progress);
  const handles = Object.keys(progress);
  if (handles.length === 0) {
    return null;
  }
  const {extensionName, title, message} = progress[Number(handles[handles.length - 1])];
  return (
    <View style={styles.progress} accessibilityLabel="Extension progress">
      <Text style={styles.label}>{[extensionName, title, message].filter(Boolean).join(': ')}</Text>
    </View>
  );
}

const ERROR_COLOR = '#c72e2e';
const CHIP_GAP = 12;
const CHIP_SIZE = 44;
const WARNING_COLOR = '#8a6500';

export function ExtensionRequests() {
  const first = usePanels(s => s.waiting[0]);
  const count = usePanels(s => s.waiting.length);
  const hidden = usePanels(s => s.chipHidden);
  const waiting = usePanels(s => s.waiting);
  const drawerOpen = useExtensionFocus(s => s.drawerOpen);
  const [expanded, setExpanded] = useState(false);
  const {width, height} = useWindowDimensions();
  const keyboard = useKeyboardInset();
  if (!first || hidden || drawerOpen) {
    return null;
  }
  const {extensionId, extensionName, kind} = first.request;
  const newest = waiting[waiting.length - 1].request;
  const color = waiting.some(w => w.request.severity === 'error')
    ? ERROR_COLOR
    : newest.severity === 'warning'
      ? WARNING_COLOR
      : undefined;
  const shortened = shortName(extensionName) !== safeName(extensionName);
  const shownName = expanded ? safeName(extensionName) : shortName(extensionName);
  const suffix = kind === 'message' ? 'reported a problem' : 'needs your attention';
  const open = () => (extensionId ? useExtensionFocus.getState().focus(extensionId) : showRequest(first.id));
  // The app root already lifts the shell above the keyboard, so only the bars below the chip count.
  // The extra-keys row (Esc, Tab, arrows) shows above the keyboard while it is open.
  const bottom =
    CHIP_GAP + STATUS_BAR_HEIGHT + (orientationOf(width, height) === 'portrait' ? ACTIVITY_BAR_SIZE : 0) + (keyboard > 0 ? EXTRA_KEYS_HEIGHT : 0);
  const compact = keyboard > 0 && bottom + CHIP_SIZE > (height - keyboard) / 4;
  const background = color ? {backgroundColor: color} : null;
  if (compact) {
    return (
      <Pressable
        style={[styles.request, styles.compact, {bottom}, background]}
        onPress={open}
        accessibilityRole="button"
        accessibilityLabel="Open extension request">
        <Text style={styles.label}>!</Text>
      </Pressable>
    );
  }
  return (
    <View style={[styles.request, {bottom, maxWidth: width - 2 * CHIP_GAP}, background]}>
      <Pressable style={styles.requestText} onPress={open} accessibilityRole="button" accessibilityLabel="Open extension request">
        {count > 1 ? (
          <Text style={styles.label}>{count} extensions need your attention</Text>
        ) : (
          <Text style={styles.label} numberOfLines={expanded ? 2 : 1}>
            <ExtensionName onColor numberOfLines={expanded ? 2 : 1}>{shownName}</ExtensionName> {suffix}
          </Text>
        )}
      </Pressable>
      {count === 1 && shortened ? (
        <Pressable style={styles.dismiss} onPress={() => setExpanded(e => !e)} accessibilityRole="button" accessibilityLabel="Show full name">
          <Text style={styles.label}>{expanded ? '▾' : '▸'}</Text>
        </Pressable>
      ) : null}
      <Pressable style={styles.dismiss} onPress={hideChip} accessibilityRole="button" accessibilityLabel="Dismiss">
        <Text style={styles.label}>X</Text>
      </Pressable>
    </View>
  );
}

const styles = StyleSheet.create({
  scrim: {flex: 1, justifyContent: 'flex-start', padding: 16},
  card: {backgroundColor: '#2d2d2d', borderRadius: 6, padding: 16, flexShrink: 1},
  title: {color: '#fff', fontWeight: '700'},
  reason: {color: '#aaa', fontSize: 13, marginBottom: 12},
  input: {
    backgroundColor: '#1e1e1e',
    color: '#fff',
    minHeight: 44,
    paddingHorizontal: 10,
    borderRadius: 4,
    marginBottom: 8,
  },
  list: {flexGrow: 0},
  row: {minHeight: 44, justifyContent: 'center', paddingHorizontal: 16},
  label: {color: '#eee', fontSize: 16},
  detail: {color: '#aaa', fontSize: 13},
  progress: {position: 'absolute', left: 0, right: 0, bottom: 28, backgroundColor: '#2d2d2d', paddingHorizontal: 16, paddingVertical: 8},
  request: {
    position: 'absolute',
    right: CHIP_GAP,
    minHeight: CHIP_SIZE,
    flexDirection: 'row',
    alignItems: 'center',
    backgroundColor: '#0e639c',
    borderRadius: 4,
    borderWidth: 1,
    borderColor: '#ffffff33',
    elevation: 8,
  },
  compact: {width: CHIP_SIZE, justifyContent: 'center', borderRadius: CHIP_SIZE / 2},
  requestText: {minHeight: 44, justifyContent: 'center', paddingLeft: 16, flexShrink: 1},
  dismiss: {width: 44, height: 44, alignItems: 'center', justifyContent: 'center'},
});
