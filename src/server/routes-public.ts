import fs from 'node:fs';
import path from 'node:path';
import { Router, type Request, type Response } from 'express';
import { and, count, desc, eq, gte, sql } from 'drizzle-orm';
import { z } from 'zod';
import { db, getDatabaseProviderInfo } from '../db/index.ts';
import {
  contactInquiries,
  contacts,
  domains,
  inboundMessages,
  invoices,
  messageRecipients,
  messages,
  payments,
  statusIncidents,
  users,
  workspaces,
} from '../db/schema.ts';
import { ALL_SERVICES, INTEGRATIONS, PLANS } from '../shared/catalog.ts';
import { GLOBAL_DATA_ROUTES, type TrafficRange } from '../shared/geo-data.ts';
import {
  extractDomainFromEmail,
  extractEmailAddress,
  hmacSha256Hex,
  timingSafeEqualHex,
} from './crypto.ts';
import { getAllProviderHealth, resendProvider } from './email-providers.ts';
import { addSuppression, recordDeliveryEvent } from './email-engine.ts';
import { recordUsage } from './audit.ts';
import { buildOpenApiSpec } from './openapi.ts';
import { checkRateLimitDurable } from './rate-limit.ts';
import { InboundEngine } from './inbound-engine.ts';

interface RawBodyRequest extends Request {
  rawBody?: string;
}

export const publicRouter = Router();

const DEFAULT_PUBLIC_SITE_URL = 'https://varkyro.com';

function resolvePublicSiteUrl(): string {
  const explicit = (process.env['PUBLIC_SITE_URL'] ?? '').trim();
  if (explicit && /^https?:\/\//i.test(explicit)) {
    return explicit.replace(/\/+$/, '');
  }
  const appUrl = (process.env['APP_URL'] ?? '').trim();
  if (appUrl && /^https?:\/\//i.test(appUrl)) {
    try {
      const host = new URL(appUrl).hostname.toLowerCase();
      if (!host.endsWith('.run.app') && host !== 'localhost' && host !== '127.0.0.1') {
        return appUrl.replace(/\/+$/, '');
      }
    } catch {
      // fall through to canonical default
    }
  }
  return DEFAULT_PUBLIC_SITE_URL;
}

function withTimeout<T>(promise: Promise<T>, ms: number, label: string): Promise<T> {
  let timer: NodeJS.Timeout | null = null;
  return Promise.race([
    promise,
    new Promise<never>((_, reject) => {
      timer = setTimeout(() => reject(new Error(`${label} timed out after ${ms}ms`)), ms);
      timer.unref?.();
    }),
  ]).finally(() => {
    if (timer) clearTimeout(timer);
  });
}

function emptyTrafficCorridors() {
  return GLOBAL_DATA_ROUTES.map((r) => ({
    id: r.id,
    label: r.label,
    regionCode: r.regionCode,
    featured: r.featured,
    messages: 0,
    bytesTransferred: 0,
    success: 0,
    failure: 0,
    status: 'awaiting_provider' as const,
  }));
}

function unavailableStatsPayload(reason: string) {
  return {
    source: 'unavailable',
    databaseConnected: false,
    reason,
    users: 0,
    workspaces: 0,
    verifiedDomains: 0,
    totalMessages: 0,
    byState: {},
    generatedAt: new Date().toISOString(),
  };
}

function unavailableTrafficPayload(range: TrafficRange, reason: string) {
  return {
    source: 'unavailable',
    databaseConnected: false,
    reason,
    range,
    generatedAt: new Date().toISOString(),
    liveProviderConfigured: false,
    totals: {
      dataTransferBytes: 0,
      messages: 0,
      inboundMessages: 0,
      attachments: 0,
      messagesAndFiles: 0,
      activeRoutes: 0,
      configuredRoutes: GLOBAL_DATA_ROUTES.length,
      success: 0,
      delivered: 0,
      providerAccepted: 0,
      failure: 0,
      bounced: 0,
      failed: 0,
      complained: 0,
    },
    corridors: emptyTrafficCorridors(),
  };
}

