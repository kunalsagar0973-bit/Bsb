import 'dotenv/config';
import crypto from 'node:crypto';
import fs from 'node:fs';
import type http from 'node:http';
import path from 'node:path';
import express, { type NextFunction, type Request, type Response } from 'express';
import { sql } from 'drizzle-orm';
import { db, getDatabaseProviderInfo, pool } from './src/db/index.ts';
import { publicRouter } from './src/server/routes-public.ts';
import { authRouter } from './src/server/routes-auth.ts';
import { v1Router } from './src/server/routes-v1.ts';
import { appRouter } from './src/server/routes-app.ts';
import { adminRouter } from './src/server/routes-admin.ts';
import { corsMiddleware } from './src/server/cors.ts';
import { runWorkerTick, stopWorker, waitForWorkerIdle } from './src/server/email-engine.ts';
import { isFirestoreEngineConfigured } from './src/server/firestore-engine-store.ts';
import { runSyncReconciliation } from './src/server/sync-reconciler.ts';

interface RequestWithMeta extends Request {
  requestId?: string;
  rawBody?: string;
}

const PORT = Number(process.env['PORT'] || 3000);
const isProd = process.env['NODE_ENV'] === 'production';
const workerEnabled = process.env['ENABLE_WORKER'] !== 'false';
const workerPollMs = Math.max(5_000, Number(process.env['WORKER_POLL_MS'] || 15_000) || 15_000);

