import {
  createContext,
  useCallback,
  useContext,
  useEffect,
  useMemo,
  useState,
  type ReactNode,
} from 'react';
import { useNavigate } from 'react-router-dom';
import {
  apiRequest,
  refreshAccessToken,
  setAccessToken,
  setSessionTerminalListener,
} from '../api/client';
import type { AuthTokensResponse, Role, UserDto } from '../api/types';

export function homePathForRole(role: Role): string {
  switch (role) {
    case 'ADMIN':
      return '/admin';
    case 'MANAGER':
      return '/manager';
    case 'TEACHER':
      return '/teacher';
    case 'STUDENT':
      return '/student';
  }
}

interface AuthContextValue {
  user: UserDto | null;
  isBootstrapping: boolean;
  login: (loginId: string, password: string) => Promise<UserDto>;
  logout: () => Promise<void>;
  setUser: (user: UserDto | null) => void;
}

const AuthContext = createContext<AuthContextValue | null>(null);

export function AuthProvider({ children }: { children: ReactNode }) {
  const [user, setUser] = useState<UserDto | null>(null);
  const [isBootstrapping, setIsBootstrapping] = useState(true);
  const navigate = useNavigate();

  useEffect(() => {
    setSessionTerminalListener((reason) => {
      setUser(null);
      if (reason === 'SESSION_REPLACED') {
        navigate('/signed-in-elsewhere', { replace: true });
      } else {
        navigate('/session-expired', { replace: true });
      }
    });
    return () => setSessionTerminalListener(null);
  }, [navigate]);

  useEffect(() => {
    let active = true;
    (async () => {
      try {
        const refreshed = await refreshAccessToken();
        if (active && refreshed) {
          setUser(refreshed.user);
        }
      } finally {
        if (active) setIsBootstrapping(false);
      }
    })();
    return () => {
      active = false;
    };
  }, []);

  const login = useCallback(async (loginId: string, password: string): Promise<UserDto> => {
    const { data } = await apiRequest<AuthTokensResponse>('/auth/login', {
      method: 'POST',
      body: { loginId, password },
      skipAuthRefresh: true,
    });
    setAccessToken(data.accessToken);
    setUser(data.user);
    return data.user;
  }, []);

  const logout = useCallback(async (): Promise<void> => {
    try {
      await apiRequest('/auth/logout', { method: 'POST', skipAuthRefresh: true });
    } catch {
      /* session may already be invalid */
    } finally {
      setAccessToken(null);
      setUser(null);
    }
  }, []);

  const value = useMemo(
    () => ({ user, isBootstrapping, login, logout, setUser }),
    [user, isBootstrapping, login, logout],
  );

  return <AuthContext.Provider value={value}>{children}</AuthContext.Provider>;
}

export function useAuth(): AuthContextValue {
  const ctx = useContext(AuthContext);
  if (!ctx) throw new Error('useAuth must be used inside <AuthProvider>');
  return ctx;
}
