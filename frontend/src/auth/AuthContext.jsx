import { createContext, useContext, useEffect, useMemo, useState } from 'react';
import { apiUrl } from '../api.js';
import { shouldClearStoredSession } from './authSession.js';

const AuthContext = createContext(null);
const STORAGE_KEY = 'krikbuzz-auth';

function readStoredToken() {
  try {
    return JSON.parse(localStorage.getItem(STORAGE_KEY) || 'null')?.token || null;
  } catch {
    localStorage.removeItem(STORAGE_KEY);
    return null;
  }
}

async function requestJson(path, options = {}) {
  const response = await fetch(apiUrl(path), {
    ...options,
    headers: { 'content-type': 'application/json', ...options.headers },
  });
  const data = await response.json().catch(() => ({}));
  if (!response.ok) {
    const error = new Error(data.message || 'The request failed. Please try again.');
    error.status = response.status;
    throw error;
  }
  return data;
}

export function AuthProvider({ children }) {
  const [token, setToken] = useState(readStoredToken);
  const [user, setUser] = useState(null);
  const [isReady, setIsReady] = useState(false);
  const [authError, setAuthError] = useState('');
  const [authCheckVersion, setAuthCheckVersion] = useState(0);

  useEffect(() => {
    if (!token) {
      setUser(null);
      setAuthError('');
      setIsReady(true);
      return;
    }
    let isCurrentCheck = true;
    setIsReady(false);
    setAuthError('');
    requestJson('/api/auth/me', { headers: { authorization: `Bearer ${token}` } })
      .then((data) => {
        if (isCurrentCheck) setUser(data.user);
      })
      .catch((error) => {
        if (!isCurrentCheck) return;
        setUser(null);
        if (shouldClearStoredSession(error)) {
          localStorage.removeItem(STORAGE_KEY);
          setToken(null);
        } else {
          setAuthError('We could not verify your account right now. Check the connection and try again.');
        }
      })
      .finally(() => { if (isCurrentCheck) setIsReady(true); });
    return () => { isCurrentCheck = false; };
  }, [token, authCheckVersion]);

  async function authenticate(path, credentials) {
    const data = await requestJson(path, { method: 'POST', body: JSON.stringify(credentials) });
    localStorage.setItem(STORAGE_KEY, JSON.stringify({ token: data.token }));
    setToken(data.token);
    setUser(data.user);
    return data.user;
  }

  function signup(credentials) { return authenticate('/api/auth/signup', credentials); }
  function login(credentials) { return authenticate('/api/auth/login', credentials); }
  function logout() {
    localStorage.removeItem(STORAGE_KEY);
    setToken(null);
    setUser(null);
    setAuthError('');
  }

  function retryAuthCheck() { setAuthCheckVersion((version) => version + 1); }

  const value = useMemo(() => ({ user, token, isReady, authError, retryAuthCheck, signup, login, logout }), [user, token, isReady, authError]);
  return <AuthContext.Provider value={value}>{children}</AuthContext.Provider>;
}

export function useAuth() {
  const context = useContext(AuthContext);
  if (!context) throw new Error('useAuth must be used inside AuthProvider.');
  return context;
}
