/*
 * Copyright (c) 2026 João Vitor Coelho
 * Licensed under the Business Source License 1.1 (BSL 1.1).
 * See LICENSE file in the project root for details.
 */

import { ScrollView, Text, TextInput, View } from 'react-native';
import { Pressable } from '../Pressable';
import type { FileEntry } from '../../services/vscode-types';
import type { TaskDTO } from '../../host/tasks';
import type { WorkspaceSymbolHit } from '../../host/languageFeatures';
import type { CodeActionDTO } from '../monaco/protocol';
import { filterFiles } from '../commands';
import { LicensesView } from '../LicensesView';
import { CardModal, onEscapeKey } from '../overlays/CardModal';
import { useShared } from './styles';
import { FileIcon } from '../FileIcon';
import { useChrome } from './useChrome';

function useDialogStyle() {
  const shared = useShared();
  const { tokens, z } = useChrome();
  return { shared, placeholder: tokens.placeholder, listMax: { maxHeight: z(280) } };
}

export type NameKind = 'new' | 'file' | 'folder' | 'rename' | 'copy' | 'goto' | null;
const NAME_TITLE: Record<Exclude<NameKind, null>, string> = {
  new: 'New file',
  file: 'New file',
  folder: 'New folder',
  rename: 'Rename',
  copy: 'Copy as',
  goto: 'Go to Line',
};
const NAME_LABEL: Record<Exclude<NameKind, null>, string> = {
  new: 'File name',
  file: 'File name',
  folder: 'Folder name',
  rename: 'New name',
  copy: 'New name',
  goto: 'Line number',
};

export type DeleteRequest = { title: string; message: string; onDelete: () => void };

export function QuickOpenDialog(props: {
  visible: boolean;
  query: string;
  onQuery: (query: string) => void;
  files: Array<FileEntry>;
  onClose: () => void;
  onOpenFile: (file: FileEntry) => void;
}) {
  const { shared, placeholder, listMax } = useDialogStyle();
  return (
    <CardModal visible={props.visible} onClose={props.onClose} title="Go to File">
      <TextInput
        value={props.query}
        onChangeText={props.onQuery}
        onKeyPress={onEscapeKey(props.onClose)}
        autoFocus
        autoCapitalize="none"
        autoCorrect={false}
        placeholder="Filename"
        accessibilityLabel="Go to file"
        placeholderTextColor={placeholder}
        style={shared.input}
      />
      <ScrollView style={listMax} keyboardShouldPersistTaps="handled" nestedScrollEnabled>
        {filterFiles(props.query, props.files).map((file) => (
          <Pressable key={file.uri} style={[shared.menuRow, shared.fileRow]} onPress={() => props.onOpenFile(file)}>
            <FileIcon name={file.name} />
            <Text style={[shared.menuLabel, shared.fileName]}>{file.name}</Text>
          </Pressable>
        ))}
      </ScrollView>
    </CardModal>
  );
}

export function NameDialog(props: {
  kind: NameKind;
  value: string;
  onValue: (value: string) => void;
  onClose: () => void;
  onOk: () => void;
}) {
  const { shared, placeholder } = useDialogStyle();
  return (
    <CardModal
      visible={props.kind !== null}
      onClose={props.onClose}
      title={props.kind ? NAME_TITLE[props.kind] : undefined}
    >
      <TextInput
        value={props.value}
        onChangeText={props.onValue}
        onKeyPress={onEscapeKey(props.onClose)}
        autoFocus
        returnKeyType="done"
        onSubmitEditing={props.onOk}
        accessibilityLabel={props.kind ? NAME_LABEL[props.kind] : undefined}
        style={shared.input}
        placeholderTextColor={placeholder}
      />
      <View style={shared.cardRow}>
        <Pressable onPress={props.onClose} style={shared.cardBtn}>
          <Text style={shared.menuLabel}>Cancel</Text>
        </Pressable>
        <Pressable onPress={props.onOk} style={[shared.cardBtn, shared.cardOk]}>
          <Text style={shared.primaryLabel}>OK</Text>
        </Pressable>
      </View>
    </CardModal>
  );
}

export function ConfirmDialog(props: { request: DeleteRequest | null; onClose: () => void }) {
  const shared = useShared();
  const { request, onClose } = props;
  return (
    <CardModal visible={request !== null} onClose={onClose} title={request?.title}>
      <Text style={shared.menuLabel}>{request?.message}</Text>
      <View style={shared.cardRow}>
        <Pressable onPress={onClose} style={shared.cardBtn} accessibilityRole="button" accessibilityLabel="Cancel">
          <Text style={shared.menuLabel}>Cancel</Text>
        </Pressable>
        <Pressable
          onPress={() => {
            onClose();
            request?.onDelete();
          }}
          style={[shared.cardBtn, shared.cardOk]}
          accessibilityRole="button"
          accessibilityLabel="Delete"
        >
          <Text style={shared.primaryLabel}>Delete</Text>
        </Pressable>
      </View>
    </CardModal>
  );
}

