/*
 * Copyright (c) 2026 João Vitor Coelho
 * Licensed under the Business Source License 1.1 (BSL 1.1).
 * See LICENSE file in the project root for details.
 */

import {posixRootPath} from '../core/files';
import {openExternal} from './app';
import {invokeMainThread} from './extHost';
import {onPageScripts, pageScripts, type AllowedPage} from './pageScripts';

export const NO_BROWSER = 'No app can open this page.';

const served = new Map<string, AllowedPage>();
const sent = ({root, file}: AllowedPage) => ({root: posixRootPath({posixRoot: root}), file});

// A page that lost its yes is gone from the browser too, at its next load.
onPageScripts(() => {
  for (const [key, page] of served) {
    if (pageScripts(page.root, page.file) !== 'allowed') {
      served.delete(key);
      invokeMainThread('closePage', sent(page)).catch(() => {});
    }
  }
});

/** The page in the phone's own browser. `html`: its text when it has unsaved edits. */
export async function openPageInBrowser(page: AllowedPage, html?: string): Promise<void> {
  const scripts = pageScripts(page.root, page.file) === 'allowed';
  const url = String(await invokeMainThread('openPage', {...sent(page), scripts, html}));
  if (scripts) {
    served.set(`${page.root}\n${page.file}`, page);
  }
  await openExternal(url, false).catch(() => {
    throw new Error(NO_BROWSER);
  });
}
