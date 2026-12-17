import React, { createContext, useCallback, useContext, useEffect, useMemo, useState } from 'react';
import { useQueryClient } from '@tanstack/react-query';
import {
  getCurrentUserRequest,
  initializeCsrf,
  loginRequest,
  logoutAllRequest,
  logoutRequest,
} from '@/api/auth.api';
import { registerSessionExpiredHandler } from '@/api/client';

const AuthContext = createContext(null);

export function AuthProvider({ children }) {
  const queryClient = useQueryClient();
  const [user, setUser] = useState(null);
  const [status, setStatus] = useState('loading'); // 'loading' | 'authenticated' | 'unauthenticated'
  const [sessionExpired, setSessionExpired] = useState(false);

  const clearAuthState = useCallback(
    (expired = false) => {
      setUser(null);
      setStatus('unauthenticated');
      setSessionExpired(expired);
      queryClient.clear();
    },
    [queryClient]
  );

  useEffect(() => {
    registerSessionExpiredHandler(() => {
      clearAuthState(true);
    });
    return () => registerSessionExpiredHandler(null);
  }, [clearAuthState]);

  const restoreSession = useCallback(async () => {
    try {
      await initializeCsrf();
      const data = await getCurrentUserRequest();
      if (data?.user) {
        setUser(data.user);
        setStatus('authenticated');
        setSessionExpired(false);
      } else {
        clearAuthState(false);
      }
    } catch {
      clearAuthState(false);
    }
  }, [clearAuthState]);

  useEffect(() => {
    restoreSession();
  }, [restoreSession]);

  const login = useCallback(
    async (credentials) => {
      const data = await loginRequest(credentials);
      queryClient.clear();
      setUser(data.user);
      setStatus('authenticated');
      setSessionExpired(false);
      return data.user;
    },
    [queryClient]
  );

  const logout = useCallback(async () => {
    try {
      await logoutRequest();
    } finally {
      clearAuthState(false);
    }
  }, [clearAuthState]);

  const logoutAll = useCallback(async () => {
    try {
      await logoutAllRequest();
    } finally {
      clearAuthState(false);
    }
  }, [clearAuthState]);

  const value = useMemo(
    () => ({
      user,
      status,
      isAuthenticated: status === 'authenticated' && Boolean(user),
      isLoading: status === 'loading',
      sessionExpired,
      login,
      logout,
      logoutAll,
      restoreSession,
      clearAuthState,
    }),
    [user, status, sessionExpired, login, logout, logoutAll, restoreSession, clearAuthState]
  );

  return <AuthContext.Provider value={value}>{children}</AuthContext.Provider>;
}

export function useAuth() {
  const ctx = useContext(AuthContext);
  if (!ctx) {
    throw new Error('useAuth must be used within an AuthProvider');
  }
  return ctx;
}
