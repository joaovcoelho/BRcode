/*
 * Copyright (c) 2026 João Vitor Coelho
 * Licensed under the Business Source License 1.1 (BSL 1.1).
 * See LICENSE file in the project root for details.
 */

import {useEffect, useState} from 'react';
import {StyleSheet} from 'react-native';
import ReactTestRenderer from 'react-test-renderer';
import {ScmView} from '../ScmView';
import {ACTIVITY_IDS, type ActivityId} from '../layout';
import {useExplorerSection} from '../shell/ExplorerSection';
import {PageLayers, usePreviewed} from '../shell/PageLayers';
import {pagesAfter, usePagePreview, type PageButton, type Pages} from '../shell/usePagePreview';

jest.mock('../../host/scm', () => ({ScmError: class extends Error {}, log: jest.fn(async () => [])}));
jest.mock('../../host/configuration', () => ({
  ...jest.requireActual('../../host/configuration'),
  storageGet: jest.fn(() => true),
  storageSet: jest.fn(async () => {}),
}));
const scm = jest.requireMock('../../host/scm') as {log: jest.Mock};
const {storageSet} = jest.requireMock('../../host/configuration') as {storageSet: jest.Mock};

const act = ReactTestRenderer.act;
const BUTTONS: PageButton[] = [...ACTIVITY_IDS, 'panel', 'files', 'terminal'];
const CLOSED: Pages = {sidebarOpen: false, activeActivity: 'explorer', panelOpen: false, panelTab: 'output'};

function harness(start: Pages, page: (id: ActivityId) => React.ReactNode = () => null) {
  const keep = jest.fn();
  let live!: ReturnType<typeof usePagePreview> & {now: Pages; setNow: React.Dispatch<React.SetStateAction<Pages>>};
  function Shell() {
    const [now, setNow] = useState(start);
    const preview = usePagePreview(now, next => {
      keep(next);
      setNow(next);
    });
    live = {...preview, now, setNow};
    const {shown} = preview;
    return <PageLayers page={now.sidebarOpen ? now.activeActivity : null} shown={shown.sidebarOpen ? shown.activeActivity : null}>{page}</PageLayers>;
  }
  let tree!: ReactTestRenderer.ReactTestRenderer;
  act(() => {
    tree = ReactTestRenderer.create(<Shell />);
  });
  const fire = (button: PageButton, ...events: ('onPressIn' | 'onPressOut' | 'onPress')[]) =>
    events.forEach(event => act(() => void live.press(button)[event]!({} as never)));
  const layer = (id: ActivityId) => tree.root.findAll(n => typeof n.type === 'string' && n.props.testID === `page-${id}`)[0];
  return {keep, fire, layer, tree, live: () => live};
}

const hidden = (node: ReactTestRenderer.ReactTestInstance) => StyleSheet.flatten(node.props.style).opacity === 0;

describe.each(BUTTONS)('%s', button => {
  const starts: Pages[] = [CLOSED, {...CLOSED, sidebarOpen: true}, {sidebarOpen: true, activeActivity: 'extensions', panelOpen: true, panelTab: 'terminal'}];

  test.each(starts)('a held button shows what the lift would leave, and one touch is one change (US1-AC1, AC4)', start => {
    const h = harness(start);
    h.fire(button, 'onPressIn');
    expect(h.live().shown).toEqual(pagesAfter(button, start));
    expect(h.live().now).toEqual(start);
    h.fire(button, 'onPressOut', 'onPress');
    expect(h.keep).toHaveBeenCalledTimes(1);
    expect(h.live().now).toEqual(pagesAfter(button, start));
    expect(h.live().shown).toEqual(h.live().now);
  });

  test('a press in with no press restores and changes nothing (US1-AC6, US2-AC1)', () => {
    const h = harness(starts[2]);
    h.fire(button, 'onPressIn', 'onPressOut');
    expect(h.live().shown).toEqual(starts[2]);
    expect(h.live().held).toBe(false);
    expect(h.keep).not.toHaveBeenCalled();
  });

  test('an activation without a touch opens once and stays (US1-AC7)', () => {
    const h = harness(CLOSED);
    h.fire(button, 'onPress');
    expect(h.keep).toHaveBeenCalledTimes(1);
    expect(h.live().now).toEqual(pagesAfter(button, CLOSED));
  });
});