publicRouter.get('/api/public/stats', async (_req: Request, res: Response) => {
  if (getDatabaseProviderInfo().mode === 'unset') {
    res.status(200).json(unavailableStatsPayload('database_not_configured'));
    return;
  }
  try {
    const [userRow, wsRow, stateRows, domainRow] = await withTimeout(
      Promise.all([
        db.select({ total: count() }).from(users),
        db.select({ total: count() }).from(workspaces),
        db.select({ status: messages.status, total: count() }).from(messages).groupBy(messages.status),
        db.select({ total: count() }).from(domains).where(eq(domains.status, 'verified')),
      ]),
      6_000,
      'Public stats query',
    );

    const byState: Record<string, number> = {
      accepted_by_api: 0,
      queued: 0,
      processing: 0,
      provider_accepted: 0,
      delivered: 0,
      deferred: 0,
      bounced: 0,
      complained: 0,
      failed: 0,
      cancelled: 0,
    };
    let totalMessages = 0;
    for (const r of stateRows) {
      const n = Number(r.total);
      byState[r.status] = n;
      totalMessages += n;
    }

    res.json({
      source: 'postgresql_live_aggregates',
      databaseConnected: true,
      users: Number(userRow[0]?.total ?? 0),
      workspaces: Number(wsRow[0]?.total ?? 0),
      verifiedDomains: Number(domainRow[0]?.total ?? 0),
      totalMessages,
      byState,
      generatedAt: new Date().toISOString(),
    });
  } catch (err) {
    console.warn('Public stats query unavailable:', err instanceof Error ? err.message : err);
    res.status(200).json(unavailableStatsPayload('database_unreachable'));
  }
});

const RANGE_MS: Record<TrafficRange, number | null> = {
  '1h': 60 * 60 * 1000,
  '24h': 24 * 60 * 60 * 1000,
  '7d': 7 * 24 * 60 * 60 * 1000,
  '30d': 30 * 24 * 60 * 60 * 1000,
  all: null,
};

