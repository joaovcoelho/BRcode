/*
 * Copyright (c) 2026 João Vitor Coelho
 * Licensed under the Business Source License 1.1 (BSL 1.1).
 * See LICENSE file in the project root for details.
 */

import {useState} from 'react';
import {Pressable, ScrollView, StyleSheet, Text, TextInput, View} from 'react-native';
import {useExtensionPrompts, type PickItem, type Prompt} from '../../host/quickInput';
import {useExtensionFocus} from '../../services/extensionFocus';
import {hideChip, showRequest, usePanels} from '../../services/panels';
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
          <Text style={styles.title}>{props.extensionName}</Text>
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
  const dismiss = () => answer(prompt.resolve, undefined);
  const submit = () => answer(prompt.resolve, text);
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
  const {title, message} = progress[Number(handles[handles.length - 1])];
  return (
    <View style={styles.progress} accessibilityLabel="Extension progress">
      <Text style={styles.label}>{[title, message].filter(Boolean).join(': ')}</Text>
    </View>
  );
}

const ERROR_COLOR = '#c72e2e';
const WARNING_COLOR = '#b98900';

export function ExtensionRequests() {
  const first = usePanels(s => s.waiting[0]);
  const count = usePanels(s => s.waiting.length);
  const hidden = usePanels(s => s.chipHidden);
  const waiting = usePanels(s => s.waiting);
  const extensionsOpen = useExtensionFocus(s => s.extensionsOpen);
  if (!first || hidden || extensionsOpen) {
    return null;
  }
  const {extensionId, extensionName, kind} = first.request;
  const newest = waiting[waiting.length - 1].request;
  const color = waiting.some(w => w.request.severity === 'error')
    ? ERROR_COLOR
    : newest.severity === 'warning'
      ? WARNING_COLOR
      : undefined;
  const label =
    count > 1 ? `${count} extensions need your input` : kind === 'message' ? `${extensionName} reported a problem` : `${extensionName} needs your input`;
  const open = () => (extensionId ? useExtensionFocus.getState().focus(extensionId) : showRequest(first.id));
  return (
    <View style={[styles.request, color ? {backgroundColor: color} : null]}>
      <Pressable style={styles.requestText} onPress={open} accessibilityRole="button" accessibilityLabel="Open extension request">
        <Text style={styles.label}>{label}</Text>
      </Pressable>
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
  request: {position: 'absolute', right: 8, bottom: 72, minHeight: 44, flexDirection: 'row', alignItems: 'center', backgroundColor: '#0e639c', borderRadius: 4},
  requestText: {minHeight: 44, justifyContent: 'center', paddingLeft: 16},
  dismiss: {width: 44, height: 44, alignItems: 'center', justifyContent: 'center'},
});
