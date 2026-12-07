import React, { createContext, useContext, useEffect, useState } from 'react';
import type { AuthUser } from '@nec-elite/shared-types';
import { mobileApiClient, mobileTokenStore } from '../services/api';

interface MobileAuthContextValue {
  user: AuthUser | null;
  loading: boolean;
  login: (email: string, password: string) => Promise<AuthUser>;
  logout: () => Promise<void>;
  markPasswordChanged: () => void;
  updateUserProfileState: (nextUser: AuthUser) => void;
}

const MobileAuthContext = createContext<MobileAuthContextValue | null>(null);

export function MobileAuthProvider({ children }: { children: React.ReactNode }) {
  const [user, setUser] = useState<AuthUser | null>(null);
  const [loading, setLoading] = useState(true);

  useEffect(() => {
    let active = true;
    (async () => {
      try {
        const token = await mobileTokenStore.getAccessToken();
        if (token) {
          const me = await mobileApiClient.me();
          if (active) setUser(me.data);
        }
      } catch {
        if (active) setUser(null);
      } finally {
        if (active) setLoading(false);
      }
    })();
    return () => {
      active = false;
    };
  }, []);

  const login = async (email: string, password: string) => {
    const res = await mobileApiClient.login(email, password);
    await mobileTokenStore.setTokens(res.data.tokens);
    setUser(res.data.user);
    return res.data.user;
  };

  const logout = async () => {
    await mobileApiClient.logout();
    setUser(null);
  };

  const markPasswordChanged = () => {
    setUser((prev) => (prev ? { ...prev, mustChangePassword: false } : prev));
  };

  const updateUserProfileState = (nextUser: AuthUser) => {
    setUser(nextUser);
  };

  return (
    <MobileAuthContext.Provider
      value={{ user, loading, login, logout, markPasswordChanged, updateUserProfileState }}
    >
      {children}
    </MobileAuthContext.Provider>
  );
}

export function useMobileAuth() {
  const ctx = useContext(MobileAuthContext);
  if (!ctx) throw new Error('useMobileAuth must be used inside MobileAuthProvider');
  return ctx;
}
