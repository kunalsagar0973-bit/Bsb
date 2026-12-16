import React, { createContext, useCallback, useContext, useEffect, useMemo, useState } from 'react';
import {
  authFetch,
  getActiveAuthBackend,
  getCurrentAuthUser,
  logOut,
  subscribeAuth,
  type AppAuthUser,
  type AuthBackend,
} from '../lib/auth-client';
import type { RbacRole } from '../shared/catalog';

export interface WorkspaceSummary {
  id: string;
  name: string;
  slug: string;
  planId: string;
  monthlyQuota: number;
  status: string;
  region: string;
  billingCurrency: string;
  overagePolicy: string;
  retentionDays: number;
  role: RbacRole;
}

export interface UserProfile {
  id: string;
  email: string;
  fullName: string | null;
  isPlatformAdmin: boolean;
  mfaEnabled: boolean;
  notificationPrefs: {
    securityAlerts: boolean;
    bounceAlerts: boolean;
    billingNotices: boolean;
  };
  createdAt?: string;
}

interface AppContextValue {
  path: string;
  search: string;
  navigate: (to: string, replace?: boolean) => void;
  firebaseUser: AppAuthUser | null;
  authBackend: AuthBackend;
  authLoading: boolean;
  profile: UserProfile | null;
  workspaces: WorkspaceSummary[];
  activeWorkspace: WorkspaceSummary | null;
  setActiveWorkspaceId: (id: string) => void;
  environment: 'test' | 'live';
  setEnvironment: (env: 'test' | 'live') => void;
  profileLoading: boolean;
  profileError: string | null;
  refreshMe: () => Promise<void>;
  signOutUser: () => Promise<void>;
  apiFetch: (input: string, init?: RequestInit) => Promise<Response>;
}

const AppContext = createContext<AppContextValue | null>(null);

const WS_STORAGE_KEY = 'varkyro_active_ws';
const ENV_STORAGE_KEY = 'varkyro_active_env';

