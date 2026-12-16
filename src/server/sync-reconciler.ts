import { and, asc, count, desc, eq, inArray, lte } from 'drizzle-orm';
import { db } from '../db/index.ts';
import { reconciliationRuns, syncEvents } from '../db/schema.ts';
import { getFirestoreEngineStatus, isFirestoreEngineConfigured, syncEntityToFirestore } from './firestore-engine-store.ts';
import { hasSupabaseServiceRole } from '../lib/supabase-admin.ts';

const ENTITY_TO_COLLECTION: Record<string, string> = {
  message: 'messages',
  message_recipient: 'message_recipients',
  queue_job: 'queue_jobs',
  delivery_event: 'delivery_events',
  webhook_endpoint: 'webhook_endpoints',
  webhook_attempt: 'webhook_attempts',
  campaign: 'campaigns',
  domain: 'domains_mirror',
  workspace: 'workspaces_mirror',
  sender_identity: 'sender_identities_mirror',
  suppression: 'suppressions',
};

export async function enqueueSyncEvent(params: {
  workspaceId?: string | null;
  targetStore: 'firestore_engine' | 'supabase_postgres';
  entityType: string;
  entityId: string;
  operation: 'upsert' | 'delete';
  payload?: Record<string, unknown>;
  idempotencyKey?: string;
}): Promise<void> {
  const key =
    params.idempotencyKey ??
    `${params.targetStore}:${params.entityType}:${params.entityId}:${params.operation}:${Date.now()}`;
  try {
    await db
      .insert(syncEvents)
      .values({
        workspaceId: params.workspaceId ?? null,
        idempotencyKey: key,
        targetStore: params.targetStore,
        entityType: params.entityType,
        entityId: params.entityId,
        operation: params.operation,
        payload: params.payload ?? {},
        status: 'pending',
      })
      .onConflictDoNothing();
  } catch (err) {
    // Non-fatal: never interrupt the primary ACID transaction/request for an optional mirror event
    console.error('Failed to enqueue sync event:', err);
  }
}

export async function enqueueDeletionTombstone(
  entityType: string,
  entityId: string,
  workspaceId?: string | null,
): Promise<void> {
  if (!isFirestoreEngineConfigured()) {
    return;
  }
  await enqueueSyncEvent({
    workspaceId: workspaceId ?? null,
    targetStore: 'firestore_engine',
    entityType,
    entityId,
    operation: 'delete',
    payload: { reason: 'deletion_propagation' },
    idempotencyKey: `del:firestore_engine:${entityType}:${entityId}`,
  });
}

function nextRetryDate(attempts: number): Date {
  const seconds = Math.min(3600, 15 * 2 ** Math.max(0, attempts - 1));
  return new Date(Date.now() + seconds * 1000);
}

export async function runSyncReconciliation(params: { triggeredBy?: string | null; limit?: number } = {}) {
  const started = Date.now();
  const limit = Math.min(200, Math.max(1, params.limit ?? 50));
  const fsStatus = getFirestoreEngineStatus();
  const sbConfigured = hasSupabaseServiceRole();

  const due = await db
    .select()
    .from(syncEvents)
    .where(and(inArray(syncEvents.status, ['pending', 'retry_scheduled']), lte(syncEvents.nextAttemptAt, new Date())))
    .orderBy(asc(syncEvents.nextAttemptAt))
    .limit(limit);

  if (!fsStatus.configured && !sbConfigured) {
    const [run] = await db
      .insert(reconciliationRuns)
      .values({
        triggeredBy: params.triggeredBy ?? null,
        mode: 'live',
        status: 'awaiting_credentials',
        eventsProcessed: 0,
        eventsSynced: 0,
        eventsFailed: 0,
        driftCount: due.length,
        summary: {
          message: 'Neither external Firestore Engine nor Supabase service-role credentials are configured. The active PostgreSQL database remains the sole active writable store.',
          pendingBacklog: due.length,
        },
        durationMs: Date.now() - started,
      })
      .returning();
    return run!;
  }

  let processed = 0;
  let synced = 0;
  let failed = 0;

  for (const ev of due) {
    processed++;
    const nextAttempt = ev.attempts + 1;
    let outcome: { ok: boolean; error?: string } = { ok: false, error: 'Unsupported target store.' };

    if (ev.targetStore === 'firestore_engine') {
      const collection = ENTITY_TO_COLLECTION[ev.entityType] ?? 'engine_audit';
      outcome = await syncEntityToFirestore({
        collection,
        docId: ev.entityId,
        operation: ev.operation === 'delete' ? 'delete' : 'upsert',
        data: ev.payload ?? {},
      });
    } else if (ev.targetStore === 'supabase_postgres') {
      outcome = {
        ok: false,
        error: sbConfigured
          ? 'Supabase PostgreSQL customer schema requires SQL cutover migration; no table-level outbox handler is enabled.'
          : 'Supabase service-role credentials not configured.',
      };
    }

    if (outcome.ok) {
      synced++;
      await db
        .update(syncEvents)
        .set({
          status: 'synced',
          attempts: nextAttempt,
          lastError: null,
          syncedAt: new Date(),
        })
        .where(eq(syncEvents.id, ev.id));
    } else {
      failed++;
      const dead = nextAttempt >= ev.maxAttempts;
      await db
        .update(syncEvents)
        .set({
          status: dead ? 'dead_letter' : 'retry_scheduled',
          attempts: nextAttempt,
          lastError: (outcome.error ?? 'Sync failed.').slice(0, 500),
          nextAttemptAt: nextRetryDate(nextAttempt),
        })
        .where(eq(syncEvents.id, ev.id));
    }
  }

  const status = failed === 0 ? 'completed' : synced > 0 ? 'partial' : 'failed';
  const [run] = await db
    .insert(reconciliationRuns)
    .values({
      triggeredBy: params.triggeredBy ?? null,
      mode: 'live',
      status,
      eventsProcessed: processed,
      eventsSynced: synced,
      eventsFailed: failed,
      driftCount: failed,
      summary: {
        firestoreStatus: fsStatus.status,
        supabaseConfigured: sbConfigured,
      },
      durationMs: Date.now() - started,
    })
    .returning();
  return run!;
}

export async function getSyncStats() {
  const [counts, runs] = await Promise.all([
    db.select({ status: syncEvents.status, total: count() }).from(syncEvents).groupBy(syncEvents.status),
    db.select().from(reconciliationRuns).orderBy(desc(reconciliationRuns.createdAt)).limit(10),
  ]);
  const byStatus: Record<string, number> = {
    pending: 0,
    synced: 0,
    retry_scheduled: 0,
    dead_letter: 0,
  };
  for (const r of counts) {
    byStatus[r.status] = Number(r.total);
  }
  return { byStatus, recentRuns: runs };
}
