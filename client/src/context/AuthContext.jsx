import React, { createContext, useCallback, useContext, useEffect, useState } from 'react';
import { api, getAuthToken } from '../services/api.js';
import {
  clearAllSessions,
  clearUnauthorizedSession,
  getActiveUser,
  rememberRoomSession,
  saveActiveSession,
  switchToNewPlayerInThisTab
} from '../services/session.js';

const AuthContext = createContext(null);

export const useAuth = () => useContext(AuthContext);

export function isPlaceholderGuestName(name) {
  return !name || /^Player-[0-9A-F]{4}$/i.test(String(name).trim());
}

export function AuthProvider({ children }) {
  const [user, setUser] = useState(() => getActiveUser());
  const [toasts, setToasts] = useState([]);

  const notify = useCallback((message, tone = 'info') => {
    if (!message) return;
    const id = `${Date.now()}-${Math.random().toString(36).slice(2, 7)}`;
    setToasts((prev) => [...prev.slice(-3), { id, message, tone }]);
    setTimeout(() => {
      setToasts((prev) => prev.filter((t) => t.id !== id));
    }, 4500);
  }, []);

  const persistSession = useCallback((token, nextUser, roomMeta = {}) => {
    saveActiveSession(token, nextUser, roomMeta);
    setUser(nextUser);
  }, []);

  useEffect(() => {
    const token = getAuthToken();
    if (!token) return;
    api
      .get('/auth/me')
      .then(({ data }) => {
        saveActiveSession(token, data.user);
        setUser(data.user);
      })
      .catch((err) => {
        if (err?.response?.status === 401) {
          clearUnauthorizedSession({ rejectedToken: token });
          setUser(null);
        }
      });
  }, []);

  const ensureGuestSession = useCallback(
    async ({ name = '', role = 'spectator', forceNew = false } = {}) => {
      const cleanName = (name || '').trim();
      const existingToken = getAuthToken();
      if (existingToken && !forceNew && user) {
        if (role === 'organizer' && user.role !== 'organizer') {
          // Create an organizer session when hosting a room
        } else {
          if (cleanName && cleanName !== user.name) {
            const { data } = await api.patch('/auth/me', { name: cleanName });
            persistSession(existingToken, data.user);
            return data.user;
          }
          return user;
        }
      }

      if (!cleanName) {
        throw new Error('Please enter your name before joining');
      }

      const { data } = await api.post('/auth/guest', { name: cleanName, role });
      persistSession(data.token, data.user);
      return data.user;
    },
    [user, persistSession]
  );

  const login = async (email, password) => {
    const { data } = await api.post('/auth/login', { email, password });
    persistSession(data.token, data.user);
    return data.user;
  };

  const register = async (form) => {
    const { data } = await api.post('/auth/register', form);
    persistSession(data.token, data.user);
    return data.user;
  };

  const updateProfile = async (patch) => {
    const { data } = await api.patch('/auth/me', patch);
    const token = getAuthToken();
    if (token) saveActiveSession(token, data.user);
    setUser(data.user);
    return data.user;
  };

  const applyAuthenticatedSession = useCallback((token, nextUser, roomMeta = {}) => {
    persistSession(token, nextUser, roomMeta);
    return nextUser;
  }, [persistSession]);

  const switchTabPlayer = useCallback(() => {
    switchToNewPlayerInThisTab();
    setUser(null);
  }, []);

  const logout = useCallback(() => {
    clearAllSessions();
    setUser(null);
  }, []);

  return (
    <AuthContext.Provider
      value={{
        user,
        login,
        register,
        ensureGuestSession,
        applyAuthenticatedSession,
        rememberRoom: rememberRoomSession,
        switchTabPlayer,
        updateProfile,
        logout,
        notify
      }}
    >
      {children}
      <div className="fixed bottom-4 right-4 z-50 flex flex-col gap-2 max-w-sm w-full pointer-events-none px-4 sm:px-0">
        {toasts.map((t) => {
          const palette =
            t.tone === 'error'
              ? 'border-red-500/50 bg-red-950/95 text-red-100'
              : t.tone === 'gold'
                ? 'border-amber-400/50 bg-amber-950/95 text-amber-100'
                : 'border-emerald-500/40 bg-slate-900/95 text-emerald-100';
          return (
            <div
              key={t.id}
              className={`pointer-events-auto flex items-center justify-between gap-3 rounded-lg border px-4 py-3 text-xs shadow-2xl backdrop-blur ${palette}`}
            >
              <span>{t.message}</span>
              <button
                type="button"
                className="text-slate-400 hover:text-white"
                onClick={() => setToasts((prev) => prev.filter((x) => x.id !== t.id))}
              >
                ×
              </button>
            </div>
          );
        })}
      </div>
    </AuthContext.Provider>
  );
}