async function startServer() {
  const app = express();
  app.set('trust proxy', 1);
  app.disable('x-powered-by');

  let shuttingDown = false;
  let server: http.Server | null = null;
  let pollerTimer: NodeJS.Timeout | null = null;
  let initialDelayTimer: NodeJS.Timeout | null = null;
  let pollerTickCount = 0;

  // Security headers (configure frame-ancestors at your reverse proxy if framing should be restricted)
  app.use((req: RequestWithMeta, res: Response, next: NextFunction) => {
    const requestId = crypto.randomUUID();
    req.requestId = requestId;
    res.setHeader('X-Request-Id', requestId);
    res.setHeader('X-Content-Type-Options', 'nosniff');
    res.setHeader('Referrer-Policy', 'strict-origin-when-cross-origin');
    res.setHeader('Permissions-Policy', 'camera=(), microphone=(), geolocation=()');
    if (isProd && req.secure) {
      res.setHeader('Strict-Transport-Security', 'max-age=31536000; includeSubDomains');
    }
    next();
  });

  // Liveness probe (no DB hit; returns 503 once graceful shutdown begins)
  app.get('/healthz', (_req: Request, res: Response) => {
    if (shuttingDown) {
      res.status(503).json({ status: 'shutting_down' });
      return;
    }
    res.status(200).json({
      status: 'ok',
      uptimeSeconds: Math.round(process.uptime()),
      environment: isProd ? 'production' : 'development',
    });
  });

  // Readiness probe (checks PostgreSQL connectivity with bounded timeout)
  app.get('/readyz', async (_req: Request, res: Response) => {
    const dbInfo = getDatabaseProviderInfo();
    if (shuttingDown) {
      res.status(503).json({ status: 'shutting_down', database: dbInfo.label });
      return;
    }
    const started = Date.now();
    let timer: NodeJS.Timeout | null = null;
    try {
      await Promise.race([
        db.execute(sql`SELECT 1`),
        new Promise<never>((_, reject) => {
          timer = setTimeout(() => reject(new Error('Database readiness probe timed out.')), 2_500);
          timer.unref?.();
        }),
      ]);
      res.status(200).json({
        status: 'ready',
        database: dbInfo.label,
        provider: dbInfo.provider,
        latencyMs: Date.now() - started,
        workerEnabled,
      });
    } catch (err) {
      console.error('Readiness probe failed:', err instanceof Error ? err.message : err);
      res.status(503).json({
        status: 'not_ready',
        database: dbInfo.label,
        provider: dbInfo.provider,
        latencyMs: Date.now() - started,
      });
    } finally {
      if (timer) clearTimeout(timer);
    }
  });

  // Strict allowlist CORS for API/v1 routes (never wildcard '*')
  app.use(['/api', '/v1'], corsMiddleware);

  // Capture raw body for HMAC webhook signature verification
  app.use(
    express.json({
      limit: '5mb',
      verify: (req, _res, buf) => {
        (req as RequestWithMeta).rawBody = buf.toString('utf8');
      },
    }),
  );
  app.use(express.urlencoded({ extended: false, limit: '1mb' }));

  const executePollCycle = async () => {
    if (shuttingDown) return;
    pollerTickCount++;
    try {
      await runWorkerTick(10);
    } catch (err) {
      console.error('Scheduled worker poll skipped:', err instanceof Error ? err.message : err);
    }
    if (!shuttingDown && isFirestoreEngineConfigured() && pollerTickCount % 4 === 0) {
      try {
        await runSyncReconciliation({ limit: 25 });
      } catch (err) {
        console.error('Outbox sync poll skipped:', err instanceof Error ? err.message : err);
      }
    }
  };

  const startWorkerPoller = () => {
    if (!workerEnabled || pollerTimer || shuttingDown) return;
    pollerTimer = setInterval(() => {
      void executePollCycle();
    }, workerPollMs);
    pollerTimer.unref?.();
  };

  if (isProd && workerEnabled) {
    // In production, start scheduled polling after a short non-blocking delay so cold DB wakeups never block boot.
    initialDelayTimer = setTimeout(() => {
      initialDelayTimer = null;
      void executePollCycle();
      startWorkerPoller();
    }, 2_000);
    initialDelayTimer.unref?.();
  } else if (workerEnabled) {
    // In development, start lazily after first API traffic so preview startup stays instant.
    app.use((req, _res, next) => {
      if (!pollerTimer && (req.path.startsWith('/api/') || req.path.startsWith('/v1/'))) {
        startWorkerPoller();
      }
      next();
    });
  }

  // Mount API and public routers
  app.use(publicRouter);
  app.use('/api/auth', authRouter);
  app.use('/v1', v1Router);
  app.use('/api/admin', adminRouter);
  app.use('/api', appRouter);

  // Clean JSON 404 for unknown API/v1 routes
  app.use(['/api', '/v1'], (_req, res) => {
    res.status(404).json({ error: 'Endpoint not found.', code: 'NOT_FOUND' });
  });

  // Global error handler
  app.use((err: unknown, req: RequestWithMeta, res: Response, _next: NextFunction) => {
    console.error(`Unhandled error [${req.requestId}]:`, err);
    if (res.headersSent) return;
    res.status(500).json({
      error: 'Internal server error.',
      code: 'INTERNAL_ERROR',
      requestId: req.requestId,
    });
  });

  // Never serve release archives, encrypted backups, or env files over HTTP (including in Vite dev mode)
  app.use((req: Request, res: Response, next: NextFunction) => {
    let decoded = req.path;
    try {
      decoded = decodeURIComponent(req.path);
    } catch {
      res.status(400).end();
      return;
    }
    if (
      /\.(zip|vrkbak)$/i.test(decoded) ||
      /(^|\/)\.env(\.|$)/i.test(decoded) ||
      /(^|\/)firebase-applet-config\.json$/i.test(decoded) ||
      /(^|\/)assets\/aistudio(\/|$)/i.test(decoded)
    ) {
      res.status(404).end();
      return;
    }
    next();
  });

  const distDir = path.resolve(process.cwd(), 'dist');
  if (!isProd) {
    const { createServer: createViteServer } = await import('vite');
    const vite = await createViteServer({
      server: { middlewareMode: true },
      appType: 'spa',
    });
    app.use(vite.middlewares);
  } else if (fs.existsSync(distDir)) {
    const assetsDir = path.join(distDir, 'assets');
    if (fs.existsSync(assetsDir)) {
      app.use('/assets', express.static(assetsDir, { index: false, maxAge: '1y', immutable: true }));
    }
    app.use(express.static(distDir, { index: false, maxAge: '1h' }));
    app.get('*', (_req, res) => {
      res.setHeader('Cache-Control', 'no-cache, no-store, must-revalidate');
      res.sendFile(path.join(distDir, 'index.html'));
    });
  }

  server = app.listen(PORT, '0.0.0.0', () => {
    const dbInfo = getDatabaseProviderInfo();
    console.log(
      `VARKYRO server listening on http://0.0.0.0:${PORT} (${isProd ? 'production' : 'development'}, db=${dbInfo.provider}, worker=${workerEnabled ? 'on' : 'off'})`,
    );
  });

  const shutdown = async (signal: string) => {
    if (shuttingDown) return;
    shuttingDown = true;
    console.log(`Received ${signal}; shutting down VARKYRO gracefully...`);

    if (initialDelayTimer) {
      clearTimeout(initialDelayTimer);
      initialDelayTimer = null;
    }
    if (pollerTimer) {
      clearInterval(pollerTimer);
      pollerTimer = null;
    }
    stopWorker();

    const forceTimer = setTimeout(() => {
      console.error('Graceful shutdown timed out; forcing exit.');
      process.exit(1);
    }, 10_000);
    forceTimer.unref?.();

    try {
      await new Promise<void>((resolve) => {
        if (!server) {
          resolve();
          return;
        }
        server.close(() => resolve());
      });
      await waitForWorkerIdle(7_000);
      await pool.end();
      clearTimeout(forceTimer);
      process.exit(0);
    } catch (err) {
      console.error('Error during graceful shutdown:', err);
      process.exit(1);
    }
  };

  process.on('SIGTERM', () => void shutdown('SIGTERM'));
  process.on('SIGINT', () => void shutdown('SIGINT'));
}

startServer().catch((err) => {
  console.error('Failed to start VARKYRO server:', err);
  process.exit(1);
});
