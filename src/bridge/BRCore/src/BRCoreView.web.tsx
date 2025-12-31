/*
 * Copyright (c) 2025 João Vitor Coelho
 * Licensed under the Business Source License 1.1 (BSL 1.1).
 * See LICENSE file for details.
 */

import * as React from 'react';

import { BRCoreViewProps } from './brcore.types';

export default function BRCoreView(props: BRCoreViewProps) {
  // Validate URL to ensure it's safe to load
  const isSafeUrl = (url: string): boolean => {
    try {
      const urlObj = new URL(url);
      return ['http:', 'https:'].includes(urlObj.protocol);
    } catch {
      return false;
    }
  };

  if (!isSafeUrl(props.url)) {
    console.warn('BRCoreView: Invalid or unsafe URL provided:', props.url);
    return <div>Invalid URL</div>;
  }

  return (
    <div style={{ display: 'flex', flex: 1 }}>
      <iframe
        style={{ width: '100%', height: '100%', border: 'none' }}
        src={props.url}
        onLoad={() => props.onLoad({ nativeEvent: { url: props.url } })}
        sandbox="allow-scripts allow-same-origin"
      />
    </div>
  );
}
