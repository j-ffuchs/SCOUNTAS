import React, { createContext, useCallback, useContext, useEffect, useMemo, useRef, useState } from 'react';
import axios from 'axios';

const AuthContext = createContext(null);

export function AuthProvider({ children }) {
  const [status, setStatus] = useState('checking');
  const [user, setUser] = useState(null);
  const [avisoVinculo, setAvisoVinculo] = useState('');
  const pendingRefresh = useRef(null);

  const refresh = useCallback(async ({ background = false } = {}) => {
    if (pendingRefresh.current) return;
    const controller = new AbortController();
    pendingRefresh.current = controller;
    try {
      const { data } = await axios.get('/api/auth/me', { signal: controller.signal });
      if (controller.signal.aborted) return;
      setUser(data.user);
      setAvisoVinculo('');
      setStatus('authenticated');
    } catch (err) {
      if (controller.signal.aborted || (background && err.response?.status !== 401)) return;
      setAvisoVinculo(err.response?.data?.codigo === 'SEM_VINCULO' ? err.response.data.message : '');
      setUser(null);
      setStatus('anonymous');
    } finally {
      if (pendingRefresh.current === controller) pendingRefresh.current = null;
    }
  }, []);

  const cancelRefresh = useCallback(() => {
    pendingRefresh.current?.abort();
    pendingRefresh.current = null;
  }, []);

  useEffect(() => {
    refresh();
    return cancelRefresh;
  }, [refresh, cancelRefresh]);

  useEffect(() => {
    if (status !== 'authenticated') return undefined;
    const update = () => {
      if (document.visibilityState !== 'hidden') refresh({ background: true });
    };
    const timer = window.setInterval(update, 30000);
    window.addEventListener('focus', update);
    document.addEventListener('visibilitychange', update);
    return () => {
      window.clearInterval(timer);
      window.removeEventListener('focus', update);
      document.removeEventListener('visibilitychange', update);
    };
  }, [status, refresh]);

  const login = useCallback(async (inscricao, senha) => {
    const { data } = await axios.post('/api/auth/login', { inscricao, senha });
    if (data.needsPassword) return data;
    cancelRefresh();
    setUser(data.user);
    setAvisoVinculo('');
    setStatus('authenticated');
    return data;
  }, [cancelRefresh]);

  const definirSenha = useCallback(async (inscricao, senha) => {
    const { data } = await axios.post('/api/auth/definir-senha', { inscricao, senha });
    cancelRefresh();
    setUser(data.user);
    setAvisoVinculo('');
    setStatus('authenticated');
    return data.user;
  }, [cancelRefresh]);

  const logout = useCallback(async () => {
    await axios.post('/api/auth/logout');
    cancelRefresh();
    setUser(null);
    setStatus('anonymous');
  }, [cancelRefresh]);

  const value = useMemo(
    () => ({ status, user, avisoVinculo, login, definirSenha, logout, refresh }),
    [status, user, avisoVinculo, login, definirSenha, logout, refresh]
  );

  return <AuthContext.Provider value={value}>{children}</AuthContext.Provider>;
}

export function useAuth() {
  const context = useContext(AuthContext);
  if (!context) throw new Error('useAuth deve ser usado dentro de AuthProvider');
  return context;
}

export function isStaff(user) {
  return !!user && user.perfil !== 'RESPONSAVEL';
}
