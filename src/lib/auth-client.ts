import { confirmPasswordReset, onAuthStateChanged, type User as FirebaseUser } from 'firebase/auth';
import type { User as SupabaseUser } from '@supabase/supabase-js';
import {
  auth as firebaseAuth,
  logOut as firebaseLogOut,
  resendEmailVerification as firebaseResendVerification,
  signInWithGitHub as firebaseSignInGitHub,
  signInWithGoogle as firebaseSignInGoogle,
} from './firebase';
import { fetchJsonWithTimeout } from './http';
import { getSupabaseClient, isSupabaseClientConfigured } from './supabase';

export type AuthBackend = 'supabase' | 'firebase' | 'local';

export interface AppAuthUser {
  uid: string;
  email: string | null;
  displayName: string | null;
  emailVerified: boolean;
  providerIds: string[];
  providerData: Array<{ providerId: string }>;
  authBackend: AuthBackend;
}

export function getActiveAuthBackend(): AuthBackend {
  return isSupabaseClientConfigured() ? 'supabase' : 'firebase';
}

function mapFirebaseUser(user: FirebaseUser | null): AppAuthUser | null {
  if (!user) return null;
  const providerIds = user.providerData.map((p) => p.providerId).filter(Boolean);
  return {
    uid: user.uid,
    email: user.email,
    displayName: user.displayName,
    emailVerified: Boolean(user.emailVerified),
    providerIds,
    providerData: providerIds.map((providerId) => ({ providerId })),
    authBackend: 'firebase',
  };
}

function mapSupabaseUser(user: SupabaseUser | null): AppAuthUser | null {
  if (!user) return null;
  const rawProviders = Array.isArray(user.app_metadata?.['providers'])
    ? (user.app_metadata['providers'] as string[])
    : user.app_metadata?.['provider']
    ? [String(user.app_metadata['provider'])]
    : ['email'];
  const providerIds = rawProviders.map((p) => (p === 'email' ? 'password' : p));
  const fullName =
    typeof user.user_metadata?.['full_name'] === 'string'
      ? user.user_metadata['full_name']
      : typeof user.user_metadata?.['name'] === 'string'
      ? user.user_metadata['name']
      : null;
  return {
    uid: `sb:${user.id}`,
    email: user.email ?? null,
    displayName: fullName,
    emailVerified: Boolean(user.email_confirmed_at || user.confirmed_at),
    providerIds,
    providerData: providerIds.map((providerId) => ({ providerId })),
    authBackend: 'supabase',
  };
}

type AuthListener = (user: AppAuthUser | null, event?: string) => void;

const listeners = new Set<AuthListener>();
let latestUser: AppAuthUser | null = null;
// Held strictly in JS memory (never persisted to localStorage/sessionStorage).
// Reload persistence is provided by the server-issued HttpOnly vrk_session cookie.
let localSessionToken: string | null = null;
let localCookieSessionActive = false;

function emitAuth(user: AppAuthUser | null, event?: string): void {
  latestUser = user;
  for (const listener of listeners) {
    listener(user, event);
  }
}

export function getCurrentAuthUser(): AppAuthUser | null {
  return latestUser;
}

async function restoreLocalSession(): Promise<AppAuthUser | null> {
  const res = await fetchJsonWithTimeout<{ user: AppAuthUser | null }>(
    '/api/auth/session',
    { method: 'GET', credentials: 'same-origin' },
    6_000,
  );
  if (res.ok && res.data?.user) {
    localCookieSessionActive = true;
    return res.data.user;
  }
  localCookieSessionActive = false;
  return null;
}

export function subscribeAuth(callback: AuthListener): () => void {
  const sb = getSupabaseClient();
  if (sb) {
    let active = true;
    listeners.add(callback);
    void sb.auth.getSession().then(({ data }) => {
      if (!active) return;
      latestUser = mapSupabaseUser(data.session?.user ?? null);
      callback(latestUser, 'INITIAL_SESSION');
    });
    const { data: sub } = sb.auth.onAuthStateChange((event, session) => {
      if (!active) return;
      latestUser = mapSupabaseUser(session?.user ?? null);
      callback(latestUser, event);
    });
    return () => {
      active = false;
      listeners.delete(callback);
      sub.subscription.unsubscribe();
    };
  }

  let active = true;
  let localChecked = false;
  let firebaseChecked = !firebaseAuth;
  let firebaseUser: AppAuthUser | null = null;
  let localUser: AppAuthUser | null = latestUser?.authBackend === 'local' ? latestUser : null;
  listeners.add(callback);

  const flushInitial = (event: string) => {
    if (!active) return;
    if (localUser) {
      latestUser = localUser;
      callback(localUser, event);
      return;
    }
    if (firebaseUser) {
      latestUser = firebaseUser;
      callback(firebaseUser, event);
      return;
    }
    if (localChecked && firebaseChecked) {
      latestUser = null;
      callback(null, event);
    }
  };

  if (localUser) {
    localChecked = true;
    queueMicrotask(() => flushInitial('LOCAL_SESSION'));
  } else {
    void restoreLocalSession().then((restored) => {
      localChecked = true;
      localUser = restored;
      flushInitial('LOCAL_SESSION');
    });
  }

  let unsubFirebase: (() => void) | null = null;
  if (firebaseAuth) {
    unsubFirebase = onAuthStateChanged(firebaseAuth, (user) => {
      firebaseChecked = true;
      firebaseUser = mapFirebaseUser(user);
      if (firebaseUser) {
        localSessionToken = null;
        localCookieSessionActive = false;
        localUser = null;
      }
      flushInitial('FIREBASE_STATE');
    });
  }

  return () => {
    active = false;
    listeners.delete(callback);
    unsubFirebase?.();
  };
}

