import { initializeApp, getApps, getApp, type FirebaseOptions } from 'firebase/app';
import {
  getAuth,
  GoogleAuthProvider,
  GithubAuthProvider,
  signInWithPopup,
  signInWithEmailAndPassword,
  createUserWithEmailAndPassword,
  sendPasswordResetEmail,
  sendEmailVerification,
  updateProfile,
  signOut,
  type Auth,
} from 'firebase/auth';

import localConfig from 'virtual:varkyro-firebase-config';

function resolveFirebaseConfig(): FirebaseOptions | null {
  const envApiKey = String(import.meta.env.VITE_FIREBASE_API_KEY ?? '').trim();
  const envProjectId = String(import.meta.env.VITE_FIREBASE_PROJECT_ID ?? '').trim();
  const envAuthDomain = String(import.meta.env.VITE_FIREBASE_AUTH_DOMAIN ?? '').trim();
  if (envApiKey && envProjectId) {
    return {
      apiKey: envApiKey,
      projectId: envProjectId,
      authDomain: envAuthDomain || `${envProjectId}.firebaseapp.com`,
      storageBucket: String(import.meta.env.VITE_FIREBASE_STORAGE_BUCKET ?? '').trim() || undefined,
      messagingSenderId: String(import.meta.env.VITE_FIREBASE_MESSAGING_SENDER_ID ?? '').trim() || undefined,
      appId: String(import.meta.env.VITE_FIREBASE_APP_ID ?? '').trim() || undefined,
    };
  }
  if (localConfig && localConfig.apiKey && localConfig.projectId) {
    return localConfig;
  }
  return null;
}

const resolvedConfig = resolveFirebaseConfig();
export const auth: Auth | null = resolvedConfig
  ? getAuth(getApps().length ? getApp() : initializeApp(resolvedConfig))
  : null;

export const isFirebaseClientConfigured = (): boolean => auth !== null;

function requireFirebaseAuth(): Auth {
  if (!auth) {
    throw new Error(
      'Firebase Auth is not configured for this build. Configure VITE_SUPABASE_URL/VITE_SUPABASE_ANON_KEY or VITE_FIREBASE_* environment variables.',
    );
  }
  return auth;
}

export const googleAuthProvider = new GoogleAuthProvider();
googleAuthProvider.setCustomParameters({ prompt: 'select_account' });
export const githubAuthProvider = new GithubAuthProvider();

export const signInWithGoogle = () => signInWithPopup(requireFirebaseAuth(), googleAuthProvider);
export const signInWithGitHub = () => signInWithPopup(requireFirebaseAuth(), githubAuthProvider);
export const signInEmail = (email: string, password: string) =>
  signInWithEmailAndPassword(requireFirebaseAuth(), email, password);

export async function signUpEmail(email: string, password: string, fullName: string) {
  const fb = requireFirebaseAuth();
  const cred = await createUserWithEmailAndPassword(fb, email, password);
  if (fullName.trim()) {
    await updateProfile(cred.user, { displayName: fullName.trim() });
  }
  let verificationSent = false;
  try {
    await sendEmailVerification(cred.user);
    verificationSent = true;
  } catch {
    // Verification email delivery depends on Firebase project configuration.
  }
  return { credential: cred, verificationSent };
}

export async function resendEmailVerification(): Promise<void> {
  const fb = requireFirebaseAuth();
  if (!fb.currentUser) {
    throw new Error('Sign in before requesting a verification email.');
  }
  await sendEmailVerification(fb.currentUser);
}

export const requestPasswordReset = (email: string) => sendPasswordResetEmail(requireFirebaseAuth(), email);
export const logOut = async () => {
  if (!auth) return;
  await signOut(auth);
};

export async function authFetch(input: string, init: RequestInit = {}): Promise<Response> {
  const fb = requireFirebaseAuth();
  await fb.authStateReady();
  const user = fb.currentUser;
  if (!user) {
    throw new Error('Authentication required. Please sign in.');
  }
  const token = await user.getIdToken();
  const headers = new Headers(init.headers);
  headers.set('Authorization', `Bearer ${token}`);
  if (typeof init.body === 'string' && !headers.has('Content-Type')) {
    headers.set('Content-Type', 'application/json');
  }
  return fetch(input, { ...init, headers });
}