publicRouter.get('/api/public/traffic', async (req: Request, res: Response) => {
  const rl = await checkRateLimitDurable(`traffic:${req.ip}`, 60, 60_000);
  if (!rl.allowed) {
    res.setHeader('Retry-After', String(rl.retryAfterSeconds));
    res.status(429).json({ error: 'Too many traffic queries. Please retry shortly.' });
    return;
  }

  const rawRange = String(req.query['range'] ?? '24h').toLowerCase();
  const range: TrafficRange =
    rawRange === '1h' || rawRange === '24h' || rawRange === '7d' || rawRange === '30d' || rawRange === 'all'
      ? rawRange
      : '24h';
  const windowMs = RANGE_MS[range];
  const since = windowMs ? new Date(Date.now() - windowMs) : null;

  if (getDatabaseProviderInfo().mode === 'unset') {
    res.status(200).json(unavailableTrafficPayload(range, 'database_not_configured'));
    return;
  }

  try {
    const msgWhere = since ? gte(messages.createdAt, since) : undefined;
    const inbWhere = since ? gte(inboundMessages.receivedAt, since) : undefined;

    const [msgStateRows, msgBytesRow, inbRow, recipRows] = await withTimeout(
      Promise.all([
        db
          .select({ status: messages.status, total: count() })
          .from(messages)
          .where(msgWhere)
          .groupBy(messages.status),
        db
          .select({
            totalBytes: sql<string>`coalesce(sum(octet_length(coalesce(${messages.subject}, '')) + octet_length(coalesce(${messages.textBody}, '')) + octet_length(coalesce(${messages.htmlBody}, ''))), 0)`,
          })
          .from(messages)
          .where(msgWhere),
        db
          .select({
            totalCount: count(),
            totalBytes: sql<string>`coalesce(sum(${inboundMessages.sizeBytes}), 0)`,
            attachments: sql<string>`coalesce(sum(coalesce(jsonb_array_length(${inboundMessages.attachments}), 0)), 0)`,
          })
          .from(inboundMessages)
          .where(inbWhere),
        db
          .select({
            recipient: messageRecipients.recipient,
            state: messageRecipients.state,
            region: workspaces.region,
            bytes: sql<number>`(octet_length(coalesce(${messages.subject}, '')) + octet_length(coalesce(${messages.textBody}, '')) + octet_length(coalesce(${messages.htmlBody}, '')))::int`,
          })
          .from(messageRecipients)
          .innerJoin(messages, eq(messageRecipients.messageId, messages.id))
          .innerJoin(workspaces, eq(messages.workspaceId, workspaces.id))
          .where(msgWhere)
          .limit(5000),
      ]),
      6_000,
      'Public traffic query',
    );

    const byState: Record<string, number> = {};
    let totalMessages = 0;
    for (const r of msgStateRows) {
      const n = Number(r.total);
      byState[r.status] = n;
      totalMessages += n;
    }

    const inboundCount = Number(inbRow[0]?.totalCount ?? 0);
    const attachmentCount = Number(inbRow[0]?.attachments ?? 0);
    const outboundBytes = Number(msgBytesRow[0]?.totalBytes ?? 0);
    const inboundBytes = Number(inbRow[0]?.totalBytes ?? 0);
    const delivered = byState['delivered'] ?? 0;
    const providerAccepted = byState['provider_accepted'] ?? 0;
    const bounced = byState['bounced'] ?? 0;
    const failed = byState['failed'] ?? 0;
    const complained = byState['complained'] ?? 0;

    const liveProviderConfigured = getAllProviderHealth().some((p) => p.liveCapable && p.configured);

    // Aggregate real recipient rows into configured global corridors
    const corridorMap = new Map<
      string,
      { messages: number; bytesTransferred: number; success: number; failure: number }
    >();
    for (const r of GLOBAL_DATA_ROUTES) {
      corridorMap.set(r.id, { messages: 0, bytesTransferred: 0, success: 0, failure: 0 });
    }

    const classifyCorridor = (recipient: string, region: string): string => {
      const lower = recipient.toLowerCase();
      for (const route of GLOBAL_DATA_ROUTES) {
        if (route.tldHints.some((tld) => lower.endsWith(tld))) return route.id;
      }
      if (region === 'us-east-1' || region === 'us-west-2') return 'IN-US';
      if (region === 'me-south-1') return 'IN-SA';
      if (region === 'ap-northeast-1') return 'IN-JP';
      if (region === 'eu-west-2') return 'IN-GB';
      if (region === 'me-central-1') return 'IN-AE';
      if (region === 'ap-south-2') return 'IN-PK';
      if (region === 'ap-southeast-1') return 'IN-SG';
      if (region === 'eu-central-1') return 'IN-DE';
      return 'IN-US';
    };

    for (const row of recipRows) {
      const cid = classifyCorridor(row.recipient, row.region);
      const bucket = corridorMap.get(cid);
      if (!bucket) continue;
      bucket.messages += 1;
      bucket.bytesTransferred += Math.max(0, Number(row.bytes || 0));
      if (row.state === 'delivered' || row.state === 'provider_accepted') bucket.success += 1;
      if (row.state === 'bounced' || row.state === 'failed' || row.state === 'complained') bucket.failure += 1;
    }

    const corridors = GLOBAL_DATA_ROUTES.map((r) => {
      const stats = corridorMap.get(r.id)!;
      const status: 'active' | 'ready' | 'awaiting_provider' =
        stats.messages > 0 ? 'active' : liveProviderConfigured ? 'ready' : 'awaiting_provider';
      return {
        id: r.id,
        label: r.label,
        regionCode: r.regionCode,
        featured: r.featured,
        messages: stats.messages,
        bytesTransferred: stats.bytesTransferred,
        success: stats.success,
        failure: stats.failure,
        status,
      };
    });

    const activeRoutes = corridors.filter((c) => c.messages > 0).length;

    res.json({
      source: 'postgresql_live_aggregates',
      databaseConnected: true,
      range,
      generatedAt: new Date().toISOString(),
      liveProviderConfigured,
      totals: {
        dataTransferBytes: outboundBytes + inboundBytes,
        messages: totalMessages,
        inboundMessages: inboundCount,
        attachments: attachmentCount,
        messagesAndFiles: totalMessages + inboundCount + attachmentCount,
        activeRoutes,
        configuredRoutes: GLOBAL_DATA_ROUTES.length,
        success: delivered + providerAccepted,
        delivered,
        providerAccepted,
        failure: bounced + failed + complained,
        bounced,
        failed,
        complained,
      },
      corridors,
    });
  } catch (err) {
    console.warn('Public traffic query unavailable:', err instanceof Error ? err.message : err);
    res.status(200).json(unavailableTrafficPayload(range, 'database_unreachable'));
  }
});

publicRouter.get('/api/public/auth-config', async (req: Request, res: Response) => {
  const rl = await checkRateLimitDurable(`authcfg:${req.ip}`, 120, 60_000);
  if (!rl.allowed) {
    res.setHeader('Retry-After', String(rl.retryAfterSeconds));
    res.status(429).json({ error: 'Rate limit exceeded.' });
    return;
  }
  const supabaseServerReady = Boolean(
    process.env['SUPABASE_URL']?.trim() &&
      (process.env['SUPABASE_SERVICE_ROLE_KEY']?.trim() || process.env['SUPABASE_ANON_KEY']?.trim()),
  );
  const requested = (process.env['AUTH_PROVIDER'] ?? '').trim().toLowerCase();
  const activeProvider: 'supabase' | 'firebase' =
    supabaseServerReady && requested !== 'firebase' ? 'supabase' : 'firebase';

  res.json({
    configuredProvider: supabaseServerReady ? 'supabase' : 'firebase',
    activeProvider,
    supabaseConfigured: supabaseServerReady,
    oauthProviders: ['google', 'github'],
    emailPasswordEnabled: true,
    emailPasswordBackend: activeProvider === 'supabase' ? 'supabase' : 'postgresql',
    passwordResetEnabled: true,
  });
});

