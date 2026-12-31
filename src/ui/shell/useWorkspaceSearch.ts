/*
 * Copyright (c) 2026 João Vitor Coelho
 * Licensed under the Business Source License 1.1 (BSL 1.1).
 * See LICENSE file in the project root for details.
 */

import { useEffect, useRef, useState, useSyncExternalStore } from 'react';
import { searchExcludeGlobs } from '../../core/search';
import type { FileMatches, TextMatch, TextSearchRequest } from '../../core/searchTypes';
import { asFileUri, posixRootPath } from '../../core/files';
import { getConfiguration, onConfigurationChange } from '../../host/configuration';
import { getMirrorStatus, subscribeMirror } from '../../host/mirror';
import { startTextSearch, type TextSearchRun } from '../../host/search';
import { getWorkspaceIdentity, relativeToWorkspace } from '../../host/workspace';
import { comparePaths, fileOpen, patternError, smartCaseSensitive, type CollapseSetting } from '../searchModel';
import { useEditorTabs } from '../useEditorTabs';

const SLOW_MS = 2000;
const DEFAULT_MAX_RESULTS = 20000;

export type SearchOptions = { query: string; matchCase: boolean; wholeWord: boolean; regex: boolean };
export type SearchStatus = 'idle' | 'searching' | 'done' | 'cancelled';

type Results = {
  status: SearchStatus;
  /** In path order. */
  files: FileMatches[];
  count: number;
  limitHit: boolean;
  error: string;
  /** The in-app scan answered: ignore files were not read. */
  scanned: boolean;
  /** Running for more than 2 seconds: Cancel Search takes the place of Refresh. */
  slow: boolean;
};

const EMPTY: Results = { status: 'idle', files: [], count: 0, limitHit: false, error: '', scanned: false, slow: false };

const setting = (key: string): unknown => {
  try {
    return getConfiguration(key);
  } catch {
    return undefined;
  }
};
const flag = (key: string, fallback: boolean): boolean => {
  const value = setting(key);
  return typeof value === 'boolean' ? value : fallback;
};

export const collapseSetting = (): CollapseSetting => {
  const value = setting('search.collapseResults');
  return value === 'auto' || value === 'alwaysCollapse' ? value : 'alwaysExpand';
};

function unsavedTexts(): TextSearchRequest['dirty'] {
  const identity = getWorkspaceIdentity();
  if (!identity) {
    return [];
  }
  return Object.entries(useEditorTabs.getState().dirty).flatMap(([uri, { text }]) => {
    try {
      const path = relativeToWorkspace(identity, uri);
      return path ? [{ path, text }] : [];
    } catch {
      return []; // an untitled tab or a file outside the folder
    }
  });
}

function requestOf({ query, matchCase, wholeWord, regex }: SearchOptions): TextSearchRequest {
  const max = setting('search.maxResults');
  return {
    pattern: query,
    isRegExp: regex,
    isCaseSensitive: matchCase || (flag('search.smartCase', false) && smartCaseSensitive(query, regex)),
    isWordMatch: wholeWord,
    maxResults: max === null ? undefined : typeof max === 'number' && max > 0 ? max : DEFAULT_MAX_RESULTS,
    excludes: searchExcludeGlobs(),
    useIgnoreFiles: flag('search.useIgnoreFiles', true),
    useGlobalIgnoreFiles: flag('search.useGlobalIgnoreFiles', false),
    useParentIgnoreFiles: flag('search.useParentIgnoreFiles', false),
    followSymlinks: flag('search.followSymlinks', true),
    dirty: unsavedTexts(),
  };
}

const copying = () => {
  if (!getWorkspaceIdentity()) {
    return false;
  }
  const status = getMirrorStatus();
  return !!status.syncing && !!status.progress?.initial;
};