export function LicensesDialog(props: { visible: boolean; onClose: () => void }) {
  return (
    <CardModal
      visible={props.visible}
      onClose={props.onClose}
      title="Open-Source Licenses"
      scroll={false}>
      <LicensesView />
    </CardModal>
  );
}

export function VsixDialog(props: {
  visible: boolean;
  error: string;
  path: string;
  onPath: (path: string) => void;
  onClose: () => void;
  onInstall: () => void;
}) {
  const { shared, placeholder } = useDialogStyle();
  return (
    <CardModal visible={props.visible} onClose={props.onClose} title="Install from VSIX">
      {props.error ? <Text style={shared.err}>{props.error}</Text> : null}
      <TextInput
        value={props.path}
        onChangeText={props.onPath}
        onKeyPress={onEscapeKey(props.onClose)}
        autoFocus
        autoCapitalize="none"
        autoCorrect={false}
        placeholder="file:// path under workspace"
        accessibilityLabel="VSIX path"
        placeholderTextColor={placeholder}
        style={shared.input}
      />
      <View style={shared.cardRow}>
        <Pressable onPress={props.onClose} style={shared.cardBtn}>
          <Text style={shared.menuLabel}>Cancel</Text>
        </Pressable>
        <Pressable onPress={props.onInstall} style={[shared.cardBtn, shared.cardOk]}>
          <Text style={shared.primaryLabel}>Install</Text>
        </Pressable>
      </View>
    </CardModal>
  );
}

export function TaskDialog(props: {
  visible: boolean;
  tasks: TaskDTO[];
  onClose: () => void;
  onStart: (id: string) => void;
}) {
  const shared = useShared();
  return (
    <CardModal visible={props.visible} onClose={props.onClose} title="Run Task">
      {props.tasks.map((task) => (
        <Pressable
          key={task.id}
          style={shared.menuRow}
          onPress={() => props.onStart(task.id)}
          accessibilityLabel={task.label}
        >
          <Text style={shared.menuLabel}>{task.label}</Text>
        </Pressable>
      ))}
    </CardModal>
  );
}

export function SymbolDialog(props: {
  visible: boolean;
  query: string;
  onQuery: (query: string) => void;
  hits: WorkspaceSymbolHit[];
  onClose: () => void;
  onPick: (hit: WorkspaceSymbolHit) => void;
}) {
  const { shared, placeholder, listMax } = useDialogStyle();
  return (
    <CardModal visible={props.visible} onClose={props.onClose} title="Go to Symbol in Workspace">
      <TextInput
        value={props.query}
        onChangeText={props.onQuery}
        onKeyPress={onEscapeKey(props.onClose)}
        autoFocus
        autoCapitalize="none"
        autoCorrect={false}
        placeholder="Symbol name"
        accessibilityLabel="Symbol"
        placeholderTextColor={placeholder}
        style={shared.input}
      />
      <ScrollView style={listMax} keyboardShouldPersistTaps="handled" nestedScrollEnabled>
        {props.hits.map((hit) => (
          <Pressable
            key={`${hit.uri}:${hit.line}:${hit.name}`}
            style={shared.menuRow}
            onPress={() => props.onPick(hit)}
            accessibilityRole="button"
            accessibilityLabel={hit.name}
          >
            <Text style={shared.menuLabel}>{hit.name}</Text>
            <Text style={shared.menuLabel}>{hit.containerName || hit.uri.split('/').pop()}</Text>
          </Pressable>
        ))}
      </ScrollView>
    </CardModal>
  );
}

export function CodeActionsDialog(props: { actions: CodeActionDTO[]; onClose: (picked?: CodeActionDTO) => void }) {
  const shared = useShared();
  return (
    <CardModal visible={props.actions.length > 0} onClose={() => props.onClose()} title="Code Actions">
      {props.actions.map((action) => (
        <Pressable
          key={`${action.handle}:${action.cacheId}:${action.index}`}
          style={shared.menuRow}
          onPress={() => props.onClose(action)}
          accessibilityLabel={action.title}
        >
          <Text style={shared.menuLabel}>{action.title}</Text>
        </Pressable>
      ))}
    </CardModal>
  );
}
