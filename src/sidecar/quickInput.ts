/*
 * Copyright (c) 2026 João Vitor Coelho
 * Licensed under the Business Source License 1.1 (BSL 1.1).
 * See LICENSE file for details.
 */

import {untagTitle} from './callerTag.js';

/** Who asked: the extension id from the title tag, its display name, and the plain title. */
export function callerOf(nameOf: (id: string) => string | undefined = () => undefined) {
  return (title: unknown) => {
    const {extensionId, title: tagged} = untagTitle(title);
    const extensionName = extensionId ? nameOf(extensionId) : undefined;
    // eslint-disable-next-line no-control-regex
    const plain = tagged?.replace(/\u0001/g, '');
    return {title: plain, extensionId: extensionName ? extensionId : undefined, extensionName};
  };
}
