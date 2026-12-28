/*
 * Copyright (c) 2026 João Vitor Coelho
 * Licensed under the Business Source License 1.1 (BSL 1.1).
 * See LICENSE file in the project root for details.
 */

/**
 * @format
 */

import {useEffect, useState} from 'react';
import {SafeAreaProvider, useSafeAreaInsets} from 'react-native-safe-area-context';
import {StatusBar, StyleSheet, View} from 'react-native';
import {bootHost} from './src/host';
import {setLightNavigationBar, setStartColor} from './src/host/app';
import {isLightTheme} from './src/host/themes';
import {EditorShell} from './src/ui/EditorShell';
import {TermsGate} from './src/ui/TermsGate';
import {useKeyboardInset} from './src/ui/layout';
import {useChrome} from './src/ui/shell/useChrome';

function App() {
  return (
    <SafeAreaProvider>
      <AppContent />
    </SafeAreaProvider>
  );
}

function AppContent() {
  const insets = useSafeAreaInsets();
  // KTD14: edge-to-edge disables adjustResize, so the root lifts its content above the IME.
  const keyboard = useKeyboardInset();
  const [ready, setReady] = useState(false);
  const {tokens, themeId} = useChrome();
  const light = isLightTheme(themeId);

  useEffect(() => {
    setLightNavigationBar(light);
  }, [light]);

  useEffect(() => {
    setStartColor(tokens.bg);
  }, [tokens.bg]);

  useEffect(() => {
    let alive = true;
    bootHost()
      .then(handle => {
        if (alive && handle.ready) {
          setReady(true);
        }
      })
      .catch(() => {});
    return () => {
      alive = false;
    };
  }, []);

  return (
    <View style={[styles.root, {backgroundColor: tokens.bg, paddingTop: insets.top, paddingBottom: insets.bottom + keyboard}]}>
      <StatusBar barStyle={light ? 'dark-content' : 'light-content'} />
      {ready ? (
        <TermsGate>
          <EditorShell />
        </TermsGate>
      ) : null}
    </View>
  );
}

const styles = StyleSheet.create({
  root: {flex: 1},
});

export default App;
