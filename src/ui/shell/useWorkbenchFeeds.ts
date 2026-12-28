/*
 * Copyright (c) 2026 João Vitor Coelho
 * Licensed under the Business Source License 1.1 (BSL 1.1).
 * See LICENSE file in the project root for details.
 */

import {
  useCallback,
  useEffect,
  useRef,
  useState,
  type ComponentProps,
  type MutableRefObject,
  type RefObject,
} from 'react';
import { getBreakpoints, getStopped, subscribeDebug } from '../../host/debug';
import { listMarkers, markersAvailable, subscribeMarkers } from '../../host/markers';
import { listWebviewPanels, subscribeExtWebviews } from '../../host/extWebviews';
import { getOutput, outputAvailable, subscribeOutput } from '../../host/output';
import { getScmState, refreshScm, subscribeScm, type ScmStateDTO } from '../../host/scm';
import { lastTestingError, listTests, runTest, type TestItemDTO } from '../../host/testing';
import { toFileUri } from '../../host/workspace';
import type { MarkerDTO } from '../monaco/protocol';
import type { MonacoHandle } from '../MonacoEditor';
import type { ActivityId } from '../layout';
import type { PanelHost } from '../panelHost';

export const DEBUG_UNAVAILABLE = 'Debug unavailable · no session';

type PanelFeedProps = Pick<
  ComponentProps<typeof PanelHost>,
  | 'markers'
  | 'markersAvailable'
  | 'onProblemPress'
  | 'outputName'
  | 'outputText'
  | 'outputAvailable'
  | 'debugText'
  | 'tests'
  | 'testError'
  | 'testOutcomes'
  | 'onRunTest'
  | 'onTestPress'
>;

type Params = {
  activeActivity: ActivityId;
  workspaceUri: string | null;
  selectedUri: string | null;
  monaco: RefObject<MonacoHandle | null>;
  selectedUriRef: MutableRefObject<string | null>;
};

/** Host data the panel and sidebar show: problems, output, tests, source control and debug state. */
export function useWorkbenchFeeds({ activeActivity, workspaceUri, selectedUri, monaco, selectedUriRef }: Params) {
  const [markers, setMarkers] = useState<MarkerDTO[]>([]);
  const [markersOk, setMarkersOk] = useState(true);
  const [outputName, setOutputName] = useState('');
  const [outputText, setOutputText] = useState('');
  const [outputOk, setOutputOk] = useState(true);
  const [tests, setTests] = useState<TestItemDTO[]>([]);
  const [testError, setTestError] = useState<string | undefined>();
  const [testOutcomes, setTestOutcomes] = useState<{[id: string]: string}>({});
  const [scm, setScm] = useState<ScmStateDTO>(getScmState());
  const [debugStopped, setDebugStopped] = useState(getStopped());
  const [debugNote, setDebugNote] = useState(DEBUG_UNAVAILABLE);
  const [breakLines, setBreakLines] = useState<number[]>([]);
  const [webviewPanels, setWebviewPanels] = useState(listWebviewPanels);
  const [extPanelHandle, setExtPanelHandle] = useState<string | null>(null);
  const knownPanels = useRef(new Map<string, number>());
  useEffect(
    () =>
      subscribeExtWebviews(() => {
        const next = listWebviewPanels();
        setWebviewPanels(next);
        // A panel that is new or that its extension reveals takes focus; a closed one gives it back.
        const fresh = next.find(p => knownPanels.current.get(p.handle) !== (p.reveals ?? 0));
        knownPanels.current = new Map(next.map(p => [p.handle, p.reveals ?? 0]));
        setExtPanelHandle(cur => (fresh ? fresh.handle : cur && knownPanels.current.has(cur) ? cur : null));
      }),
    [],
  );

  const pullMarkers = useCallback(() => {
    setMarkersOk(markersAvailable());
    setMarkers(listMarkers());
  }, []);

  const pullOutput = useCallback(() => {
    setOutputOk(outputAvailable());
    const next = getOutput();
    setOutputName(next.name);
    setOutputText(next.text);
  }, []);

  useEffect(() => {
    pullMarkers();
    return subscribeMarkers(pullMarkers);
  }, [pullMarkers]);

  useEffect(() => {
    pullOutput();
    return subscribeOutput(pullOutput);
  }, [pullOutput]);

  const pullScm = useCallback(() => {
    setScm(getScmState());
  }, []);

  useEffect(() => subscribeScm(pullScm), [pullScm]);

  useEffect(() => {
    if (activeActivity === 'scm' && workspaceUri) {
      void refreshScm();
    }
  }, [activeActivity, workspaceUri]);

  const pullDebug = useCallback(() => {
    setDebugStopped(getStopped());
    if (selectedUriRef.current) {
      const lines = getBreakpoints(selectedUriRef.current);
      setBreakLines(lines);
      monaco.current?.breakpoints(lines);
    }
    // eslint-disable-next-line react-hooks/exhaustive-deps -- both are refs
  }, []);

  useEffect(() => subscribeDebug(pullDebug), [pullDebug]);

  // Only the open file's markers: Problems lists them all. Extension hosts report file:// mirror uris.
  // ponytail: toFileUri does not percent-encode, so names needing it (spaces) miss their markers.
  useEffect(() => {
    monaco.current?.diagnostics(selectedUri ? listMarkers(toFileUri(selectedUri)) : []);
    // eslint-disable-next-line react-hooks/exhaustive-deps -- monaco is a ref
  }, [markers, selectedUri]);

  const refreshTests = async () => {
    const items = await listTests();
    setTests(items);
    setTestError(lastTestingError());
    return items;
  };

  const runOneTest = async (id: string) => {
    const outcome = await runTest(id);
    if (outcome) {
      setTestOutcomes((prev) => ({...prev, [id]: outcome}));
    } else {
      setTestError(lastTestingError());
    }
  };

  const panelProps: PanelFeedProps = {
    markers,
    markersAvailable: markersOk,
    onProblemPress: (marker) => monaco.current?.goto(marker.line),
    outputName,
    outputText,
    outputAvailable: outputOk,
    debugText: debugStopped ? `${debugStopped.reason} · ${debugStopped.line}` : debugNote,
    tests,
    testError,
    testOutcomes,
    onRunTest: (id) => void runOneTest(id),
    onTestPress: (item) => {
      if (item.range?.line) {
        monaco.current?.goto(item.range.line);
      }
    },
  };

  return {
    panelProps,
    pullOutput,
    refreshTests,
    runOneTest,
    scm,
    debugStopped,
    setDebugNote,
    breakLines,
    setBreakLines,
    webviewPanels,
    extPanelHandle,
    setExtPanelHandle,
  };
}