publicRouter.get('/api/public/status', async (_req: Request, res: Response) => {
  const dbInfo = getDatabaseProviderInfo();
  const dbConfigured = dbInfo.mode !== 'unset';
  const dbStart = Date.now();
  let dbOk = false;
  let dbLatencyMs: number | null = null;
  let incidents: Array<typeof statusIncidents.$inferSelect> = [];

  if (dbConfigured) {
    try {
      await withTimeout(db.execute(sql`SELECT 1`), 4_000, 'Status DB probe');
      dbOk = true;
      dbLatencyMs = Date.now() - dbStart;
      incidents = await withTimeout(
        db.select().from(statusIncidents).orderBy(desc(statusIncidents.createdAt)).limit(20),
        4_000,
        'Status incidents query',
      );
    } catch (err) {
      console.warn('Status DB probe unavailable:', err instanceof Error ? err.message : err);
    }
  }

  const providers = getAllProviderHealth();
  const anyLiveProvider = providers.some((p) => p.liveCapable && p.configured);
  const razorpayReady = Boolean(process.env['RAZORPAY_KEY_ID'] && process.env['RAZORPAY_KEY_SECRET']);
  const paddleReady = Boolean(process.env['PADDLE_API_KEY']);

  const activeIncidents = incidents.filter((inc) => inc.status.toLowerCase() !== 'resolved');
  const severityRank: Record<string, number> = {
    operational: 0,
    awaiting_configuration: 0,
    maintenance: 1,
    degraded: 2,
    partial_outage: 3,
    major_outage: 4,
  };
  const normalizeIncidentSeverity = (raw: string): string => {
    const s = raw.toLowerCase().trim();
    if (s === 'minor' || s === 'warning') return 'degraded';
    if (s === 'major') return 'partial_outage';
    if (s === 'critical' || s === 'outage') return 'major_outage';
    if (s in severityRank) return s;
    return 'degraded';
  };

  const applyIncidents = (
    base: { group: string; name: string; status: string; detail: string },
    keywords: string[],
  ) => {
    let status = base.status;
    let detail = base.detail;
    const matched = activeIncidents.filter((inc) => {
      const hay = `${inc.component} ${inc.title}`.toLowerCase();
      return hay.includes('all') || keywords.some((kw) => hay.includes(kw));
    });
    for (const inc of matched) {
      const sev = normalizeIncidentSeverity(inc.severity);
      if ((severityRank[sev] ?? 0) > (severityRank[status] ?? 0)) {
        status = sev;
      }
    }
    if (matched.length > 0) {
      detail = `${base.detail} Active incident: ${matched[0]!.title} (${matched[0]!.status}).`;
    }
    return { ...base, status, detail };
  };

  const components = [
    applyIncidents(
      {
        group: 'VARKYRO Application',
        name: 'REST API & Web Console',
        status: 'operational',
        detail: 'Responding to HTTP requests.',
      },
      ['api', 'console', 'web', 'auth', 'dashboard'],
    ),
    applyIncidents(
      {
        group: 'VARKYRO Application',
        name: dbInfo.label,
        status: !dbConfigured ? 'not_configured' : dbOk ? 'operational' : 'degraded',
        detail: !dbConfigured
          ? 'Database environment variables are not configured yet. Public pages show sample preview data until PostgreSQL is connected.'
          : dbOk
          ? `Connected (${dbLatencyMs} ms query latency).`
          : 'PostgreSQL did not respond within the health-check window. Public pages display clearly labeled preview data until connectivity recovers.',
      },
      ['database', 'postgres', 'sql', 'db'],
    ),
    applyIncidents(
      {
        group: 'VARKYRO Application',
        name: 'Durable Queue & Sending Worker',
        status: !dbConfigured ? 'awaiting_configuration' : dbOk ? 'operational' : 'degraded',
        detail: !dbConfigured
          ? 'Awaiting PostgreSQL configuration before queue jobs can be persisted.'
          : dbOk
          ? 'Backed by PostgreSQL queue_jobs table with lease recovery.'
          : 'Waiting for database availability.',
      },
      ['queue', 'worker', 'job', 'outbox', 'webhook'],
    ),
    applyIncidents(
      {
        group: 'VARKYRO Application',
        name: 'DNS Verification Engine',
        status: 'operational',
        detail: 'Node DNS resolver with Cloudflare DNS-over-HTTPS fallback.',
      },
      ['dns', 'domain', 'dkim', 'spf', 'dmarc'],
    ),
    applyIncidents(
      {
        group: 'External Delivery Providers',
        name: 'Live Outbound Email Delivery',
        status: anyLiveProvider ? 'operational' : 'awaiting_configuration',
        detail: anyLiveProvider
          ? 'At least one live delivery adapter (SMTP or Resend) is configured.'
          : 'No live provider credentials configured yet. Test sandbox operates locally; live sends require SMTP or Resend env vars.',
      },
      ['email', 'delivery', 'smtp', 'resend', 'provider', 'inbound'],
    ),
    applyIncidents(
      {
        group: 'External Payment Gateways',
        name: 'Billing Checkouts (Razorpay / Paddle)',
        status: razorpayReady || paddleReady ? 'operational' : 'awaiting_configuration',
        detail:
          razorpayReady || paddleReady
            ? `Configured: ${[razorpayReady ? 'Razorpay' : null, paddleReady ? 'Paddle' : null].filter(Boolean).join(', ')}.`
            : 'Proposed gateways awaiting merchant approval and server credentials.',
      },
      ['billing', 'payment', 'razorpay', 'paddle', 'checkout'],
    ),
  ];

  let overallStatus = 'operational';
  for (const comp of components) {
    if (comp.group !== 'VARKYRO Application') continue;
    if ((severityRank[comp.status] ?? 0) > (severityRank[overallStatus] ?? 0)) {
      overallStatus = comp.status;
    }
  }
  for (const inc of activeIncidents) {
    const sev = normalizeIncidentSeverity(inc.severity);
    if ((severityRank[sev] ?? 0) > (severityRank[overallStatus] ?? 0)) {
      overallStatus = sev;
    }
  }

  res.json({
    checkedAt: new Date().toISOString(),
    overallStatus,
    activeIncidentCount: activeIncidents.length,
    components,
    providers,
    incidents,
  });
});

