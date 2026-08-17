/*
 * Copyright (c) 2026 João Vitor Coelho
 * Licensed under the Business Source License 1.1 (BSL 1.1).
 * See LICENSE file in the project root for details.
 */

/**
 * @format
 */

import {useEffect, useState} from 'react';
import {StatusBar, StyleSheet, Text, useColorScheme, View} from 'react-native';
import {SafeAreaProvider, useSafeAreaInsets} from 'react-native-safe-area-context';
import {boot} from './src/services/HeadlessHost';

function App() {
  const isDarkMode = useColorScheme() === 'dark';

  return (
    <SafeAreaProvider>
      <StatusBar barStyle={isDarkMode ? 'light-content' : 'dark-content'} />
      <AppContent />
    </SafeAreaProvider>
  );
}

function AppContent() {
  const safeAreaInsets = useSafeAreaInsets();
  const [status, setStatus] = useState('booting…');

  useEffect(() => {
    const result = boot();
    if (result.ok) {
      setStatus(`native ping: ${result.architecture}`);
    } else {
      setStatus(`native ping failed: ${result.error}`);
    }
  }, []);

  return (
    <View style={[styles.container, {paddingTop: safeAreaInsets.top}]}>
      <Text style={styles.title}>BRcode</Text>
      <Text style={styles.status}>{status}</Text>
    </View>
  );
}

const styles = StyleSheet.create({
  container: {
    flex: 1,
    backgroundColor: '#111',
    paddingHorizontal: 16,
  },
  title: {
    color: '#fff',
    fontSize: 24,
    fontWeight: '600',
  },
  status: {
    color: '#9f9',
    marginTop: 12,
    fontSize: 16,
  },
});

export default App;