test('a finger may slide 30 dp off the button, and no other view takes the press', () => {
  expect(harness(CLOSED).live().press('scm')).toMatchObject({pressRetentionOffset: 30, cancelable: false});
});

test('a late press out of one button does not end the next preview', () => {
  const h = harness(CLOSED);
  h.fire('panel', 'onPressIn', 'onPress');
  h.fire('scm', 'onPressIn');
  h.fire('panel', 'onPressOut');
  expect(h.live().shown).toMatchObject({sidebarOpen: true, activeActivity: 'scm', panelOpen: true});
});

test('a terminal opened by an extension during a preview stays after the finger slides away (US2-AC6)', () => {
  const h = harness(CLOSED);
  h.fire('explorer', 'onPressIn');
  act(() => h.live().setNow(now => ({...now, panelOpen: true, panelTab: 'terminal'})));
  h.fire('explorer', 'onPressOut');
  expect(h.live().shown).toEqual({...CLOSED, panelOpen: true, panelTab: 'terminal'});
});

describe('pages under a preview', () => {
  const mounted: string[] = [];
  function Page({id}: {id: string}) {
    const previewed = usePreviewed();
    useEffect(() => {
      mounted.push(`+${id}`);
      return () => void mounted.push(`-${id}`);
    }, [id]);
    useEffect(() => {
      if (!previewed) {
        mounted.push(`start ${id}`);
      }
    }, [id, previewed]);
    return null;
  }
  const open: Pages = {...CLOSED, sidebarOpen: true, activeActivity: 'search'};
  beforeEach(() => mounted.splice(0));

  test('the page in use stays mounted and comes back (US1-AC2)', () => {
    const h = harness(open, id => <Page id={id} />);
    h.fire('scm', 'onPressIn');
    expect([hidden(h.layer('search')), hidden(h.layer('scm'))]).toEqual([true, false]);
    h.fire('scm', 'onPressOut');
    expect(hidden(h.layer('search'))).toBe(false);
    expect(mounted).toEqual(['+search', 'start search', '+scm', '-scm']);
  });

  test('a preview of closing keeps the page mounted (US1-AC3)', () => {
    const h = harness(open, id => <Page id={id} />);
    h.fire('search', 'onPressIn');
    expect(hidden(h.layer('search'))).toBe(true);
    h.fire('search', 'onPressOut');
    expect(hidden(h.layer('search'))).toBe(false);
    expect(mounted).toEqual(['+search', 'start search']);
  });

  test('a kept page is the previewed one, and its work starts on the lift (US2-AC2)', () => {
    const h = harness(open, id => <Page id={id} />);
    h.fire('scm', 'onPressIn');
    expect(mounted).not.toContain('start scm');
    h.fire('scm', 'onPress');
    expect(mounted).toEqual(['+search', 'start search', '+scm', '-search', 'start scm']);
  });
});

test('Source Control reads the repository on the lift only (FR-5, FR-6)', async () => {
  const state = {branch: 'main', ahead: 0, behind: 0, changes: []};
  const h = harness(CLOSED, () => <ScmView scm={state} onOpenDiff={jest.fn()} onStatus={jest.fn()} />);
  h.fire('scm', 'onPressIn', 'onPressOut');
  expect(scm.log).not.toHaveBeenCalled();
  h.fire('scm', 'onPressIn');
  await act(async () => void h.live().press('scm').onPress!({} as never));
  expect(scm.log).toHaveBeenCalledTimes(1);
});

test('the Explorer keeps its closed section and the file waiting to be shown (US2-AC5)', () => {
  const Section = () => {
    const revealed = usePreviewed() ? null : 'file:///w/a.ts';
    return useExplorerSection(revealed).closed ? null : <></>;
  };
  const h = harness(CLOSED, () => <Section />);
  h.fire('explorer', 'onPressIn', 'onPressOut');
  expect(storageSet).not.toHaveBeenCalled();
});

test('a page beside the editor takes the full height, or its list has no room', () => {
  let tree!: ReactTestRenderer.ReactTestRenderer;
  ReactTestRenderer.act(() => {
    tree = ReactTestRenderer.create(<PageLayers page="explorer" shown="explorer" beside={{open: true}}>{() => null}</PageLayers>);
  });
  expect(StyleSheet.flatten(tree.root.findByProps({testID: 'page-explorer'}).props.style)).toMatchObject({flex: 1});
  ReactTestRenderer.act(() => tree.unmount());
});
