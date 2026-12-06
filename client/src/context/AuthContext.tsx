import React, { createContext, useCallback, useContext, useState } from 'react';
import type { PresenceStatus, UserRole } from '@nexora/shared';
import { apiRequest, refreshAccessToken, setAccessToken } from '../services/api';

export interface AuthUser {
  id: string;
  email: string;
  role: UserRole;
  status: string;
  emailVerified: boolean;
  createdAt: string;
  profile: {
    id: string;
    displayName: string;
    avatarUrl: string | null;
    title: string | null;
    bio: string | null;
    timezone: string;
    presenceStatus: PresenceStatus;
    customStatus: string | null;
  } | null;
  preferences: {
    theme: string;
    reducedMotion: boolean;
    captionLanguage: string;
    translationLanguage: string;
    lowBandwidthDefault: boolean;
    onboardingCompleted: boolean;
    notificationPrefsJson?: {
      themePreset?: string;
    };
  } | null;
}

interface AuthContextValue {
  user: AuthUser | null;
  sessionId: string | null;
  isAuthenticated: boolean;
  bootstrapSession: () => Promise<AuthUser | null>;
  login: (email: string, password: string) => Promise<AuthUser>;
  register: (input: {
    email: string;
    password: string;
    displayName: string;
    title?: string;
  }) => Promise<{ user: AuthUser; devVerificationToken?: string }>;
  logout: () => Promise<void>;
  refreshUser: () => Promise<void>;
  setUser: React.Dispatch<React.SetStateAction<AuthUser | null>>;
}

const AuthContext = createContext<AuthContextValue | null>(null);

export const useAuth = () => {
  const ctx = useContext(AuthContext);
  if (!ctx) throw new Error('useAuth must be used within AuthProvider');
  return ctx;
};

export const AuthProvider: React.FC<{ children: React.ReactNode }> = ({ children }) => {
  const [user, setUser] = useState<AuthUser | null>(null);
  const [sessionId, setSessionId] = useState<string | null>(null);

  const bootstrapSession = useCallback(async (): Promise<AuthUser | null> => {
    const token = await refreshAccessToken();
    if (!token) {
      setUser(null);
      setSessionId(null);
      return null;
    }
    try {
      const data = await apiRequest<{ user: AuthUser; sessionId: string }>('/auth/me');
      setUser(data.user);
      setSessionId(data.sessionId);
      return data.user;
    } catch {
      setAccessToken(null);
      setUser(null);
      setSessionId(null);
      return null;
    }
  }, []);

  const login = useCallback(async (email: string, password: string) => {
    const data = await apiRequest<{ user: AuthUser; accessToken: string; sessionId: string }>(
      '/auth/login',
      {
        method: 'POST',
        skipAuthRefresh: true,
        body: JSON.stringify({ email, password }),
      }
    );
    setAccessToken(data.accessToken);
    setUser(data.user);
    setSessionId(data.sessionId);
    return data.user;
  }, []);

  const register = useCallback(
    async (input: { email: string; password: string; displayName: string; title?: string }) => {
      const data = await apiRequest<{
        user: AuthUser;
        accessToken: string;
        sessionId: string;
        devVerificationToken?: string;
      }>('/auth/register', {
        method: 'POST',
        skipAuthRefresh: true,
        body: JSON.stringify(input),
      });
      setAccessToken(data.accessToken);
      setUser(data.user);
      setSessionId(data.sessionId);
      return { user: data.user, devVerificationToken: data.devVerificationToken };
    },
    []
  );

  const logout = useCallback(async () => {
    try {
      await apiRequest('/auth/logout', { method: 'POST' });
    } finally {
      setAccessToken(null);
      setUser(null);
      setSessionId(null);
    }
  }, []);

  const refreshUser = useCallback(async () => {
    const data = await apiRequest<{ user: AuthUser; sessionId: string }>('/auth/me');
    setUser(data.user);
    setSessionId(data.sessionId);
  }, []);

  return (
    <AuthContext.Provider
      value={{
        user,
        sessionId,
        isAuthenticated: Boolean(user),
        bootstrapSession,
        login,
        register,
        logout,
        refreshUser,
        setUser,
      }}
    >
      {children}
    </AuthContext.Provider>
  );
};