export async function signInWithGoogle(): Promise<{ redirected?: boolean }> {
  const sb = getSupabaseClient();
  if (sb) {
    const { error } = await sb.auth.signInWithOAuth({
      provider: 'google',
      options: { redirectTo: `${window.location.origin}/auth/callback` },
    });
    if (error) throw error;
    return { redirected: true };
  }
  await firebaseSignInGoogle();
  return {};
}

export async function signInWithGitHub(): Promise<{ redirected?: boolean }> {
  const sb = getSupabaseClient();
  if (sb) {
    const { error } = await sb.auth.signInWithOAuth({
      provider: 'github',
      options: { redirectTo: `${window.location.origin}/auth/callback` },
    });
    if (error) throw error;
    return { redirected: true };
  }
  await firebaseSignInGitHub();
  return {};
}

function makeAuthError(message: string, code?: string): Error {
  return Object.assign(new Error(message), code ? { code } : {});
}

export async function signInEmail(email: string, password: string): Promise<void> {
  const sb = getSupabaseClient();
  if (sb) {
    const { error } = await sb.auth.signInWithPassword({ email, password });
    if (error) throw error;
    return;
  }

  const res = await fetchJsonWithTimeout<{ user?: AppAuthUser; token?: string; error?: string; code?: string }>(
    '/api/auth/login',
    {
      method: 'POST',
      credentials: 'same-origin',
      headers: {
        'Content-Type': 'application/json',
        'X-Requested-With': 'XMLHttpRequest',
      },
      body: JSON.stringify({ email: email.trim(), password }),
    },
    10_000,
  );

  if (!res.ok || !res.data?.user || !res.data?.token) {
    throw makeAuthError(
      res.data?.error || res.error || 'Email or password is incorrect.',
      res.data?.code || (res.status === 0 ? 'auth/network-request-failed' : undefined),
    );
  }

  localSessionToken = res.data.token;
  localCookieSessionActive = true;
  emitAuth(res.data.user, 'SIGNED_IN');
}

export async function signUpEmail(
  email: string,
  password: string,
  fullName: string,
): Promise<{ verificationSent: boolean; requiresEmailConfirmation: boolean }> {
  const sb = getSupabaseClient();
  if (sb) {
    const { data, error } = await sb.auth.signUp({
      email,
      password,
      options: {
        data: { full_name: fullName.trim() },
        emailRedirectTo: `${window.location.origin}/auth/callback`,
      },
    });
    if (error) throw error;
    const requiresEmailConfirmation = Boolean(data.user && !data.session);
    return { verificationSent: true, requiresEmailConfirmation };
  }

  const res = await fetchJsonWithTimeout<{ user?: AppAuthUser; token?: string; error?: string; code?: string }>(
    '/api/auth/register',
    {
      method: 'POST',
      credentials: 'same-origin',
      headers: {
        'Content-Type': 'application/json',
        'X-Requested-With': 'XMLHttpRequest',
      },
      body: JSON.stringify({
        fullName: fullName.trim(),
        email: email.trim(),
        password,
      }),
    },
    10_000,
  );

  if (!res.ok || !res.data?.user || !res.data?.token) {
    throw makeAuthError(
      res.data?.error || res.error || 'Could not create your account right now.',
      res.data?.code || (res.status === 0 ? 'auth/network-request-failed' : undefined),
    );
  }

  localSessionToken = res.data.token;
  localCookieSessionActive = true;
  emitAuth(res.data.user, 'SIGNED_IN');
  return { verificationSent: false, requiresEmailConfirmation: false };
}

