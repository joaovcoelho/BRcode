/*
 * Copyright (c) 2025 João Vitor Coelho
 * Licensed under the Business Source License 1.1 (BSL 1.1).
 * See LICENSE file for details.
 */

import React, { useEffect } from 'react';
import { View, Text, StyleSheet, Alert, AppRegistry } from 'react-native'; // <--- 1. Import AppRegistry
import { HeadlessHost } from './src/services/HeadlessHost';
import { name as appName } from './app.json'; // <--- 2. Optional: Import name from app.json if you have it, or use string "BRcode"

export default function App() {
  useEffect(() => {
    // Start HeadlessHost immediately on launch
    const initializeHost = async () => {
      try {
        console.log('Calling HeadlessHost.boot()...');
        await HeadlessHost.boot();
        console.log('HeadlessHost.boot() completed successfully');
        
        // Visual verification: Show architecture in an alert
        const jsi = (globalThis as any).BRCore;
        if (jsi && typeof jsi.getArchitecture === 'function') {
          const arch = jsi.getArchitecture();
          Alert.alert('System Check', `JSI Architecture: ${arch}`);
        }
      } catch (error) {
        console.error('Failed to boot HeadlessHost:', error);
        Alert.alert('System Check', 'Failed to initialize JSI bridge');
      }
    };
    
    initializeHost();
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


// This tells React Native that this component is the root of the application.
AppRegistry.registerComponent('BRcode', () => App); 
