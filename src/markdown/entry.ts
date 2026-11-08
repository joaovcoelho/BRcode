/*
 * Copyright (c) 2026 João Vitor Coelho
 * Licensed under the Business Source License 1.1 (BSL 1.1).
 * See LICENSE file in the project root for details.
 */

import {renderMarkdown} from '../../vendor/vscode/src/vs/base/browser/markdownRenderer';

// A link click assigns location, so the app's onShouldStartLoadWithRequest decides what opens.
(window as unknown as {brcodeRender: (text: string) => void}).brcodeRender = text => {
  const {element} = renderMarkdown({value: text}, {
    actionHandler: href => {
      window.location.href = href;
    },
  });
  document.body.appendChild(element);
};