export async function requestPasswordReset(email: string): Promise<{ message?: string }> {
  const sb = getSupabaseClient();
  if (sb) {
    const { error } = await sb.auth.resetPasswordForEmail(email, {
      redirectTo: `${window.location.origin}/auth/reset-password`,
    });
    if (error) throw error;
    return {};
  }

  const res = await fetchJsonWithTimeout<{ message?: string; error?: string; code?: string }>(
    '/api/auth/forgot-password',
    {
      method: 'POST',
      credentials: 'same-origin',
      headers: {
        'Content-Type': 'application/json',
        'X-Requested-With': 'XMLHttpRequest',
      },
      body: JSON.stringify({ email: email.trim() }),
    },
    10_000,
  );

  if (!res.ok) {
    throw makeAuthError(
      res.data?.error || res.error || 'Unable to process password reset right now.',
      res.data?.code,
    );
  }
  return { message: res.data?.message };
}

export async function confirmNewPassword(newPassword: string, oobCode?: string | null): Promise<void> {
  const sb = getSupabaseClient();
  if (sb) {
    const { error } = await sb.auth.updateUser({ password: newPassword });
    if (error) throw error;
    return;
  }
  if (!oobCode?.trim()) {
    throw Object.assign(new Error('Reset link is missing or expired. Request a new password reset link.'), {
      code: 'auth/invalid-action-code',
    });
  }
  if (!firebaseAuth) {
    throw new Error('No authentication provider is configured for password reset.');
  }
  await confirmPasswordReset(firebaseAuth, oobCode.trim(), newPassword);
}

export async function resendEmailVerification(): Promise<void> {
  const sb = getSupabaseClient();
  if (sb) {
    const { data } = await sb.auth.getUser();
    const email = data.user?.email;
    if (!email) throw new Error('Sign in before requesting a verification email.');
    const { error } = await sb.auth.resend({
      type: 'signup',
      email,
      options: { emailRedirectTo: `${window.location.origin}/auth/callback` },
    });
    if (error) throw error;
    return;
  }
  if (latestUser?.authBackend === 'local') {
    throw new Error('Email verification emails require configuring an outbound mail provider (SMTP or Resend).');
  }
  await firebaseResendVerification();
}

export async function exchangeAuthCallback(code: string): Promise<void> {
  const sb = getSupabaseClient();
  if (!sb) return;
  const { error } = await sb.auth.exchangeCodeForSession(code);
  if (error) throw error;
}

export async function logOut(): Promise<void> {
  const sb = getSupabaseClient();
  if (sb) {
    await sb.auth.signOut();
    localSessionToken = null;
    localCookieSessionActive = false;
    emitAuth(null, 'SIGNED_OUT');
    return;
  }

  const prevToken = localSessionToken;
  localSessionToken = null;
  localCookieSessionActive = false;
  try {
    const headers: Record<string, string> = { 'X-Requested-With': 'XMLHttpRequest' };
    if (prevToken) headers['Authorization'] = `Bearer ${prevToken}`;
    await fetch('/api/auth/logout', { method: 'POST', credentials: 'same-origin', headers });
  } catch {
    // Best-effort server revocation
  }
  if (firebaseAuth?.currentUser) {
    try {
      await firebaseLogOut();
    } catch {
      // Ignore Firebase sign-out error
    }
  }
  emitAuth(null, 'SIGNED_OUT');
}

export async function authFetch(input: string, init: RequestInit = {}): Promise<Response> {
  const headers = new Headers(init.headers);
  headers.set('X-Requested-With', 'XMLHttpRequest');
  if (typeof init.body === 'string' && !headers.has('Content-Type')) {
    headers.set('Content-Type', 'application/json');
  }

  const sb = getSupabaseClient();
  if (sb) {
    const { data } = await sb.auth.getSession();
    const token = data.session?.access_token ?? null;
    if (!token) throw new Error('Authentication required. Please sign in.');
    headers.set('Authorization', `Bearer ${token}`);
    return fetch(input, { ...init, headers, credentials: 'same-origin' });
  }

  if (localSessionToken) {
    headers.set('Authorization', `Bearer ${localSessionToken}`);
    return fetch(input, { ...init, headers, credentials: 'same-origin' });
  }

  if (localCookieSessionActive) {
    return fetch(input, { ...init, headers, credentials: 'same-origin' });
  }

  let token: string | null = null;
  if (firebaseAuth) {
    await firebaseAuth.authStateReady();
    if (firebaseAuth.currentUser) {
      token = await firebaseAuth.currentUser.getIdToken();
    }
  }

  if (!token) {
    throw new Error('Authentication required. Please sign in.');
  }

  headers.set('Authorization', `Bearer ${token}`);
  return fetch(input, { ...init, headers, credentials: 'same-origin' });
}
