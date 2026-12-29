/*
 * Copyright (c) 2026 João Vitor Coelho
 * Licensed under the Business Source License 1.1 (BSL 1.1).
 * See LICENSE file in the project root for details.
 */

// `brcode preview <file>` (src/host/brcode-cli.js) reaches the app through a folder: agents run it without a terminal,
// so an escape code cannot. It writes <id>.json and waits for <id>.answer.

import fs from 'node:fs';
import path from 'node:path';
import {pathToFileURL} from 'node:url';

export type PreviewAnswer = 'allowed' | 'off' | 'restricted' | 'missing' | 'not-html' | 'outside' | 'failed';

/** The path in the opened folder that a program named, or why it cannot be a page. Links count as what they point to. */
export function previewPath(root: string | undefined, file: string): {path: string} | {error: PreviewAnswer} {
  if (!fs.existsSync(file) || !fs.statSync(file).isFile()) {
    return {error: 'missing'};
  }
  if (!/\.html?$/i.test(file)) {
    return {error: 'not-html'};
  }
  const inside = root === undefined ? '..' : path.relative(fs.realpathSync(root), fs.realpathSync(file));
  return inside.startsWith('..') ? {error: 'outside'} : {path: path.join(root!, inside)};
}

export function watchPreviewRequests(dir: string, root: () => string | undefined, show: (uri: string) => Promise<unknown>): {close: () => void} {
  fs.mkdirSync(dir, {recursive: true, mode: 0o700});
  const answer = async (request: string): Promise<PreviewAnswer> => {
    const found = previewPath(root(), String((JSON.parse(request) as {file?: unknown}).file));
    return 'error' in found ? found.error : ((await show(pathToFileURL(found.path).href)) as PreviewAnswer);
  };
  // One at a time: each opens a tab.
  let last: Promise<void> = Promise.resolve();
  const take = (name: string) => {
    last = last.then(async () => {
      const file = path.join(dir, name);
      let request: string;
      try {
        request = fs.readFileSync(file, 'utf8');
        fs.unlinkSync(file);
      } catch {
        return; // taken before, or given up
      }
      const result = await answer(request).catch((): PreviewAnswer => 'failed');
      const to = path.join(dir, `${name.slice(0, -'.json'.length)}.answer`);
      fs.writeFileSync(`${to}.part`, result);
      fs.renameSync(`${to}.part`, to);
    });
  };
  const watcher = fs.watch(dir, (_event, name) => {
    if (name?.endsWith('.json')) {
      take(name);
    }
  });
  return {close: () => watcher.close()};
}