const contactSchema = z.object({
  name: z.string().trim().min(2).max(120),
  email: z.string().trim().email().max(200),
  company: z.string().trim().max(120).optional(),
  topic: z.string().trim().min(2).max(80).default('general'),
  message: z.string().trim().min(10).max(3000),
});

publicRouter.post('/api/public/contact', async (req: Request, res: Response) => {
  const rl = await checkRateLimitDurable(`contact:${req.ip}`, 10, 60_000 * 10);
  if (!rl.allowed) {
    res.setHeader('Retry-After', String(rl.retryAfterSeconds));
    res.status(429).json({ error: 'Too many submissions. Please wait a few minutes.' });
    return;
  }
  const parsed = contactSchema.safeParse(req.body);
  if (!parsed.success) {
    res.status(400).json({ error: parsed.error.issues[0]?.message || 'Invalid form input.' });
    return;
  }
  try {
    const [row] = await db
      .insert(contactInquiries)
      .values({
        name: parsed.data.name,
        email: parsed.data.email.toLowerCase(),
        company: parsed.data.company || null,
        topic: parsed.data.topic,
        message: parsed.data.message,
      })
      .returning({ id: contactInquiries.id, createdAt: contactInquiries.createdAt });
    res.status(201).json({
      id: row!.id,
      message: 'Your inquiry has been saved. Our team reviews submissions in the VARKYRO admin inbox.',
    });
  } catch (err) {
    console.error('Contact inquiry insert failed:', err);
    res.status(500).json({ error: 'Could not save your inquiry. Please try again.' });
  }
});

async function handleUnsubscribe(token: string) {
  const clean = token.trim();
  if (!clean || clean.length > 128) return null;
  const [contact] = await db
    .select()
    .from(contacts)
    .where(eq(contacts.unsubscribeToken, clean))
    .limit(1);
  if (!contact) return null;

  await db
    .update(contacts)
    .set({ consentStatus: 'unsubscribed', unsubscribedAt: new Date() })
    .where(eq(contacts.id, contact.id));

  await addSuppression({
    workspaceId: contact.workspaceId,
    scope: 'workspace',
    email: contact.email,
    reason: 'unsubscribe',
    source: 'unsubscribe_link',
  });

  await recordDeliveryEvent({
    workspaceId: contact.workspaceId,
    recipient: contact.email,
    eventType: 'unsubscribed',
    source: 'system',
    diagnostic: 'Recipient completed one-click unsubscribe.',
  });

  return contact.email;
}

