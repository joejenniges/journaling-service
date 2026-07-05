import { createContext, useContext, useState, useEffect, useCallback, type ReactNode } from "react";
import type { UserInfo } from "./types";
import { api } from "./api";

interface AuthState {
  token: string | null;
  user: UserInfo | null;
  loading: boolean;
  login: (googleToken: string) => void;
  logout: () => void;
}

const AuthContext = createContext<AuthState>({
  token: null,
  user: null,
  loading: true,
  login: () => {},
  logout: () => {},
});

const TOKEN_KEY = "journaling_token";

interface SessionResponse {
  token: string;
  expiresAt: string;
  user: UserInfo;
}

export function AuthProvider({ children }: { children: ReactNode }) {
  const [token, setToken] = useState<string | null>(() => localStorage.getItem(TOKEN_KEY));
  const [user, setUser] = useState<UserInfo | null>(null);
  const [loading, setLoading] = useState(true);

  const logout = useCallback(() => {
    localStorage.removeItem(TOKEN_KEY);
    setToken(null);
    setUser(null);
  }, []);

  // Exchange a Google token for a 7-day session token, then store it.
  const login = useCallback((googleToken: string) => {
    setLoading(true);
    api<SessionResponse>("/api/v1/auth/session", {
      method: "POST",
      token: googleToken,
    })
      .then((session) => {
        localStorage.setItem(TOKEN_KEY, session.token);
        setToken(session.token);
        setUser(session.user);
        setLoading(false);
      })
      .catch(() => {
        // Session exchange failed -- clear any stale state
        localStorage.removeItem(TOKEN_KEY);
        setToken(null);
        setUser(null);
        setLoading(false);
      });
  }, []);

  // On mount (or token change from storage), fetch user info to validate
  useEffect(() => {
    if (!token) {
      setLoading(false);
      setUser(null);
      return;
    }

    let cancelled = false;
    setLoading(true);

    api<UserInfo>("/api/v1/me", { token })
      .then((data) => {
        if (!cancelled) setUser(data);
      })
      .catch(() => {
        if (!cancelled) logout();
      })
      .finally(() => {
        if (!cancelled) setLoading(false);
      });

    return () => { cancelled = true; };
  }, [token, logout]);

  return (
    <AuthContext.Provider value={{ token, user, loading, login, logout }}>
      {children}
    </AuthContext.Provider>
  );
}

export function useAuth() {
  return useContext(AuthContext);
}
