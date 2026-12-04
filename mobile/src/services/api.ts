import Constants from 'expo-constants';
import * as SecureStore from 'expo-secure-store';
import { Platform } from 'react-native';
import { NecEliteApiClient, TokenStore } from '@nec-elite/api-client';
import type { AuthTokens } from '@nec-elite/shared-types';

const ACCESS_KEY = 'nec_elite_access_token';
const REFRESH_KEY = 'nec_elite_refresh_token';

const memoryFallback = new Map<string, string>();

async function writeSecure(key: string, value: string) {
  if (Platform.OS === 'web') {
    if (typeof window !== 'undefined' && window.localStorage) {
      window.localStorage.setItem(key, value);
    } else {
      memoryFallback.set(key, value);
    }
    return;
  }
  await SecureStore.setItemAsync(key, value);
}

async function readSecure(key: string): Promise<string | null> {
  if (Platform.OS === 'web') {
    if (typeof window !== 'undefined' && window.localStorage) {
      return window.localStorage.getItem(key);
    }
    return memoryFallback.get(key) ?? null;
  }
  return SecureStore.getItemAsync(key);
}

async function deleteSecure(key: string) {
  if (Platform.OS === 'web') {
    if (typeof window !== 'undefined' && window.localStorage) {
      window.localStorage.removeItem(key);
    } else {
      memoryFallback.delete(key);
    }
    return;
  }
  await SecureStore.deleteItemAsync(key);
}

const mobileTokenStore: TokenStore = {
  getAccessToken: () => readSecure(ACCESS_KEY),
  getRefreshToken: () => readSecure(REFRESH_KEY),
  setTokens: async (tokens: AuthTokens) => {
    await writeSecure(ACCESS_KEY, tokens.accessToken);
    if (tokens.refreshToken) {
      await writeSecure(REFRESH_KEY, tokens.refreshToken);
    }
  },
  clearTokens: async () => {
    await deleteSecure(ACCESS_KEY);
    await deleteSecure(REFRESH_KEY);
  },
};

const apiBaseUrl =
  Platform.OS === 'web'
    ? (process.env.EXPO_PUBLIC_API_BASE_URL ?? 'http://localhost:4100')
    : ((Constants.expoConfig?.extra?.apiBaseUrl as string | undefined) ?? 'http://localhost:4100');

export const mobileApiClient = new NecEliteApiClient({
  baseUrl: apiBaseUrl,
  tokenStore: mobileTokenStore,
  useCookieRefresh: false,
});

export { mobileTokenStore };
