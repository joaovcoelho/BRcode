/*
 * Copyright (c) 2026 João Vitor Coelho
 * Licensed under the Business Source License 1.1 (BSL 1.1).
 * See LICENSE file in the project root for details.
 */

// A page that cancels contextmenu also cancels Android's copy menu. With text selected outside a field, this
// window capture listener, added before any page script, makes preventDefault a no-op on that one event: the
// page's own handlers (and its menu) still run, and Android's menu still appears.
export const WEBVIEW_SELECTION_JS =
  "(function(){window.addEventListener('contextmenu',function(e){" +
  "var t=e.composedPath?e.composedPath()[0]:e.target;" +
  "while(t&&!(t.tagName==='INPUT'||t.tagName==='TEXTAREA'||t.isContentEditable)){t=t.parentElement;}" +
  "if(!t&&String(window.getSelection())){e.preventDefault=function(){};}},true);})();true;";
