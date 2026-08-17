/*
 * Copyright (c) 2026 João Vitor Coelho
 * Licensed under the Business Source License 1.1 (BSL 1.1).
 * See LICENSE file in the project root for details.
 */

import {useCallback, useMemo, useRef, useState} from 'react';
import {
  Alert,
  PanResponder,
  Pressable,
  ScrollView,
  StyleSheet,
  Text,
  useWindowDimensions,
  View,
} from 'react-native';
import {createFileService} from '../services/HeadlessHost';
import {useWorkspaceStore} from '../services/workspaceStore';
import type {FileEntry} from '../services/vscode-types';
import {EmptyWorkspace} from './EmptyWorkspace';
import {FileTree} from './FileTree';
import {MonacoEditor, type MonacoHandle} from './MonacoEditor';
import {clampTreeWidth, TREE_DEFAULT} from './treeSplit';

export function EditorShell() {
  const monaco = useRef<MonacoHandle>(null);
  const filesRef = useRef<ReturnType<typeof createFileService> | null>(null);
  const files = () => {
    if (!filesRef.current) {
      filesRef.current = createFileService();
    }
    return filesRef.current;
  };
  const workspaceUri = useWorkspaceStore(s => s.workspaceUri);
  const selectedUri = useWorkspaceStore(s => s.selectedUri);
  const dirty = useWorkspaceStore(s => s.dirty);
  const expanded = useWorkspaceStore(s => s.expanded);
  const setWorkspaceUri = useWorkspaceStore(s => s.setWorkspaceUri);
  const setSelectedUri = useWorkspaceStore(s => s.setSelectedUri);
  const setDirty = useWorkspaceStore(s => s.setDirty);
  const setExpanded = useWorkspaceStore(s => s.setExpanded);
  const reset = useWorkspaceStore(s => s.reset);
  const [entries, setEntries] = useState<Array<FileEntry>>([]);
  const [childrenByUri, setChildrenByUri] = useState<Record<string, Array<FileEntry>>>({});
  const [error, setError] = useState<string | null>(null);
  const [saveArmed, setSaveArmed] = useState(false);
  const [status, setStatus] = useState('');
  const maxTree = Math.round(useWindowDimensions().width * 0.45);
  const maxTreeRef = useRef(maxTree);
  maxTreeRef.current = maxTree;
  const treeStart = useRef(TREE_DEFAULT);
  const [treeW, setTreeW] = useState(TREE_DEFAULT);

  const pan = useMemo(
    () =>
      PanResponder.create({
        onStartShouldSetPanResponder: () => true,
        onMoveShouldSetPanResponder: () => true,
        onPanResponderMove: (_, g) => {
          setTreeW(clampTreeWidth(treeStart.current, g.dx, maxTreeRef.current));
        },
        onPanResponderRelease: (_, g) => {
          const next = clampTreeWidth(treeStart.current, g.dx, maxTreeRef.current);
          treeStart.current = next;
          setTreeW(next);
        },
        onPanResponderTerminate: (_, g) => {
          const next = clampTreeWidth(treeStart.current, g.dx, maxTreeRef.current);
          treeStart.current = next;
          setTreeW(next);
        },
      }),
    [],
  );

  const refresh = useCallback(async (tree: string) => {
    const listed = await files().list(tree, tree);
    setEntries(listed);
  }, []);

  const openFolder = async () => {
    try {
      const uri = await files().pickTree();
      setWorkspaceUri(uri);
      await refresh(uri);
      setError(null);
    } catch (err) {
      const message = err instanceof Error ? err.message : String(err);
      if (message.includes('CANCELLED')) {
        return;
      }
      setError(message);
    }
  };

  const loadFile = async (entry: FileEntry) => {
    if (!workspaceUri) {
      return;
    }
    try {
      const text = await files().read(workspaceUri, entry.uri);
      monaco.current?.load(text);
      setSelectedUri(entry.uri);
      setDirty(false);
      setError(null);
    } catch (err) {
      setError(err instanceof Error ? err.message : String(err));
    }
  };

  const onOpenFile = (entry: FileEntry) => {
    if (dirty) {
      Alert.alert('Discard changes?', 'Unsaved edits will be lost.', [
        {text: 'Cancel', style: 'cancel'},
        {text: 'Discard', style: 'destructive', onPress: () => void loadFile(entry)},
      ]);
      return;
    }
    void loadFile(entry);
  };

  const onOpenDir = async (entry: FileEntry) => {
    if (!workspaceUri) {
      return;
    }
    if (expanded[entry.uri]) {
      setExpanded(entry.uri, false);
      return;
    }
    try {
      const kids = await files().list(workspaceUri, entry.uri);
      setChildrenByUri(prev => ({...prev, [entry.uri]: kids}));
      setExpanded(entry.uri, true);
      setError(null);
    } catch (err) {
      setError(err instanceof Error ? err.message : String(err));
    }
  };

  const onSave = () => {
    if (!dirty) {
      return;
    }
    setSaveArmed(true);
    monaco.current?.requestSave();
  };

  const onText = async (text: string) => {
    setSaveArmed(false);
    if (!workspaceUri || !selectedUri) {
      return;
    }
    try {
      await files().write(workspaceUri, selectedUri, text);
      setDirty(false);
      setStatus('saved');
      await refresh(workspaceUri);
    } catch (err) {
      setDirty(true);
      setError(err instanceof Error ? err.message : String(err));
    }
  };

  if (!workspaceUri) {
    return <EmptyWorkspace onOpenFolder={() => void openFolder()} />;
  }

  return (
    <View style={styles.root}>
      <View style={styles.chrome}>
        <Text style={styles.title}>BRcode</Text>
        <Pressable onPress={onSave} style={[styles.save, !dirty && styles.saveOff]}>
          <Text style={styles.saveLabel}>Save</Text>
        </Pressable>
        <Pressable
          onPress={() => {
            if (workspaceUri) {
              files().releaseTree(workspaceUri);
            }
            reset();
          }}>
          <Text style={styles.link}>Close</Text>
        </Pressable>
      </View>
      {error ? <Text style={styles.err}>{error}</Text> : null}
      {status ? <Text style={styles.status}>{status}</Text> : null}
      <View style={styles.body}>
        {treeW === 0 ? (
          <Pressable
            onPress={() => {
              treeStart.current = TREE_DEFAULT;
              setTreeW(TREE_DEFAULT);
            }}
            style={styles.expandTab}>
            <Text style={styles.expandLabel}>›</Text>
          </Pressable>
        ) : (
          <ScrollView style={[styles.tree, {width: treeW}]}>
            <FileTree
              entries={entries}
              expanded={expanded}
              childrenByUri={childrenByUri}
              onOpenFile={onOpenFile}
              onOpenDir={entry => void onOpenDir(entry)}
            />
          </ScrollView>
        )}
        <View style={styles.gutter} {...pan.panHandlers} />
        <View style={styles.editor}>
          <MonacoEditor
            ref={monaco}
            saveArmed={saveArmed}
            onDirty={setDirty}
            onText={text => void onText(text)}
          />
        </View>
      </View>
    </View>
  );
}

const styles = StyleSheet.create({
  root: {flex: 1, backgroundColor: '#111'},
  chrome: {flexDirection: 'row', alignItems: 'center', padding: 12, gap: 12},
  title: {color: '#fff', fontSize: 18, fontWeight: '600', flex: 1},
  save: {backgroundColor: '#2b6', paddingHorizontal: 12, paddingVertical: 8, borderRadius: 4},
  saveOff: {opacity: 0.4},
  saveLabel: {color: '#111', fontWeight: '700'},
  link: {color: '#9cf'},
  err: {color: '#f66', paddingHorizontal: 12},
  status: {color: '#9f9', paddingHorizontal: 12},
  body: {flex: 1, flexDirection: 'row'},
  tree: {flexGrow: 0, flexShrink: 0},
  gutter: {width: 10, backgroundColor: '#2a2a2a'},
  expandTab: {width: 18, alignItems: 'center', justifyContent: 'center', backgroundColor: '#2a2a2a'},
  expandLabel: {color: '#eee', fontSize: 16},
  editor: {flex: 1, minWidth: 0},
});
