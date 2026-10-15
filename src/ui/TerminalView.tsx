/*
 * Copyright (c) 2025 João Vitor Coelho
 * Licensed under the Business Source License 1.1 (BSL 1.1).
 * See LICENSE file for details.
 */

import React, {useRef} from 'react';
import {
  ScrollView,
  StyleSheet,
  Text,
  type NativeScrollEvent,
  type NativeSyntheticEvent,
  type ScrollViewInstance,
} from 'react-native';

/** Rendered terminal text: selectable, follows output unless the user scrolled up (KTD6). */
export function TerminalView({text}: {text: string}) {
  const scroll = useRef<ScrollViewInstance>(null);
  const following = useRef(true);
  const onScroll = (e: NativeSyntheticEvent<NativeScrollEvent>) => {
    const {contentOffset, contentSize, layoutMeasurement} = e.nativeEvent;
    following.current = contentOffset.y + layoutMeasurement.height >= contentSize.height - 24;
  };
  return (
    <ScrollView
      testID="term-view"
      ref={scroll}
      style={styles.log}
      onScroll={onScroll}
      scrollEventThrottle={100}
      onContentSizeChange={() => {
        if (following.current) {
          scroll.current?.scrollToEnd({animated: false});
        }
      }}
    >
      <Text testID="term-text" selectable style={styles.text}>
        {text}
      </Text>
    </ScrollView>
  );
}

const styles = StyleSheet.create({
  log: {flex: 1, paddingHorizontal: 12},
  text: {color: '#ccc', fontFamily: 'monospace', fontSize: 13},
});