publicRouter.get('/api/public/unsubscribe/:token', async (req: Request, res: Response) => {
  const rl = await checkRateLimitDurable(`unsub:${req.ip}`, 30, 60_000);
  if (!rl.allowed) {
    res.setHeader('Retry-After', String(rl.retryAfterSeconds));
    res.status(429).json({ error: 'Too many requests. Please wait a minute and retry.' });
    return;
  }
  try {
    const email = await handleUnsubscribe(String(req.params['token'] ?? ''));
    if (!email) {
      res.status(404).json({ error: 'Unsubscribe link is invalid or expired.' });
      return;
    }
    res.json({ ok: true, email, message: 'You have been unsubscribed and added to the suppression list.' });
  } catch (err) {
    console.error('Unsubscribe failed:', err);
    res.status(500).json({ error: 'Failed to process unsubscribe request.' });
  }
});

publicRouter.post('/api/public/unsubscribe/:token', async (req: Request, res: Response) => {
  const rl = await checkRateLimitDurable(`unsub:${req.ip}`, 30, 60_000);
  if (!rl.allowed) {
    res.setHeader('Retry-After', String(rl.retryAfterSeconds));
    res.status(429).json({ error: 'Too many requests. Please wait a minute and retry.' });
    return;
  }
  try {
    const email = await handleUnsubscribe(String(req.params['token'] ?? ''));
    if (!email) {
      res.status(404).json({ error: 'Unsubscribe link is invalid or expired.' });
      return;
    }
    res.json({ ok: true, email });
  } catch (err) {
    console.error('One-click unsubscribe failed:', err);
    res.status(500).json({ error: 'Failed to process unsubscribe request.' });
  }
});

publicRouter.get('/v1/openapi.json', (_req: Request, res: Response) => {
  res.json(buildOpenApiSpec(resolvePublicSiteUrl()));
});

// Signed Resend provider webhook ingestion
publicRouter.post('/v1/webhooks/provider/resend', async (req: RawBodyRequest, res: Response) => {
  if (!process.env['RESEND_WEBHOOK_SECRET']) {
    res.status(503).json({ error: 'RESEND_WEBHOOK_SECRET is not configured on the server.' });
    return;
  }
  const rawBody = req.rawBody ?? JSON.stringify(req.body ?? {});
  if (!resendProvider.verifyWebhook(req.headers, rawBody)) {
    res.status(401).json({ error: 'Invalid webhook signature.' });
    return;
  }
  const events = resendProvider.parseWebhook(req.body);
  let processed = 0;
  for (const ev of events) {
    if (!ev.providerMessageId) continue;
    const [msg] = await db
      .select({ id: messages.id, workspaceId: messages.workspaceId })
      .from(messages)
      .where(eq(messages.providerMessageId, ev.providerMessageId))
      .limit(1);
    if (!msg) continue;
    await recordDeliveryEvent({
      workspaceId: msg.workspaceId,
      messageId: msg.id,
      recipient: ev.recipient,
      eventType: ev.eventType,
      source: 'resend',
      providerEventId: ev.providerEventId,
      diagnostic: ev.diagnostic,
      occurredAt: ev.occurredAt,
    });
    processed++;
  }
  res.json({ ok: true, processed });
});

// Signed inbound email webhook ingestion
const inboundSchema = z.object({
  from: z.string().min(3).max(320),
  to: z.string().min(3).max(320),
  subject: z.string().max(500).optional(),
  text: z.string().max(500_000).optional(),
  html: z.string().max(1_000_000).optional(),
  headers: z.record(z.string(), z.string()).optional(),
  attachments: z
    .array(z.object({ filename: z.string(), contentType: z.string(), sizeBytes: z.number().int().nonnegative() }))
    .max(20)
    .optional(),
  spamVerdict: z.string().max(40).optional(),
});

