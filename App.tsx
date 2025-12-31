/*
 * Copyright (c) 2025 João Vitor Coelho
 * Licensed under the Business Source License 1.1 (BSL 1.1).
 * See LICENSE file for details.
 */

import React, { useEffect } from 'react';
import { View, Text, StyleSheet } from 'react-native';
import { HeadlessHost } from './src/bridge/BRCore/src';

export default function App() {
  useEffect(() => {
    // Start HeadlessHost immediately on launch
    try {
      console.log('Calling HeadlessHost.start()...');
      HeadlessHost.start();
      console.log('HeadlessHost.start() called successfully');
    } catch (error) {
      console.error('Failed to start HeadlessHost:', error);
    }
  }, []);

  return (
    <View style={styles.container}>
      <Text style={styles.title}>BRcode</Text>
      <Text style={styles.subtitle}>Bus Reinforced Development</Text>
      <Text style={styles.info}>HeadlessHost initialized</Text>
    </View>
  );
}

const styles = StyleSheet.create({
  container: {
    flex: 1,
    backgroundColor: '#1e1e1e',
    alignItems: 'center',
    justifyContent: 'center',
  },
  title: {
    fontSize: 32,
    fontWeight: 'bold',
    color: '#ffffff',
    marginBottom: 8,
  },
  subtitle: {
    fontSize: 18,
    color: '#888888',
    marginBottom: 24,
  },
  info: {
    fontSize: 14,
    color: '#4CAF50',
  },
});