/** The state of the Search page. It lives in the shell, so it stays while the page is not on screen. */
export function useWorkspaceSearch(workspaceUri: string | null) {
  const [options, setOptions] = useState<SearchOptions>({ query: '', matchCase: false, wholeWord: false, regex: false });
  const [results, setResults] = useState<Results>(EMPTY);
  const [folded, setFolded] = useState<Record<string, boolean>>({});
  const [selected, setSelected] = useState<string | null>(null);
  const isCopying = useSyncExternalStore(subscribeMirror, copying);
  const latest = useRef(options);
  const running = useRef<{ run?: TextSearchRun; slow?: ReturnType<typeof setTimeout> }>({});
  const debounce = useRef<ReturnType<typeof setTimeout>>(undefined);
  const scroll = useRef(0);
  const [, setSettingsVersion] = useState(0);

  const stop = () => {
    clearTimeout(debounce.current);
    clearTimeout(running.current.slow);
    const { run } = running.current;
    running.current = {};
    run?.cancel();
  };

  const clearResults = (error = '') => {
    stop();
    setResults({ ...EMPTY, error });
    setSelected(null);
    scroll.current = 0;
  };

  const search = () => {
    const wanted = latest.current;
    const error = wanted.query ? patternError(wanted.query, wanted.regex) : '';
    if (!wanted.query || error || !workspaceUri) {
      clearResults(error);
      return;
    }
    clearResults();
    const found = new Map<string, FileMatches>();
    let count = 0;
    const mine: typeof running.current = {};
    running.current = mine;
    const publish = (patch: Partial<Results>) =>
      setResults((now) => ({ ...now, ...patch, count, files: [...found.values()].sort((a, b) => comparePaths(a.path, b.path)) }));
    const begin = () => {
      const run = startTextSearch(requestOf(wanted), (files) => {
        if (running.current !== mine) {
          return;
        }
        for (const file of files) {
          const known = found.get(file.path);
          found.set(file.path, known ? { path: file.path, matches: known.matches.concat(file.matches) } : file);
          count += file.matches.length;
        }
        publish({});
      });
      mine.run = run;
      publish({ status: 'searching', scanned: !run.ripgrep });
      void run.done.then((done) => {
        if (running.current !== mine) {
          return;
        }
        if (done.lost) {
          found.clear();
          count = 0;
          begin();
          return;
        }
        clearTimeout(mine.slow);
        running.current = {};
        publish({ status: 'done', slow: false, limitHit: done.limitHit, error: done.error ?? '' });
      });
    };
    mine.slow = setTimeout(() => setResults((now) => ({ ...now, slow: true })), SLOW_MS);
    try {
      begin();
    } catch (err) {
      clearResults(err instanceof Error ? err.message : String(err));
    }
  };

  const change = (patch: Partial<SearchOptions>) => {
    const next = { ...latest.current, ...patch };
    latest.current = next;
    setOptions(next);
    if (patch.query !== undefined) {
      setFolded({});
    }
    clearTimeout(debounce.current);
    if (!next.query) {
      clearResults();
    } else if (patch.query === undefined) {
      search();
    } else if (flag('search.searchOnType', true)) {
      const delay = setting('search.searchOnTypeDebouncePeriod');
      stop();
      setResults((now) => (now.status === 'searching' ? { ...now, status: 'idle', slow: false } : now));
      debounce.current = setTimeout(() => searchRef.current(), typeof delay === 'number' ? delay : 300);
    }
  };
  const searchRef = useRef(search);
  searchRef.current = search;

  const folder = useRef(workspaceUri);
  useEffect(() => {
    if (folder.current === workspaceUri) {
      return;
    }
    folder.current = workspaceUri;
    latest.current = { ...latest.current, query: '' };
    setOptions(latest.current);
    setFolded({});
    clearResults();
  }, [workspaceUri]); // eslint-disable-line react-hooks/exhaustive-deps
  useEffect(() => stop, []);
  useEffect(() => onConfigurationChange(() => setSettingsVersion((n) => n + 1)), []);

  const collapse = collapseSetting();
  const anyOpen = results.files.some((file) => fileOpen(file, folded, collapse));

  return {
    ...results,
    ...options,
    copying: isCopying,
    hasFolder: !!workspaceUri,
    showLineNumbers: flag('search.showLineNumbers', true),
    collapse,
    folded,
    selected,
    scroll,
    anyOpen,
    onQuery: (query: string) => change({ query }),
    onToggleCase: () => change({ matchCase: !latest.current.matchCase }),
    onToggleWord: () => change({ wholeWord: !latest.current.wholeWord }),
    onToggleRegex: () => change({ regex: !latest.current.regex }),
    onRun: () => search(),
    onCancel: () => {
      stop();
      setResults((now) => ({ ...now, status: 'cancelled', slow: false }));
    },
    onClear: () => {
      latest.current = { ...latest.current, query: '' };
      setOptions(latest.current);
      setFolded({});
      clearResults();
    },
    onFold: (path: string, open: boolean) => setFolded((now) => ({ ...now, [path]: open })),
    onFoldAll: () => setFolded(Object.fromEntries(results.files.map((file) => [file.path, anyOpen]))),
    /** Marks the row and gives what the editor needs to open it. */
    pick: (path: string, match: TextMatch, key: string) => {
      setSelected(key);
      const identity = getWorkspaceIdentity();
      return identity
        ? {
            uri: asFileUri(`${posixRootPath(identity)}/${path}`),
            name: path.slice(path.lastIndexOf('/') + 1),
            line: match.line,
            range: { startLine: match.line, startColumn: match.column, endLine: match.endLine, endColumn: match.endColumn },
          }
        : null;
    },
  };
}

export type SearchState = ReturnType<typeof useWorkspaceSearch>;
export type SearchTarget = NonNullable<ReturnType<SearchState['pick']>>;
