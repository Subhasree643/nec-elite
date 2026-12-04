import React, { useEffect } from 'react';
import {
  AppState,
  Platform,
  StyleSheet,
  Text,
  useWindowDimensions,
  View,
  type AppStateStatus,
} from 'react-native';
import { Stack } from 'expo-router';
import { focusManager, QueryClient, QueryClientProvider } from '@tanstack/react-query';
import { MobileAuthProvider } from '../src/context/AuthContext';

const queryClient = new QueryClient({
  defaultOptions: {
    queries: {
      staleTime: 15_000,
      retry: 1,
    },
  },
});

export default function RootLayout() {
  const { width } = useWindowDimensions();

  useEffect(() => {
    const sub = AppState.addEventListener('change', (status: AppStateStatus) => {
      focusManager.setFocused(status === 'active');
    });
    return () => sub.remove();
  }, []);

  const isDesktopWebPreview = Platform.OS === 'web' && width > 540;

  const appTree = (
    <QueryClientProvider client={queryClient}>
      <MobileAuthProvider>
        <Stack screenOptions={{ headerShown: false }} />
      </MobileAuthProvider>
    </QueryClientProvider>
  );

  if (!isDesktopWebPreview) {
    return <View style={styles.nativeFull}>{appTree}</View>;
  }

  return (
    <View style={styles.desktopStage}>
      <Text style={styles.previewLabel}>
        NEC Elite — React Native Mobile App (Android / iOS Preview)
      </Text>
      <View style={styles.phoneFrame}>
        <View style={styles.phoneNotch} />
        <View style={styles.phoneScreen}>{appTree}</View>
      </View>
    </View>
  );
}

const styles = StyleSheet.create({
  nativeFull: {
    flex: 1,
    backgroundColor: '#f4f6fb',
  },
  desktopStage: {
    flex: 1,
    backgroundColor: '#0f172a',
    alignItems: 'center',
    justifyContent: 'center',
    paddingVertical: 16,
    paddingHorizontal: 12,
  },
  previewLabel: {
    color: '#94a3b8',
    fontSize: 12,
    fontWeight: '600',
    marginBottom: 10,
    letterSpacing: 0.4,
  },
  phoneFrame: {
    width: 412,
    maxWidth: '100%',
    flex: 1,
    maxHeight: 840,
    backgroundColor: '#1e293b',
    borderRadius: 34,
    padding: 10,
    borderWidth: 2,
    borderColor: '#334155',
    shadowColor: '#000',
    shadowOpacity: 0.45,
    shadowRadius: 24,
    elevation: 16,
  },
  phoneNotch: {
    width: 96,
    height: 6,
    borderRadius: 99,
    backgroundColor: '#334155',
    alignSelf: 'center',
    marginBottom: 8,
  },
  phoneScreen: {
    flex: 1,
    borderRadius: 24,
    overflow: 'hidden',
    backgroundColor: '#f4f6fb',
  },
});
