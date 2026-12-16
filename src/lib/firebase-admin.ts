import fs from 'node:fs';
import path from 'node:path';
import { cert, getApp, getApps, initializeApp, type App } from 'firebase-admin/app';
import { getAuth, type Auth } from 'firebase-admin/auth';

let cachedAuth: Auth | null | undefined;

function readLocalFirebaseProjectId(): string | null {
  try {
    const configPath = path.resolve(process.cwd(), 'firebase-applet-config.json');
    if (!fs.existsSync(configPath)) return null;
    const raw = fs.readFileSync(configPath, 'utf8');
    const parsed = JSON.parse(raw) as { projectId?: string };
    return parsed.projectId?.trim() || null;
  } catch {
    return null;
  }
}

function initAdminApp(): App | null {
  const existing = getApps().find((a) => a.name === '[DEFAULT]');
  if (existing) return existing;

  const saJson = process.env['FIREBASE_SERVICE_ACCOUNT_JSON']?.trim();
  if (saJson) {
    try {
      const parsed = JSON.parse(saJson) as { project_id?: string; client_email?: string; private_key?: string };
      if (parsed.project_id && parsed.client_email && parsed.private_key) {
        return initializeApp({
          credential: cert({
            projectId: parsed.project_id,
            clientEmail: parsed.client_email,
            privateKey: parsed.private_key,
          }),
          projectId: parsed.project_id,
        });
      }
    } catch (err) {
      console.error('Failed to parse FIREBASE_SERVICE_ACCOUNT_JSON:', err instanceof Error ? err.message : err);
    }
  }

  const envProjectId = process.env['FIREBASE_PROJECT_ID']?.trim();
  const envEmail = process.env['FIREBASE_CLIENT_EMAIL']?.trim();
  const envKey = process.env['FIREBASE_PRIVATE_KEY']?.trim();
  if (envProjectId && envEmail && envKey) {
    return initializeApp({
      credential: cert({
        projectId: envProjectId,
        clientEmail: envEmail,
        privateKey: envKey.replace(/\\n/g, '\n'),
      }),
      projectId: envProjectId,
    });
  }

  const forcedProvider = (process.env['AUTH_PROVIDER'] ?? '').trim().toLowerCase();
  const projectId = envProjectId || (forcedProvider === 'supabase' ? null : readLocalFirebaseProjectId());
  if (!projectId) return null;

  try {
    return initializeApp({ projectId });
  } catch {
    return getApps().length ? getApp() : null;
  }
}

export function getFirebaseAdminAuth(): Auth | null {
  if (cachedAuth !== undefined) return cachedAuth;
  const app = initAdminApp();
  cachedAuth = app ? getAuth(app) : null;
  return cachedAuth;
}

export function isFirebaseAdminAvailable(): boolean {
  return getFirebaseAdminAuth() !== null;
}
