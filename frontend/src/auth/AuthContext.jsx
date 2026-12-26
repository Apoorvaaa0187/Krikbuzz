import { createContext, useContext, useEffect, useMemo, useState } from 'react';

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
  const response = await fetch(path, {
    ...options,
    headers: { 'content-type': 'application/json', ...options.headers },
  });
  const data = await response.json().catch(() => ({}));
  if (!response.ok) throw new Error(data.message || 'The request failed. Please try again.');
  return data;
}

export function AuthProvider({ children }) {
  const [token, setToken] = useState(readStoredToken);
  const [user, setUser] = useState(null);
  const [isReady, setIsReady] = useState(false);

  useEffect(() => {
    if (!token) {
      setIsReady(true);
      return;
    }
    requestJson('/api/auth/me', { headers: { authorization: `Bearer ${token}` } })
      .then((data) => setUser(data.user))
      .catch(() => {
        localStorage.removeItem(STORAGE_KEY);
        setToken(null);
        setUser(null);
      })
      .finally(() => setIsReady(true));
  }, [token]);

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
  }

  const value = useMemo(() => ({ user, token, isReady, signup, login, logout }), [user, token, isReady]);
  return <AuthContext.Provider value={value}>{children}</AuthContext.Provider>;
}

export function useAuth() {
  const context = useContext(AuthContext);
  if (!context) throw new Error('useAuth must be used inside AuthProvider.');
  return context;
}
