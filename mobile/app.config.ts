import type { ExpoConfig } from 'expo/config';

const config: ExpoConfig = {
  name: 'NEC Elite Training',
  slug: 'nec-elite-training',
  scheme: 'necelite',
  version: '1.0.0',
  orientation: 'portrait',
  userInterfaceStyle: 'light',
  web: {
    bundler: 'metro',
  },
  plugins: ['expo-router', 'expo-secure-store'],
  extra: {
    apiBaseUrl: process.env.EXPO_PUBLIC_API_BASE_URL ?? 'http://10.0.2.2:4100',
  },
};

export default config;
