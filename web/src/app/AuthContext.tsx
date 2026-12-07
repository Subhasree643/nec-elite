import React, { createContext, useContext, useEffect, useState } from 'react';
import type { AuthUser } from '@nec-elite/shared-types';
import { apiClient, setWebAccessToken } from '../services/api';

interface AuthContextValue {
  user: AuthUser | null;
  loading: boolean;
  login: (email: string, password: string) => Promise<AuthUser>;
  logout: () => Promise<void>;
  markPasswordChanged: () => void;
  updateUserProfileState: (nextUser: AuthUser) => void;
}

const AuthContext = createContext<AuthContextValue | null>(null);

export function AuthProvider({ children }: { children: React.ReactNode }) {
  const [user, setUser] = useState<AuthUser | null>(null);
  const [loading, setLoading] = useState(true);

  useEffect(() => {
    let active = true;
    // Try restoring session via HttpOnly refresh cookie on initial mount
    fetch(`${import.meta.env.VITE_API_BASE_URL ?? ''}/api/v1/auth/refresh`, {
      method: 'POST',
      credentials: 'include',
    })
      .then(async (res) => {
        if (!res.ok) return null;
        const json = (await res.json()) as { data?: { accessToken?: string } };
        if (json.data?.accessToken) {
          setWebAccessToken(json.data.accessToken);
          const me = await apiClient.me();
          return me.data;
        }
        return null;
      })
      .then((restoredUser) => {
        if (active) setUser(restoredUser);
      })
      .catch(() => {
        if (active) setUser(null);
      })
      .finally(() => {
        if (active) setLoading(false);
      });

    return () => {
      active = false;
    };
  }, []);

  const login = async (email: string, password: string) => {
    const res = await apiClient.login(email, password);
    setWebAccessToken(res.data.tokens.accessToken);
    setUser(res.data.user);
    return res.data.user;
  };

  const logout = async () => {
    await apiClient.logout();
    setWebAccessToken(null);
    setUser(null);
  };

  const markPasswordChanged = () => {
    setUser((prev) => (prev ? { ...prev, mustChangePassword: false } : prev));
  };

  const updateUserProfileState = (nextUser: AuthUser) => {
    setUser(nextUser);
  };

  return (
    <AuthContext.Provider
      value={{ user, loading, login, logout, markPasswordChanged, updateUserProfileState }}
    >
      {children}
    </AuthContext.Provider>
  );
}

export function useAuth() {
  const ctx = useContext(AuthContext);
  if (!ctx) throw new Error('useAuth must be used inside AuthProvider');
  return ctx;
}
