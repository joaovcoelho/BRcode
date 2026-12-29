/*
 * Copyright (c) 2026 João Vitor Coelho
 * Licensed under the Business Source License 1.1 (BSL 1.1).
 * See LICENSE file in the project root for details.
 */

import {useEffect} from 'react';
import ReactTestRenderer from 'react-test-renderer';
import {WorkbenchFrame} from '../shell/WorkbenchFrame';

test('a rotation keeps the main column mounted', () => {
  let mounts = 0;
  function Editor() {
    useEffect(() => {
      mounts += 1;
    }, []);
    return null;
  }
  const frame = (landscape: boolean) => (
    <WorkbenchFrame beside={landscape ? <></> : null}>
      <Editor />
    </WorkbenchFrame>
  );
  let tree!: ReactTestRenderer.ReactTestRenderer;
  ReactTestRenderer.act(() => {
    tree = ReactTestRenderer.create(frame(false));
  });
  ReactTestRenderer.act(() => tree.update(frame(true)));
  ReactTestRenderer.act(() => tree.update(frame(false)));
  expect(mounts).toBe(1);
});
