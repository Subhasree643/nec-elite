import { NecEliteApiClient, TokenStore } from '@nec-elite/api-client';
import type { AuthTokens } from '@nec-elite/shared-types';

let accessTokenMemory: string | null = null;

const webTokenStore: TokenStore = {
  getAccessToken: () => accessTokenMemory,
  setTokens: (tokens: AuthTokens) => {
    accessTokenMemory = tokens.accessToken;
  },
  clearTokens: () => {
    accessTokenMemory = null;
  },
};

export function setWebAccessToken(token: string | null) {
  accessTokenMemory = token;
}

const API_BASE_URL = import.meta.env.VITE_API_BASE_URL ?? '';

export const apiClient = new NecEliteApiClient({
  baseUrl: API_BASE_URL,
  tokenStore: webTokenStore,
  useCookieRefresh: true,
  onUnauthorized: () => {
    accessTokenMemory = null;
  },
});
