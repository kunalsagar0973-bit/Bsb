import 'dotenv/config';
import { getDatabaseProviderInfo, pool } from '../src/db/index.ts';
import { runWorkerTick, startWorker, stopWorker, waitForWorkerIdle } from '../src/server/email-engine.ts';
import { isFirestoreEngineConfigured } from '../src/server/firestore-engine-store.ts';
import { runSyncReconciliation } from '../src/server/sync-reconciler.ts';

/**
 * Standalone background worker process for Railway / Render.
 * Deploy alongside the web service (set ENABLE_WORKER=false on the web service).
 * Duplicate execution across replicas is prevented by PostgreSQL FOR UPDATE SKIP LOCKED leases.
 */
const POLL_MS = Math.max(2_000, Number(process.env['WORKER_POLL_MS'] || 5_000) || 5_000);
const BATCH_SIZE = Math.max(1, Math.min(50, Number(process.env['WORKER_BATCH_SIZE'] || 15) || 15));

let stopping = false;
let timer: NodeJS.Timeout | null = null;
let cycleCount = 0;

async function loop() {
  if (stopping) return;
  cycleCount++;
  try {
    const processed = await runWorkerTick(BATCH_SIZE);
    if (isFirestoreEngineConfigured() && cycleCount % 6 === 0) {
      await runSyncReconciliation({ limit: 50 });
    }
    if (!stopping) {
      timer = setTimeout(() => void loop(), processed >= BATCH_SIZE ? 300 : POLL_MS);
    }
  } catch (err) {
    console.error('Worker cycle error:', err instanceof Error ? err.message : err);
    if (!stopping) {
      timer = setTimeout(() => void loop(), POLL_MS * 2);
    }
  }
}

async function shutdown(signal: string) {
  if (stopping) return;
  stopping = true;
  console.log(`Worker received ${signal}; draining current job...`);
  if (timer) {
    clearTimeout(timer);
    timer = null;
  }
  stopWorker();
  await waitForWorkerIdle(15_000);
  await pool.end();
  process.exit(0);
}

process.on('SIGTERM', () => void shutdown('SIGTERM'));
process.on('SIGINT', () => void shutdown('SIGINT'));

startWorker();
const dbInfo = getDatabaseProviderInfo();
console.log(`VARKYRO worker started (db=${dbInfo.provider}, pollMs=${POLL_MS}, batch=${BATCH_SIZE})`);
void loop();
