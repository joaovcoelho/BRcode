/*
 * Copyright (c) 2026 João Vitor Coelho
 * Licensed under the Business Source License 1.1 (BSL 1.1).
 * See LICENSE file in the project root for details.
 */

// A page that cancels contextmenu also cancels Android's copy menu. With text selected outside a field, this
// window capture listener, added before any page script, keeps the event from the page's handlers. The page's
// own selection toolbar does not use contextmenu and stays.
export const WEBVIEW_SELECTION_JS =
  "(function(){window.addEventListener('contextmenu',function(e){" +
  "var t=e.composedPath?e.composedPath()[0]:e.target;" +
  "while(t&&!(t.tagName==='INPUT'||t.tagName==='TEXTAREA'||t.isContentEditable)){t=t.parentElement;}" +
  "if(!t&&String(window.getSelection())){e.stopImmediatePropagation();}},true);})();true;";