publicRouter.post('/v1/inbound/receive', async (req: RawBodyRequest, res: Response) => {
  const secret = process.env['INBOUND_WEBHOOK_SECRET']?.trim();
  if (!secret) {
    res.status(503).json({ error: 'INBOUND_WEBHOOK_SECRET is not configured on the server.' });
    return;
  }
  const sig = String(req.headers['x-varkyro-inbound-signature'] ?? '').replace(/^sha256=/, '');
  const rawBody = req.rawBody ?? JSON.stringify(req.body ?? {});
  if (!sig || !timingSafeEqualHex(sig, hmacSha256Hex(secret, rawBody))) {
    res.status(401).json({ error: 'Invalid inbound webhook signature.' });
    return;
  }
  const parsed = inboundSchema.safeParse(req.body);
  if (!parsed.success) {
    res.status(400).json({ error: parsed.error.issues[0]?.message || 'Invalid inbound payload.' });
    return;
  }
  const toDomain = extractDomainFromEmail(parsed.data.to);
  if (!toDomain) {
    res.status(400).json({ error: 'Invalid recipient address.' });
    return;
  }
  const [dom] = await db
    .select()
    .from(domains)
    .where(and(eq(domains.domain, toDomain), eq(domains.status, 'verified')))
    .limit(1);
  if (!dom) {
    res.status(404).json({ error: `No verified inbound domain found for ${toDomain}.` });
    return;
  }

  const sizeBytes = Buffer.byteLength((parsed.data.text ?? '') + (parsed.data.html ?? ''), 'utf8');
  const [saved] = await db
    .insert(inboundMessages)
    .values({
      workspaceId: dom.workspaceId,
      domainId: dom.id,
      fromAddress: extractEmailAddress(parsed.data.from),
      toAddress: extractEmailAddress(parsed.data.to),
      subject: parsed.data.subject || '(no subject)',
      textBody: parsed.data.text || null,
      htmlBody: parsed.data.html || null,
      headers: parsed.data.headers ?? {},
      attachments: parsed.data.attachments ?? [],
      spamVerdict: parsed.data.spamVerdict || 'unverified',
      sizeBytes,
      threadId: parsed.data.headers?.['in-reply-to'] || parsed.data.headers?.['message-id'] || null,
    })
    .returning();

  await recordUsage({
    workspaceId: dom.workspaceId,
    metric: 'inbound_email',
    environment: 'live',
    source: 'inbound_webhook',
    idempotencyKey: `inb:${saved!.id}`,
  });

  await recordDeliveryEvent({
    workspaceId: dom.workspaceId,
    recipient: saved!.toAddress,
    eventType: 'inbound_received',
    source: 'webhook',
    diagnostic: `Received inbound email from ${saved!.fromAddress} (${sizeBytes} bytes).`,
    metadata: { inboundId: saved!.id, from: saved!.fromAddress, subject: saved!.subject },
  });

  res.status(202).json({ ok: true, id: saved!.id });
});

publicRouter.post('/v1/inbound/mime', async (req: Request, res: Response) => {
  const rawMime = typeof req.body === 'string' ? req.body : String(req.body?.mime ?? req.body?.raw ?? '');
  if (!rawMime.trim()) {
    res.status(400).json({ error: 'MIME body is required.' });
    return;
  }
  const parsed = InboundEngine.parseMime(rawMime);
  const result = await InboundEngine.processInbound(parsed);
  res.status(result.ok ? 202 : 400).json({
    ok: result.ok,
    id: result.id,
    status: result.status,
    spamVerdict: parsed.spamVerdict,
    from: parsed.from,
    to: parsed.to,
    subject: parsed.subject,
    error: result.error,
  });
});

// Signed Razorpay webhook reconciliation
publicRouter.post('/v1/webhooks/payment/razorpay', async (req: RawBodyRequest, res: Response) => {
  const secret = process.env['RAZORPAY_WEBHOOK_SECRET']?.trim();
  if (!secret) {
    res.status(503).json({ error: 'RAZORPAY_WEBHOOK_SECRET is not configured.' });
    return;
  }
  const sig = String(req.headers['x-razorpay-signature'] ?? '');
  const rawBody = req.rawBody ?? JSON.stringify(req.body ?? {});
  if (!sig || !timingSafeEqualHex(sig, hmacSha256Hex(secret, rawBody))) {
    res.status(401).json({ error: 'Invalid Razorpay signature.' });
    return;
  }
  const event = req.body as {
    event?: string;
    payload?: { payment?: { entity?: { id?: string; order_id?: string; status?: string; notes?: { workspaceId?: string; planId?: string } } } };
  };
  const entity = event.payload?.payment?.entity;
  if (event.event === 'payment.captured' && entity?.id && entity.order_id) {
    await db.transaction(async (tx) => {
      const [inv] = await tx
        .select()
        .from(invoices)
        .where(eq(invoices.providerInvoiceId, entity.order_id!))
        .limit(1);
      if (!inv) return;
      const plan = PLANS.find((p) => p.id === inv.planId);
      if (!plan) return;
      await tx.update(invoices).set({ status: 'paid' }).where(eq(invoices.id, inv.id));
      await tx
        .update(payments)
        .set({ status: 'paid', providerPaymentId: entity.id!, verifiedAt: new Date() })
        .where(eq(payments.invoiceId, inv.id));
      await tx
        .update(workspaces)
        .set({ planId: plan.id, monthlyQuota: plan.monthlyQuota, retentionDays: plan.retentionDays })
        .where(eq(workspaces.id, inv.workspaceId));
    });
  } else if (event.event === 'payment.failed' && entity?.order_id) {
    await db.transaction(async (tx) => {
      const [inv] = await tx
        .select()
        .from(invoices)
        .where(eq(invoices.providerInvoiceId, entity.order_id!))
        .limit(1);
      if (!inv || inv.status === 'paid') return;
      await tx.update(invoices).set({ status: 'failed' }).where(eq(invoices.id, inv.id));
      await tx
        .update(payments)
        .set({
          status: 'failed',
          ...(entity.id ? { providerPaymentId: entity.id } : {}),
        })
        .where(eq(payments.invoiceId, inv.id));
    });
  }
  res.json({ ok: true });
});