export function AppProvider({ children }: { children: React.ReactNode }) {
  const [locationState, setLocationState] = useState(() => ({
    path: window.location.pathname || '/',
    search: window.location.search || '',
  }));
  const [firebaseUser, setFirebaseUser] = useState<AppAuthUser | null>(null);
  const authBackend = getActiveAuthBackend();
  const [authLoading, setAuthLoading] = useState(true);
  const [profile, setProfile] = useState<UserProfile | null>(null);
  const [workspaces, setWorkspaces] = useState<WorkspaceSummary[]>([]);
  const [activeWorkspaceId, setActiveWorkspaceIdState] = useState<string>(() => {
    try {
      return localStorage.getItem(WS_STORAGE_KEY) || '';
    } catch {
      return '';
    }
  });
  const [environment, setEnvironmentState] = useState<'test' | 'live'>(() => {
    try {
      return localStorage.getItem(ENV_STORAGE_KEY) === 'live' ? 'live' : 'test';
    } catch {
      return 'test';
    }
  });
  const [profileLoading, setProfileLoading] = useState(false);
  const [profileError, setProfileError] = useState<string | null>(null);

  useEffect(() => {
    try {
      localStorage.removeItem('varkyro_theme');
    } catch {
      // Ignore storage errors
    }
    const root = document.documentElement;
    root.classList.add('dark');
    root.classList.remove('light');
    root.style.colorScheme = 'dark';
    const themeMeta = document.querySelector('meta[name="theme-color"]');
    if (themeMeta) {
      themeMeta.setAttribute('content', '#050505');
    }
  }, []);

  useEffect(() => {
    const onPopState = () => {
      setLocationState({
        path: window.location.pathname || '/',
        search: window.location.search || '',
      });
    };
    window.addEventListener('popstate', onPopState);
    return () => window.removeEventListener('popstate', onPopState);
  }, []);

  const navigate = useCallback((to: string, replace = false) => {
    if (to.startsWith('http://') || to.startsWith('https://')) {
      window.location.assign(to);
      return;
    }
    const url = new URL(to, window.location.origin);
    const next = `${url.pathname}${url.search}${url.hash}`;
    if (replace) {
      window.history.replaceState({}, '', next);
    } else {
      window.history.pushState({}, '', next);
    }
    setLocationState({ path: url.pathname, search: url.search });
    if (!url.hash) {
      window.scrollTo({ top: 0, behavior: 'auto' });
    }
  }, []);

  const setActiveWorkspaceId = useCallback((id: string) => {
    setActiveWorkspaceIdState(id);
    try {
      localStorage.setItem(WS_STORAGE_KEY, id);
    } catch {
      // Ignore storage quota errors
    }
  }, []);

  const setEnvironment = useCallback((env: 'test' | 'live') => {
    setEnvironmentState(env);
    try {
      localStorage.setItem(ENV_STORAGE_KEY, env);
    } catch {
      // Ignore storage quota errors
    }
  }, []);

  const refreshMe = useCallback(async () => {
    if (!getCurrentAuthUser()) {
      setProfile(null);
      setWorkspaces([]);
      return;
    }
    setProfileLoading(true);
    setProfileError(null);
    try {
      const res = await authFetch('/api/me');
      const data = await res.json();
      if (!res.ok) {
        throw new Error(data?.error || 'Failed to load account profile.');
      }
      setProfile(data.user);
      const wsList: WorkspaceSummary[] = Array.isArray(data.workspaces) ? data.workspaces : [];
      setWorkspaces(wsList);
      setActiveWorkspaceIdState((prev) => {
        if (prev && wsList.some((w) => w.id === prev)) return prev;
        const first = wsList[0]?.id || '';
        try {
          if (first) localStorage.setItem(WS_STORAGE_KEY, first);
        } catch {
          // ignore
        }
        return first;
      });
    } catch (err: unknown) {
      setProfileError(err instanceof Error ? err.message : 'Unable to sync account.');
    } finally {
      setProfileLoading(false);
    }
  }, []);

  useEffect(() => {
    const unsub = subscribeAuth((user, event) => {
      setFirebaseUser(user);
      setAuthLoading(false);
      if (event === 'PASSWORD_RECOVERY') {
        navigate('/auth/reset-password', true);
        return;
      }
      if (user) {
        void refreshMe();
      } else {
        setProfile(null);
        setWorkspaces([]);
        setProfileError(null);
      }
    });
    return () => unsub();
  }, [navigate, refreshMe]);

  const activeWorkspace = useMemo(
    () => workspaces.find((w) => w.id === activeWorkspaceId) ?? workspaces[0] ?? null,
    [workspaces, activeWorkspaceId],
  );

  const apiFetch = useCallback(
    async (input: string, init: RequestInit = {}) => {
      const headers = new Headers(init.headers);
      if (activeWorkspace?.id) {
        headers.set('X-Workspace-Id', activeWorkspace.id);
      }
      return authFetch(input, { ...init, headers });
    },
    [activeWorkspace?.id],
  );

  const signOutUser = useCallback(async () => {
    await logOut();
    setProfile(null);
    setWorkspaces([]);
    navigate('/');
  }, [navigate]);

  const value = useMemo<AppContextValue>(
    () => ({
      path: locationState.path,
      search: locationState.search,
      navigate,
      firebaseUser,
      authBackend,
      authLoading,
      profile,
      workspaces,
      activeWorkspace,
      setActiveWorkspaceId,
      environment,
      setEnvironment,
      profileLoading,
      profileError,
      refreshMe,
      signOutUser,
      apiFetch,
    }),
    [
      locationState,
      navigate,
      firebaseUser,
      authBackend,
      authLoading,
      profile,
      workspaces,
      activeWorkspace,
      setActiveWorkspaceId,
      environment,
      setEnvironment,
      profileLoading,
      profileError,
      refreshMe,
      signOutUser,
      apiFetch,
    ],
  );

  return <AppContext.Provider value={value}>{children}</AppContext.Provider>;
}

export function useApp() {
  const ctx = useContext(AppContext);
  if (!ctx) throw new Error('useApp must be used inside AppProvider');
  return ctx;
}
