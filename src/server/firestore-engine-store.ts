import { cert, getApps, initializeApp, type App, type ServiceAccount } from 'firebase-admin/app';
import { getFirestore, type Firestore } from 'firebase-admin/firestore';

const ENGINE_APP_NAME = 'varkyro-engine-firestore';

let cachedDb: Firestore | null | undefined;
let initError: string | null = null;

function parseServiceAccount(): ServiceAccount | null {
  const rawJson = process.env['FIREBASE_SERVICE_ACCOUNT_JSON']?.trim();
  if (rawJson) {
    try {
      const parsed = JSON.parse(rawJson) as Record<string, unknown>;
      const projectId = String(parsed['project_id'] ?? parsed['projectId'] ?? '').trim();
      const clientEmail = String(parsed['client_email'] ?? parsed['clientEmail'] ?? '').trim();
      const privateKey = String(parsed['private_key'] ?? parsed['privateKey'] ?? '').replace(/\\n/g, '\n').trim();
      if (projectId && clientEmail && privateKey) {
        return { projectId, clientEmail, privateKey };
      }
      initError = 'FIREBASE_SERVICE_ACCOUNT_JSON is missing project_id, client_email, or private_key.';
      return null;
    } catch {
      initError = 'FIREBASE_SERVICE_ACCOUNT_JSON is not valid JSON.';
      return null;
    }
  }

  const projectId = process.env['FIREBASE_PROJECT_ID']?.trim();
  const clientEmail = process.env['FIREBASE_CLIENT_EMAIL']?.trim();
  const privateKey = process.env['FIREBASE_PRIVATE_KEY']?.replace(/\\n/g, '\n').trim();
  if (projectId && clientEmail && privateKey) {
    return { projectId, clientEmail, privateKey };
  }
  return null;
}

export function isFirestoreEngineConfigured(): boolean {
  return Boolean(
    process.env['FIREBASE_SERVICE_ACCOUNT_JSON']?.trim() ||
      (process.env['FIREBASE_PROJECT_ID']?.trim() &&
        process.env['FIREBASE_CLIENT_EMAIL']?.trim() &&
        process.env['FIREBASE_PRIVATE_KEY']?.trim()),
  );
}

/**
 * Returns the server-only Firestore Admin SDK instance for the Email Engine store.
 * Uses a dedicated named app so it never interferes with the default Firebase Auth app.
 * Returns null cleanly when credentials are not configured (never throws at boot).
 */
export function getFirestoreEngineDb(): Firestore | null {
  if (cachedDb !== undefined) return cachedDb;
  initError = null;
  const sa = parseServiceAccount();
  if (!sa) {
    cachedDb = null;
    return null;
  }
  try {
    let app: App | undefined = getApps().find((a) => a.name === ENGINE_APP_NAME);
    if (!app) {
      app = initializeApp({ credential: cert(sa), projectId: sa.projectId }, ENGINE_APP_NAME);
    }
    const databaseId = process.env['FIRESTORE_DATABASE_ID']?.trim();
    cachedDb = databaseId ? getFirestore(app, databaseId) : getFirestore(app);
    return cachedDb;
  } catch (err) {
    initError = err instanceof Error ? err.message : 'Failed to initialize Firestore Engine Admin SDK.';
    cachedDb = null;
    return null;
  }
}

export function getFirestoreEngineStatus() {
  const configured = isFirestoreEngineConfigured();
  if (!configured) {
    return {
      configured: false,
      status: 'awaiting_credentials' as const,
      detail: 'Set FIREBASE_SERVICE_ACCOUNT_JSON (or FIREBASE_PROJECT_ID, FIREBASE_CLIENT_EMAIL, FIREBASE_PRIVATE_KEY) in server Secrets to enable Firestore Email Engine mirroring.',
      error: null as string | null,
    };
  }
  const db = getFirestoreEngineDb();
  if (!db) {
    return {
      configured: true,
      status: 'error' as const,
      detail: initError || 'Unable to initialize Firestore Engine Admin SDK.',
      error: initError,
    };
  }
  return {
    configured: true,
    status: 'ready' as const,
    detail: `Connected to Firestore Admin SDK (${process.env['FIRESTORE_DATABASE_ID']?.trim() || 'default database'}).`,
    error: null as string | null,
  };
}

const ALLOWED_COLLECTIONS = new Set([
  'messages',
  'message_recipients',
  'queue_jobs',
  'delivery_events',
  'webhook_endpoints',
  'webhook_attempts',
  'campaigns',
  'domains_mirror',
  'workspaces_mirror',
  'sender_identities_mirror',
  'suppressions',
  'engine_audit',
]);

export async function syncEntityToFirestore(params: {
  collection: string;
  docId: string;
  operation: 'upsert' | 'delete';
  data?: Record<string, unknown>;
}): Promise<{ ok: boolean; error?: string; awaitingCredentials?: boolean }> {
  if (!ALLOWED_COLLECTIONS.has(params.collection)) {
    return { ok: false, error: `Disallowed Firestore collection: ${params.collection}` };
  }
  const fsDb = getFirestoreEngineDb();
  if (!fsDb) {
    return { ok: false, awaitingCredentials: true, error: initError || 'Firestore Engine credentials not configured.' };
  }
  try {
    const ref = fsDb.collection(params.collection).doc(params.docId.replace(/\//g, '_'));
    if (params.operation === 'delete') {
      await ref.set(
        {
          _deleted: true,
          _deletedAt: new Date().toISOString(),
        },
        { merge: true },
      );
    } else {
      await ref.set(
        {
          ...(params.data ?? {}),
          _deleted: false,
          _syncedAt: new Date().toISOString(),
        },
        { merge: true },
      );
    }
    return { ok: true };
  } catch (err) {
    return { ok: false, error: err instanceof Error ? err.message : 'Firestore write failed.' };
  }
}