publicRouter.get('/robots.txt', (_req: Request, res: Response) => {
  const baseUrl = resolvePublicSiteUrl();
  res.type('text/plain; charset=utf-8').send(
    [
      '# VARKYRO — robots.txt',
      `# Official website: ${baseUrl}`,
      '',
      'User-agent: *',
      'Allow: /',
      'Allow: /v1/openapi.json',
      'Allow: /llms.txt',
      'Allow: /sitemap.xml',
      '',
      'Disallow: /dashboard',
      'Disallow: /dashboard/',
      'Disallow: /admin',
      'Disallow: /admin/',
      'Disallow: /login',
      'Disallow: /signup',
      'Disallow: /auth/',
      'Disallow: /unsubscribe/',
      'Disallow: /api/',
      'Disallow: /v1/',
      'Disallow: /healthz',
      'Disallow: /readyz',
      'Disallow: /assets/aistudio/',
      '',
      `Sitemap: ${baseUrl}/sitemap.xml`,
      '',
    ].join('\n'),
  );
});

publicRouter.get('/sitemap.xml', (_req: Request, res: Response) => {
  const baseUrl = resolvePublicSiteUrl();
  const lastmod = '2026-12-16';
  const entries: Array<{ loc: string; changefreq: string; priority: string }> = [
    { loc: '/', changefreq: 'weekly', priority: '1.0' },
    { loc: '/products', changefreq: 'weekly', priority: '0.9' },
    { loc: '/integrations', changefreq: 'weekly', priority: '0.9' },
    { loc: '/developers', changefreq: 'weekly', priority: '0.8' },
    { loc: '/docs', changefreq: 'weekly', priority: '0.9' },
    { loc: '/pricing', changefreq: 'weekly', priority: '0.8' },
    { loc: '/security', changefreq: 'monthly', priority: '0.8' },
    { loc: '/status', changefreq: 'daily', priority: '0.7' },
    { loc: '/about', changefreq: 'monthly', priority: '0.6' },
    { loc: '/contact', changefreq: 'monthly', priority: '0.6' },
    { loc: '/legal/terms', changefreq: 'yearly', priority: '0.3' },
    { loc: '/legal/privacy', changefreq: 'yearly', priority: '0.3' },
    { loc: '/legal/aup', changefreq: 'yearly', priority: '0.3' },
    ...ALL_SERVICES.map((s) => ({ loc: `/products/${s.slug}`, changefreq: 'monthly', priority: '0.7' })),
    ...INTEGRATIONS.map((i) => ({ loc: `/integrations/${i.slug}`, changefreq: 'monthly', priority: '0.6' })),
  ];
  const urls = entries
    .map(
      (e) =>
        `  <url>\n    <loc>${baseUrl}${e.loc}</loc>\n    <lastmod>${lastmod}</lastmod>\n    <changefreq>${e.changefreq}</changefreq>\n    <priority>${e.priority}</priority>\n  </url>`,
    )
    .join('\n');
  res
    .type('application/xml; charset=utf-8')
    .send(`<?xml version="1.0" encoding="UTF-8"?>\n<urlset xmlns="http://www.sitemaps.org/schemas/sitemap/0.9">\n${urls}\n</urlset>\n`);
});

let cachedLlmsTxt: string | null = null;
publicRouter.get('/llms.txt', (_req: Request, res: Response) => {
  if (cachedLlmsTxt === null) {
    const candidates = [
      path.resolve(process.cwd(), 'public', 'llms.txt'),
      path.resolve(process.cwd(), 'dist', 'llms.txt'),
    ];
    for (const candidate of candidates) {
      if (fs.existsSync(candidate)) {
        try {
          cachedLlmsTxt = fs.readFileSync(candidate, 'utf8');
          break;
        } catch {
          // try next candidate
        }
      }
    }
    if (cachedLlmsTxt === null) {
      cachedLlmsTxt = `# VARKYRO\n\nOfficial website: ${resolvePublicSiteUrl()}\nOpenAPI: ${resolvePublicSiteUrl()}/v1/openapi.json\nSitemap: ${resolvePublicSiteUrl()}/sitemap.xml\n`;
    }
  }
  res.type('text/plain; charset=utf-8').send(cachedLlmsTxt);
});
