import crypto from 'node:crypto';
import { Router, type Response } from 'express';
import { and, asc, count, desc, eq, gte, inArray, isNull, sql } from 'drizzle-orm';
import { z } from 'zod';
import { db } from '../db/index.ts';
import {
  apiKeys,
  auditLogs,
  automationRuns,
  automations,
  campaigns,
  contacts,
  deliveryEvents,
  dnsChecks,
  domains,
  inboundMessages,
  invoices,
  messageRecipients,
  messages,
  otpCodes,
  payments,
  queueJobs,
  segments,
  senderIdentities,
  smtpCredentials,
  supportTickets,
  suppressions,
  templates,
  userSessions,
  users,
  webhookAttempts,
  webhookEndpoints,
  workspaceMembers,
  workspaces,
  type AutomationStep,
} from '../db/schema.ts';
import { requireAuth, requireWorkspace, type AuthRequest } from '../middleware/auth.ts';
import { PLANS, RBAC_ROLES, REGIONS } from '../shared/catalog.ts';
import {
  decryptString,
  encryptString,
  extractDomainFromEmail,
  extractEmailAddress,
  extractTemplateVariables,
  generateApiKey,
  generateDkimKeyPair,
  generateNumericOtp,
  generateRecoveryCodes,
  generateSlug,
  generateTotpSecret,
  generateWebhookSecret,
  getMailDomainSuffix,
  hashSecretScrypt,
  isUuid,
  isValidEmailSyntax,
  parseCsv,
  sanitizeCsvCell,
  sha256Hex,
  timingSafeEqualHex,
  validatePublicDomain,
  validatePublicWebhookUrl,
  verifyTotpCode,
} from './crypto.ts';
import { verifyDomainDns, verifyEmailAddressRisk } from './dns.ts';
import { getMonthlyEmailUsage, getUsageBreakdown, recordUsage, writeAuditLog } from './audit.ts';
import { getAllProviderHealth, smtpProvider } from './email-providers.ts';
import {
  addSuppression,
  enqueueAutomationsForTrigger,
  recordDeliveryEvent,
  runWorkerTick,
  scheduleWorkerDrain,
  submitEmail,
} from './email-engine.ts';
import { enqueueDeletionTombstone } from './sync-reconciler.ts';
import { HostingerApiManager } from './integrations-hostinger.ts';
import { IntegrationsManager } from './integrations-manager.ts';
import { InboundEngine } from './inbound-engine.ts';

export const appRouter = Router();
appRouter.use(requireAuth);
appRouter.param('id', (_req, res, next, value: string) => {
  if (!isUuid(String(value))) {
    res.status(400).json({ error: 'Invalid resource identifier.', code: 'INVALID_ID' });
    return;
  }
  next();
});

// --- Account & Session ---
appRouter.get('/me', async (req: AuthRequest, res: Response) => {
  const user = req.authUser!;
  const memberships = await db
    .select({
      id: workspaces.id,
      name: workspaces.name,
      slug: workspaces.slug,
      planId: workspaces.planId,
      monthlyQuota: workspaces.monthlyQuota,
      status: workspaces.status,
      region: workspaces.region,
      billingCurrency: workspaces.billingCurrency,
      overagePolicy: workspaces.overagePolicy,
      retentionDays: workspaces.retentionDays,
      role: workspaceMembers.role,
    })
    .from(workspaceMembers)
    .innerJoin(workspaces, eq(workspaceMembers.workspaceId, workspaces.id))
    .where(eq(workspaceMembers.userId, user.id))
    .orderBy(asc(workspaces.createdAt));

  const [fullUser] = await db.select().from(users).where(eq(users.id, user.id)).limit(1);

  res.json({
    user: {
      id: user.id,
      email: user.email,
      fullName: fullUser?.fullName ?? null,
      isPlatformAdmin: user.isPlatformAdmin,
      mfaEnabled: Boolean(fullUser?.mfaEnabled),
      notificationPrefs: fullUser?.notificationPrefs ?? { securityAlerts: true, bounceAlerts: true, billingNotices: true },
      createdAt: fullUser?.createdAt,
    },
    workspaces: memberships,
  });
});

appRouter.patch('/me', async (req: AuthRequest, res: Response) => {
  const body = req.body as { fullName?: string; notificationPrefs?: { securityAlerts?: boolean; bounceAlerts?: boolean; billingNotices?: boolean } };
  const updates: Partial<typeof users.$inferInsert> = {};
  if (typeof body.fullName === 'string') updates.fullName = body.fullName.trim().slice(0, 120) || null;
  if (body.notificationPrefs && typeof body.notificationPrefs === 'object') {
    updates.notificationPrefs = {
      securityAlerts: Boolean(body.notificationPrefs.securityAlerts),
      bounceAlerts: Boolean(body.notificationPrefs.bounceAlerts),
      billingNotices: Boolean(body.notificationPrefs.billingNotices),
    };
  }
  const [updated] = await db.update(users).set(updates).where(eq(users.id, req.authUser!.id)).returning();
  res.json({ fullName: updated?.fullName, notificationPrefs: updated?.notificationPrefs });
});

appRouter.get('/me/sessions', async (req: AuthRequest, res: Response) => {
  const rows = await db
    .select()
    .from(userSessions)
    .where(eq(userSessions.userId, req.authUser!.id))
    .orderBy(desc(userSessions.lastSeenAt))
    .limit(20);
  res.json({ sessions: rows });
});

appRouter.post('/me/sessions/:id/revoke', async (req: AuthRequest, res: Response) => {
  await db
    .update(userSessions)
    .set({ revokedAt: new Date() })
    .where(and(eq(userSessions.id, String(req.params['id'] ?? '')), eq(userSessions.userId, req.authUser!.id)));
  res.json({ ok: true });
});

appRouter.post('/me/mfa/setup', async (req: AuthRequest, res: Response) => {
  const secret = generateTotpSecret();
  await db
    .update(users)
    .set({ mfaSecretEnc: encryptString(secret), mfaEnabled: false })
    .where(eq(users.id, req.authUser!.id));
  const issuer = 'VARKYRO';
  const otpauthUrl = `otpauth://totp/${issuer}:${encodeURIComponent(req.authUser!.email)}?secret=${secret}&issuer=${issuer}&digits=6&period=30`;
  res.json({ secret, otpauthUrl });
});

appRouter.post('/me/mfa/verify', async (req: AuthRequest, res: Response) => {
  const code = String((req.body as { code?: string })?.code ?? '').trim();
  const [u] = await db.select().from(users).where(eq(users.id, req.authUser!.id)).limit(1);
  if (!u?.mfaSecretEnc) {
    res.status(400).json({ error: 'Start MFA setup first.' });
    return;
  }
  const secret = decryptString(u.mfaSecretEnc);
  if (!verifyTotpCode(secret, code)) {
    res.status(400).json({ error: 'Invalid 6-digit authenticator code.' });
    return;
  }
  const recovery = generateRecoveryCodes(8);
  await db
    .update(users)
    .set({ mfaEnabled: true, mfaRecoveryHashes: recovery.hashed })
    .where(eq(users.id, u.id));
  await writeAuditLog({
    actorUserId: u.id,
    actorEmail: u.email,
    action: 'user.mfa.enabled',
    resource: 'user',
    resourceId: u.id,
    ip: req.ip,
  });
  res.json({ mfaEnabled: true, recoveryCodes: recovery.plain });
});

appRouter.post('/me/mfa/disable', async (req: AuthRequest, res: Response) => {
  await db
    .update(users)
    .set({ mfaEnabled: false, mfaSecretEnc: null, mfaRecoveryHashes: [] })
    .where(eq(users.id, req.authUser!.id));
  await writeAuditLog({
    actorUserId: req.authUser!.id,
    actorEmail: req.authUser!.email,
    action: 'user.mfa.disabled',
    resource: 'user',
    resourceId: req.authUser!.id,
    ip: req.ip,
  });
  res.json({ mfaEnabled: false });
});

appRouter.get('/me/export', async (req: AuthRequest, res: Response) => {
  const [u] = await db
    .select({ id: users.id, email: users.email, fullName: users.fullName, createdAt: users.createdAt, notificationPrefs: users.notificationPrefs })
    .from(users)
    .where(eq(users.id, req.authUser!.id))
    .limit(1);
  const memberships = await db
    .select({ workspaceId: workspaceMembers.workspaceId, role: workspaceMembers.role, createdAt: workspaceMembers.createdAt })
    .from(workspaceMembers)
    .where(eq(workspaceMembers.userId, req.authUser!.id));
  res.setHeader('Content-Disposition', 'attachment; filename="varkyro-account-export.json"');
  res.json({ exportedAt: new Date().toISOString(), profile: u, memberships });
});

appRouter.post('/me/delete', async (req: AuthRequest, res: Response) => {
  const confirm = String((req.body as { confirmEmail?: string })?.confirmEmail ?? '').trim().toLowerCase();
  if (confirm !== req.authUser!.email.toLowerCase()) {
    res.status(400).json({ error: 'Type your exact account email to confirm deactivation.' });
    return;
  }
  await db.update(users).set({ status: 'deleted' }).where(eq(users.id, req.authUser!.id));
  res.json({ ok: true });
});

// --- Workspaces ---
appRouter.post('/workspaces', async (req: AuthRequest, res: Response) => {
  const body = req.body as { name?: string; region?: string; billingCurrency?: string };
  const name = String(body?.name ?? '').trim();
  if (name.length < 2 || name.length > 80) {
    res.status(400).json({ error: 'Workspace name must be 2–80 characters.' });
    return;
  }
  const region = REGIONS.some((r) => r.id === body.region) ? String(body.region) : 'ap-south-1';
  const currency = ['INR', 'USD', 'GBP', 'AED', 'SAR', 'JPY', 'PKR'].includes(String(body.billingCurrency))
    ? String(body.billingCurrency)
    : 'INR';

  const created = await db.transaction(async (tx) => {
    const [ws] = await tx
      .insert(workspaces)
      .values({
        ownerId: req.authUser!.id,
        name,
        slug: generateSlug(name),
        region,
        billingCurrency: currency,
        planId: 'free',
        monthlyQuota: 1000,
      })
      .returning();
    await tx.insert(workspaceMembers).values({
      workspaceId: ws!.id,
      userId: req.authUser!.id,
      email: req.authUser!.email,
      role: 'Owner',
      status: 'active',
    });
    return ws!;
  });

  res.status(201).json({ workspace: { ...created, role: 'Owner' } });
});

appRouter.patch('/workspaces/current', requireWorkspace(['Owner', 'Admin']), async (req: AuthRequest, res: Response) => {
  const ws = req.workspace!;
  const body = req.body as { name?: string; region?: string };
  const updates: Partial<typeof workspaces.$inferInsert> = {};
  if (body.name && body.name.trim().length >= 2) updates.name = body.name.trim().slice(0, 80);
  if (body.region && REGIONS.some((r) => r.id === body.region)) updates.region = body.region;
  const [updated] = await db.update(workspaces).set(updates).where(eq(workspaces.id, ws.id)).returning();
  res.json({ workspace: updated });
});

// --- Overview ---
appRouter.get('/overview', requireWorkspace(), async (req: AuthRequest, res: Response) => {
  const ws = req.workspace!;
  const env = req.query['env'] === 'live' ? 'live' : 'test';
  const [usage, stateRows, domainRows, keyRows, recentMsgs, recentLogs, queueDepth] = await Promise.all([
    getUsageBreakdown(ws.id),
    db
      .select({ status: messages.status, total: count() })
      .from(messages)
      .where(and(eq(messages.workspaceId, ws.id), eq(messages.environment, env)))
      .groupBy(messages.status),
    db
      .select({ id: domains.id, domain: domains.domain, status: domains.status, lastCheckedAt: domains.lastCheckedAt })
      .from(domains)
      .where(eq(domains.workspaceId, ws.id))
      .orderBy(desc(domains.createdAt)),
    db
      .select({ id: apiKeys.id, name: apiKeys.name, prefix: apiKeys.prefix, environment: apiKeys.environment, lastUsedAt: apiKeys.lastUsedAt })
      .from(apiKeys)
      .where(and(eq(apiKeys.workspaceId, ws.id), isNull(apiKeys.revokedAt)))
      .orderBy(desc(apiKeys.createdAt)),
    db
      .select({
        id: messages.id,
        fromAddress: messages.fromAddress,
        subject: messages.subject,
        status: messages.status,
        recipientCount: messages.recipientCount,
        providerName: messages.providerName,
        safeErrorCode: messages.safeErrorCode,
        createdAt: messages.createdAt,
      })
      .from(messages)
      .where(and(eq(messages.workspaceId, ws.id), eq(messages.environment, env)))
      .orderBy(desc(messages.createdAt))
      .limit(8),
    db
      .select()
      .from(auditLogs)
      .where(eq(auditLogs.workspaceId, ws.id))
      .orderBy(desc(auditLogs.createdAt))
      .limit(8),
    db
      .select({ total: count() })
      .from(queueJobs)
      .where(and(eq(queueJobs.workspaceId, ws.id), inArray(queueJobs.status, ['pending', 'retry_scheduled', 'leased']))),
  ]);

  const states: Record<string, number> = {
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
    states[r.status] = Number(r.total);
    totalMessages += Number(r.total);
  }

  const onboarding = [
    { id: 'account', label: 'Create account & workspace', done: true },
    { id: 'domain', label: 'Add a sending domain', done: domainRows.length > 0 },
    { id: 'dns', label: 'Verify domain DNS records', done: domainRows.some((d) => d.status === 'verified') },
    { id: 'apikey', label: 'Create a scoped API key', done: keyRows.length > 0 },
    { id: 'send', label: 'Send a test message', done: totalMessages > 0 },
  ];

  res.json({
    environment: env,
    workspace: ws,
    usage,
    totalMessages,
    states,
    queueDepth: Number(queueDepth[0]?.total ?? 0),
    domains: domainRows,
    apiKeys: keyRows,
    recentMessages: recentMsgs,
    recentAudit: recentLogs,
    onboarding,
    providers: getAllProviderHealth(),
  });
});

// --- Worker manual drain ---
appRouter.post('/worker/drain', requireWorkspace(['Owner', 'Admin', 'Developer']), async (_req: AuthRequest, res: Response) => {
  const processed = await runWorkerTick(10);
  res.json({ processed });
});

// --- Emails ---
appRouter.get('/emails', requireWorkspace(), async (req: AuthRequest, res: Response) => {
  const ws = req.workspace!;
  const env = req.query['env'] === 'live' ? 'live' : 'test';
  const statusFilter = String(req.query['status'] ?? '').trim();
  const rows = await db
    .select()
    .from(messages)
    .where(
      statusFilter
        ? and(eq(messages.workspaceId, ws.id), eq(messages.environment, env), eq(messages.status, statusFilter))
        : and(eq(messages.workspaceId, ws.id), eq(messages.environment, env)),
    )
    .orderBy(desc(messages.createdAt))
    .limit(100);
  res.json({ messages: rows });
});

appRouter.get('/emails/:id', requireWorkspace(), async (req: AuthRequest, res: Response) => {
  const ws = req.workspace!;
  const [msg] = await db
    .select()
    .from(messages)
    .where(and(eq(messages.id, String(req.params['id'] ?? '')), eq(messages.workspaceId, ws.id)))
    .limit(1);
  if (!msg) {
    res.status(404).json({ error: 'Message not found.' });
    return;
  }
  const [recipients, events] = await Promise.all([
    db.select().from(messageRecipients).where(eq(messageRecipients.messageId, msg.id)),
    db.select().from(deliveryEvents).where(eq(deliveryEvents.messageId, msg.id)).orderBy(asc(deliveryEvents.occurredAt)),
  ]);
  res.json({ message: msg, recipients, events });
});

const uiSendSchema = z.object({
  environment: z.enum(['test', 'live']).default('test'),
  from: z.string().min(3).max(320),
  to: z.string().min(3).max(1000),
  replyTo: z.string().max(320).optional(),
  subject: z.string().max(500).optional(),
  html: z.string().max(262_144).optional(),
  text: z.string().max(262_144).optional(),
  templateId: z.string().uuid().optional().nullable(),
  variables: z.record(z.string(), z.string()).optional(),
  scheduledFor: z.string().optional().nullable(),
  idempotencyKey: z.string().max(128).optional(),
});

appRouter.post('/emails/send', requireWorkspace(['Owner', 'Admin', 'Developer', 'Marketer']), async (req: AuthRequest, res: Response) => {
  const ws = req.workspace!;
  const parsed = uiSendSchema.safeParse(req.body);
  if (!parsed.success) {
    res.status(400).json({ error: parsed.error.issues[0]?.message || 'Invalid email form.' });
    return;
  }
  const recipients = parsed.data.to
    .split(/[,;\n]+/)
    .map((s) => s.trim())
    .filter(Boolean);
  const outcome = await submitEmail({
    workspaceId: ws.id,
    environment: parsed.data.environment,
    from: parsed.data.from,
    to: recipients,
    replyTo: parsed.data.replyTo || null,
    subject: parsed.data.subject,
    html: parsed.data.html || null,
    text: parsed.data.text || null,
    templateId: parsed.data.templateId || null,
    variables: parsed.data.variables,
    scheduledFor: parsed.data.scheduledFor || null,
    idempotencyKey: parsed.data.idempotencyKey || null,
    source: 'dashboard',
  });
  if (!outcome.ok) {
    res.status(outcome.httpStatus).json({ error: outcome.message, code: outcome.code });
    return;
  }
  await writeAuditLog({
    workspaceId: ws.id,
    actorUserId: req.authUser!.id,
    actorEmail: req.authUser!.email,
    action: 'email.submitted',
    resource: 'message',
    resourceId: outcome.messageId,
    metadata: { environment: outcome.environment, recipientCount: outcome.recipientCount },
    ip: req.ip,
  });
  res.status(202).json(outcome);
});

appRouter.post('/emails/:id/cancel', requireWorkspace(['Owner', 'Admin', 'Developer']), async (req: AuthRequest, res: Response) => {
  const ws = req.workspace!;
  const [msg] = await db
    .select()
    .from(messages)
    .where(and(eq(messages.id, String(req.params['id'] ?? '')), eq(messages.workspaceId, ws.id)))
    .limit(1);
  if (!msg || !['accepted_by_api', 'queued', 'deferred'].includes(msg.status)) {
    res.status(400).json({ error: 'Message cannot be cancelled in its current state.' });
    return;
  }
  await db
    .update(queueJobs)
    .set({ status: 'cancelled', updatedAt: new Date() })
    .where(and(eq(queueJobs.payloadRef, msg.id), inArray(queueJobs.status, ['pending', 'retry_scheduled'])));
  await recordDeliveryEvent({
    workspaceId: ws.id,
    messageId: msg.id,
    eventType: 'cancelled',
    source: 'system',
    diagnostic: `Cancelled by ${req.authUser!.email}.`,
  });
  res.json({ ok: true });
});

appRouter.post('/emails/:id/retry', requireWorkspace(['Owner', 'Admin', 'Developer']), async (req: AuthRequest, res: Response) => {
  const ws = req.workspace!;
  const [msg] = await db
    .select()
    .from(messages)
    .where(and(eq(messages.id, String(req.params['id'] ?? '')), eq(messages.workspaceId, ws.id)))
    .limit(1);
  if (!msg || !['failed', 'deferred'].includes(msg.status)) {
    res.status(400).json({ error: 'Only failed or deferred messages can be manually retried.' });
    return;
  }
  await db.insert(queueJobs).values({
    workspaceId: ws.id,
    jobType: 'send_email',
    payloadRef: msg.id,
    payload: { messageId: msg.id },
    status: 'pending',
    maxAttempts: 3,
  });
  await recordDeliveryEvent({
    workspaceId: ws.id,
    messageId: msg.id,
    eventType: 'queued',
    source: 'system',
    diagnostic: `Manual replay requested by ${req.authUser!.email}.`,
  });
  scheduleWorkerDrain();
  res.json({ ok: true });
});

// --- OTP Studio ---
appRouter.post('/otp/send', requireWorkspace(['Owner', 'Admin', 'Developer']), async (req: AuthRequest, res: Response) => {
  const ws = req.workspace!;
  const body = req.body as { recipient?: string; from?: string; environment?: 'test' | 'live'; purpose?: string };
  const recipient = String(body?.recipient ?? '').trim().toLowerCase();
  const from = String(body?.from ?? '').trim();
  const env = body?.environment === 'live' ? 'live' : 'test';
  if (!isValidEmailSyntax(recipient) || !isValidEmailSyntax(from)) {
    res.status(400).json({ error: 'Valid recipient and sender email addresses are required.' });
    return;
  }
  const code = generateNumericOtp(6);
  const expiresAt = new Date(Date.now() + 600_000);
  const sendOutcome = await submitEmail({
    workspaceId: ws.id,
    environment: env,
    from,
    to: [recipient],
    subject: `Your verification code: ${code}`,
    text: `Your VARKYRO verification code is ${code}. Expires in 10 minutes.`,
    html: `<p>Your verification code is <strong style="font-family:monospace;font-size:20px;letter-spacing:4px;">${code}</strong>. Expires in 10 minutes.</p>`,
    source: 'otp_studio',
  });
  if (!sendOutcome.ok) {
    res.status(sendOutcome.httpStatus).json({ error: sendOutcome.message });
    return;
  }
  await db.insert(otpCodes).values({
    workspaceId: ws.id,
    recipient,
    purpose: String(body?.purpose ?? 'verification').slice(0, 60),
    codeHash: sha256Hex(code),
    expiresAt,
    messageId: sendOutcome.messageId,
  });
  await recordUsage({ workspaceId: ws.id, metric: 'otp_send', environment: env, source: 'otp_studio' });
  res.status(202).json({
    messageId: sendOutcome.messageId,
    expiresAt: expiresAt.toISOString(),
    sandboxPreviewCode: env === 'test' ? code : undefined,
  });
});

appRouter.post('/otp/verify', requireWorkspace(['Owner', 'Admin', 'Developer']), async (req: AuthRequest, res: Response) => {
  const ws = req.workspace!;
  const body = req.body as { recipient?: string; code?: string };
  const recipient = String(body?.recipient ?? '').trim().toLowerCase();
  const code = String(body?.code ?? '').trim();
  const [latest] = await db
    .select()
    .from(otpCodes)
    .where(and(eq(otpCodes.workspaceId, ws.id), eq(otpCodes.recipient, recipient), isNull(otpCodes.consumedAt)))
    .orderBy(desc(otpCodes.createdAt))
    .limit(1);
  if (!latest || latest.expiresAt.getTime() < Date.now()) {
    res.status(400).json({ verified: false, error: 'OTP invalid or expired.' });
    return;
  }
  if (latest.attempts >= latest.maxAttempts) {
    res.status(429).json({ verified: false, error: 'Max attempts reached.' });
    return;
  }
  const matched = timingSafeEqualHex(latest.codeHash, sha256Hex(code));
  await db
    .update(otpCodes)
    .set({ attempts: latest.attempts + 1, consumedAt: matched ? new Date() : null })
    .where(eq(otpCodes.id, latest.id));
  res.status(matched ? 200 : 400).json({
    verified: matched,
    error: matched ? undefined : 'Incorrect code.',
  });
});

// --- Domains & Real DNS Verification ---
appRouter.get('/domains', requireWorkspace(), async (req: AuthRequest, res: Response) => {
  const ws = req.workspace!;
  const rows = await db.select().from(domains).where(eq(domains.workspaceId, ws.id)).orderBy(desc(domains.createdAt));
  res.json({ domains: rows.map((d) => ({ ...d, dkimPrivateKeyEnc: undefined })) });
});

appRouter.post('/domains', requireWorkspace(['Owner', 'Admin', 'Developer']), async (req: AuthRequest, res: Response) => {
  const ws = req.workspace!;
  const body = req.body as { domain?: string; purpose?: string; region?: string };
  const safeDomain = validatePublicDomain(String(body?.domain ?? ''));
  if (!safeDomain) {
    res.status(400).json({ error: 'Enter a valid public domain hostname (no IP addresses or localhost).' });
    return;
  }
  const plan = PLANS.find((p) => p.id === ws.planId) ?? PLANS[0]!;
  const existingCount = await db.select({ total: count() }).from(domains).where(eq(domains.workspaceId, ws.id));
  if (Number(existingCount[0]?.total ?? 0) >= plan.maxDomains) {
    res.status(403).json({ error: `Your ${plan.name} plan allows up to ${plan.maxDomains} domain(s).` });
    return;
  }
  const purpose = ['sending', 'inbound', 'both'].includes(String(body.purpose)) ? String(body.purpose) : 'both';
  const region = REGIONS.some((r) => r.id === body.region) ? String(body.region) : ws.region;
  const mailSuffix = getMailDomainSuffix();
  const ownershipToken = `varkyro-verify=${crypto.randomBytes(18).toString('hex')}`;
  const dkimSelector = `vrk${crypto.randomBytes(3).toString('hex')}`;
  const dkim = generateDkimKeyPair();

  try {
    const [created] = await db
      .insert(domains)
      .values({
        workspaceId: ws.id,
        domain: safeDomain,
        purpose,
        region,
        ownershipToken,
        dkimSelector,
        dkimPublicKey: dkim.publicKeyDns,
        dkimPrivateKeyEnc: dkim.privateKeyEnc,
        spfExpected: `v=spf1 include:${mailSuffix} ~all`,
        dmarcExpected: `v=DMARC1; p=none; rua=mailto:dmarc@${safeDomain}`,
        mxExpected: `10 inbound.${mailSuffix}`,
      })
      .returning();
    await writeAuditLog({
      workspaceId: ws.id,
      actorUserId: req.authUser!.id,
      actorEmail: req.authUser!.email,
      action: 'domain.created',
      resource: 'domain',
      resourceId: created!.id,
      metadata: { domain: safeDomain },
      ip: req.ip,
    });
    res.status(201).json({ domain: { ...created, dkimPrivateKeyEnc: undefined } });
  } catch {
    res.status(409).json({ error: `Domain ${safeDomain} already exists in this workspace.` });
  }
});

appRouter.get('/domains/:id', requireWorkspace(), async (req: AuthRequest, res: Response) => {
  const ws = req.workspace!;
  const [dom] = await db
    .select()
    .from(domains)
    .where(and(eq(domains.id, String(req.params['id'] ?? '')), eq(domains.workspaceId, ws.id)))
    .limit(1);
  if (!dom) {
    res.status(404).json({ error: 'Domain not found.' });
    return;
  }
  const checks = await db
    .select()
    .from(dnsChecks)
    .where(eq(dnsChecks.domainId, dom.id))
    .orderBy(desc(dnsChecks.checkedAt))
    .limit(30);
  res.json({ domain: { ...dom, dkimPrivateKeyEnc: undefined }, checks });
});

appRouter.post('/domains/:id/verify', requireWorkspace(['Owner', 'Admin', 'Developer']), async (req: AuthRequest, res: Response) => {
  const ws = req.workspace!;
  const [dom] = await db
    .select()
    .from(domains)
    .where(and(eq(domains.id, String(req.params['id'] ?? '')), eq(domains.workspaceId, ws.id)))
    .limit(1);
  if (!dom) {
    res.status(404).json({ error: 'Domain not found.' });
    return;
  }
  const result = await verifyDomainDns(dom);
  await db.insert(dnsChecks).values(
    result.checks.map((c) => ({
      domainId: dom.id,
      workspaceId: ws.id,
      recordType: c.recordType,
      host: c.host,
      expectedValue: c.expectedValue,
      observedValue: c.observedValue,
      resolver: c.resolver,
      result: c.result,
      diagnostic: c.diagnostic,
      durationMs: c.durationMs,
    })),
  );
  const [updated] = await db
    .update(domains)
    .set({
      ownershipStatus: result.ownershipStatus,
      dkimStatus: result.dkimStatus,
      spfStatus: result.spfStatus,
      dmarcStatus: result.dmarcStatus,
      mxStatus: result.mxStatus,
      status: dom.status === 'suspended' ? 'suspended' : result.overallStatus,
      lastCheckedAt: new Date(),
      verifiedAt: result.overallStatus === 'verified' ? new Date() : null,
    })
    .where(eq(domains.id, dom.id))
    .returning();
  await writeAuditLog({
    workspaceId: ws.id,
    actorUserId: req.authUser!.id,
    actorEmail: req.authUser!.email,
    action: 'domain.verified_check',
    resource: 'domain',
    resourceId: dom.id,
    metadata: { overallStatus: result.overallStatus },
    ip: req.ip,
  });
  res.json({ domain: { ...updated, dkimPrivateKeyEnc: undefined }, checks: result.checks });
});

appRouter.delete('/domains/:id', requireWorkspace(['Owner', 'Admin']), async (req: AuthRequest, res: Response) => {
  const ws = req.workspace!;
  const domainId = String(req.params['id'] ?? '');
  const deleted = await db
    .delete(domains)
    .where(and(eq(domains.id, domainId), eq(domains.workspaceId, ws.id)))
    .returning({ id: domains.id });
  if (deleted.length > 0) {
    await enqueueDeletionTombstone('domain', domainId, ws.id);
    await writeAuditLog({
      workspaceId: ws.id,
      actorUserId: req.authUser!.id,
      actorEmail: req.authUser!.email,
      action: 'domain.deleted',
      resource: 'domain',
      resourceId: domainId,
      ip: req.ip,
    });
  }
  res.json({ ok: true });
});

// --- Hostinger Real API Permission & DNS Sync ---
appRouter.post('/domains/:id/hostinger/verify-permission', requireWorkspace(['Owner', 'Admin', 'Developer']), async (req: AuthRequest, res: Response) => {
  const ws = req.workspace!;
  const [dom] = await db
    .select()
    .from(domains)
    .where(and(eq(domains.id, String(req.params['id'] ?? '')), eq(domains.workspaceId, ws.id)))
    .limit(1);
  if (!dom) {
    res.status(404).json({ error: 'Domain not found.' });
    return;
  }
  const apiToken = req.body?.apiToken ? String(req.body.apiToken).trim() : undefined;
  const result = await HostingerApiManager.verifyPermission(apiToken, dom.domain);
  res.json(result);
});

appRouter.post('/domains/:id/hostinger/sync-records', requireWorkspace(['Owner', 'Admin', 'Developer']), async (req: AuthRequest, res: Response) => {
  const ws = req.workspace!;
  const [dom] = await db
    .select()
    .from(domains)
    .where(and(eq(domains.id, String(req.params['id'] ?? '')), eq(domains.workspaceId, ws.id)))
    .limit(1);
  if (!dom) {
    res.status(404).json({ error: 'Domain not found.' });
    return;
  }
  const apiToken = String(req.body?.apiToken ?? '').trim() || process.env['HOSTINGER_API_TOKEN']?.trim();
  if (!apiToken) {
    res.status(400).json({ error: 'Hostinger API token is required to insert DNS records.' });
    return;
  }

  // Insert SPF record
  const spfRes = await HostingerApiManager.insertDnsRecord(apiToken, dom.domain, {
    type: 'TXT',
    name: '@',
    content: dom.spfExpected,
  });

  // Insert DMARC record
  const dmarcRes = await HostingerApiManager.insertDnsRecord(apiToken, dom.domain, {
    type: 'TXT',
    name: '_dmarc',
    content: dom.dmarcExpected,
  });

  // Insert DKIM record
  const dkimRes = await HostingerApiManager.insertDnsRecord(apiToken, dom.domain, {
    type: 'TXT',
    name: `${dom.dkimSelector}._domainkey`,
    content: `v=DKIM1; k=rsa; p=${dom.dkimPublicKey}`,
  });

  res.json({
    ok: spfRes.ok || dmarcRes.ok || dkimRes.ok,
    results: { spf: spfRes, dmarc: dmarcRes, dkim: dkimRes },
  });
});

// --- Multi-Provider Live Connection Testing ---
appRouter.post('/integrations/:provider/test', requireWorkspace(['Owner', 'Admin', 'Developer']), async (req: AuthRequest, res: Response) => {
  const provider = String(req.params['provider'] ?? '').toLowerCase();
  const body = req.body as { token?: string; apiKey?: string; domain?: string };

  let status;
  switch (provider) {
    case 'hostinger':
      status = await IntegrationsManager.testHostinger(body.token, body.domain);
      break;
    case 'cloudflare':
      status = await IntegrationsManager.testCloudflare(body.token);
      break;
    case 'resend':
      status = await IntegrationsManager.testResend(body.apiKey);
      break;
    case 'smtp':
      status = await IntegrationsManager.testSmtp();
      break;
    default:
      status = IntegrationsManager.getProviderReadiness(provider);
      break;
  }
  res.json(status);
});

// --- API Keys ---
appRouter.get('/api-keys', requireWorkspace(['Owner', 'Admin', 'Developer']), async (req: AuthRequest, res: Response) => {
  const ws = req.workspace!;
  const rows = await db
    .select({
      id: apiKeys.id,
      name: apiKeys.name,
      environment: apiKeys.environment,
      prefix: apiKeys.prefix,
      scopes: apiKeys.scopes,
      lastUsedAt: apiKeys.lastUsedAt,
      revokedAt: apiKeys.revokedAt,
      createdAt: apiKeys.createdAt,
    })
    .from(apiKeys)
    .where(eq(apiKeys.workspaceId, ws.id))
    .orderBy(desc(apiKeys.createdAt));
  res.json({ apiKeys: rows });
});

const ALLOWED_API_KEY_SCOPES = new Set([
  'emails:send',
  'emails:read',
  'domains:read',
  'domains:manage',
  'webhooks:manage',
  'otp:manage',
  'usage:read',
  'events:read',
  'keys:manage',
]);

appRouter.post('/api-keys', requireWorkspace(['Owner', 'Admin', 'Developer']), async (req: AuthRequest, res: Response) => {
  const ws = req.workspace!;
  const body = req.body as { name?: string; environment?: 'test' | 'live'; scopes?: string[] };
  const name = String(body?.name ?? '').trim();
  if (!name || name.length > 80) {
    res.status(400).json({ error: 'API key name must be 1–80 characters.' });
    return;
  }
  const env = body.environment === 'live' ? 'live' : 'test';
  const rawScopes = Array.isArray(body.scopes) && body.scopes.length ? body.scopes.map((s) => String(s).trim()) : ['emails:send', 'emails:read'];
  const invalidScopes = rawScopes.filter((s) => !ALLOWED_API_KEY_SCOPES.has(s));
  if (invalidScopes.length > 0) {
    res.status(400).json({ error: `Unsupported API key scope(s): ${invalidScopes.slice(0, 5).join(', ')}` });
    return;
  }
  const scopes = Array.from(new Set(rawScopes));
  const generated = generateApiKey(env);
  const [row] = await db
    .insert(apiKeys)
    .values({
      workspaceId: ws.id,
      createdBy: req.authUser!.id,
      name,
      environment: env,
      prefix: generated.prefix,
      hashedSecret: generated.hashedSecret,
      scopes,
    })
    .returning();
  await writeAuditLog({
    workspaceId: ws.id,
    actorUserId: req.authUser!.id,
    actorEmail: req.authUser!.email,
    action: 'api_key.created',
    resource: 'api_key',
    resourceId: row!.id,
    metadata: { environment: env, prefix: generated.prefix },
    ip: req.ip,
  });
  res.status(201).json({
    apiKey: { id: row!.id, name: row!.name, environment: row!.environment, prefix: row!.prefix, scopes: row!.scopes, createdAt: row!.createdAt },
    secretOnce: generated.fullKey,
  });
});

appRouter.post('/api-keys/:id/revoke', requireWorkspace(['Owner', 'Admin', 'Developer']), async (req: AuthRequest, res: Response) => {
  const ws = req.workspace!;
  await db
    .update(apiKeys)
    .set({ revokedAt: new Date() })
    .where(and(eq(apiKeys.id, String(req.params['id'] ?? '')), eq(apiKeys.workspaceId, ws.id)));
  await writeAuditLog({
    workspaceId: ws.id,
    actorUserId: req.authUser!.id,
    actorEmail: req.authUser!.email,
    action: 'api_key.revoked',
    resource: 'api_key',
    resourceId: String(req.params['id'] ?? ''),
    ip: req.ip,
  });
  res.json({ ok: true });
});

appRouter.post('/api-keys/:id/rotate', requireWorkspace(['Owner', 'Admin', 'Developer']), async (req: AuthRequest, res: Response) => {
  const ws = req.workspace!;
  const keyId = String(req.params['id'] ?? '');
  const now = new Date();
  const rotated = await db.transaction(async (tx) => {
    const [existing] = await tx
      .select()
      .from(apiKeys)
      .where(and(eq(apiKeys.id, keyId), eq(apiKeys.workspaceId, ws.id), isNull(apiKeys.revokedAt)))
      .limit(1);
    if (!existing) return null;
    const env = existing.environment === 'live' ? 'live' : 'test';
    const generated = generateApiKey(env);
    const validScopes = Array.isArray(existing.scopes)
      ? existing.scopes.map((s) => String(s).trim()).filter((s) => ALLOWED_API_KEY_SCOPES.has(s))
      : [];
    const scopes = validScopes.length ? Array.from(new Set(validScopes)) : ['emails:send', 'emails:read'];
    await tx.update(apiKeys).set({ revokedAt: now }).where(eq(apiKeys.id, existing.id));
    const [created] = await tx
      .insert(apiKeys)
      .values({
        workspaceId: ws.id,
        createdBy: req.authUser!.id,
        name: existing.name,
        environment: env,
        prefix: generated.prefix,
        hashedSecret: generated.hashedSecret,
        scopes,
      })
      .returning();
    return { existing, created: created!, fullKey: generated.fullKey };
  });
  if (!rotated) {
    res.status(404).json({ error: 'Active API key not found.' });
    return;
  }
  await writeAuditLog({
    workspaceId: ws.id,
    actorUserId: req.authUser!.id,
    actorEmail: req.authUser!.email,
    action: 'api_key.rotated',
    resource: 'api_key',
    resourceId: rotated.created.id,
    metadata: {
      previousKeyId: rotated.existing.id,
      previousPrefix: rotated.existing.prefix,
      newPrefix: rotated.created.prefix,
      environment: rotated.created.environment,
    },
    ip: req.ip,
  });
  res.status(201).json({
    apiKey: {
      id: rotated.created.id,
      name: rotated.created.name,
      environment: rotated.created.environment,
      prefix: rotated.created.prefix,
      scopes: rotated.created.scopes,
      createdAt: rotated.created.createdAt,
    },
    secretOnce: rotated.fullKey,
    revokedKeyId: rotated.existing.id,
  });
});

// --- SMTP Credentials ---
appRouter.get('/smtp-credentials', requireWorkspace(['Owner', 'Admin', 'Developer']), async (req: AuthRequest, res: Response) => {
  const ws = req.workspace!;
  const rows = await db
    .select({
      id: smtpCredentials.id,
      label: smtpCredentials.label,
      username: smtpCredentials.username,
      environment: smtpCredentials.environment,
      rateLimitPerMin: smtpCredentials.rateLimitPerMin,
      status: smtpCredentials.status,
      lastUsedAt: smtpCredentials.lastUsedAt,
      revokedAt: smtpCredentials.revokedAt,
      createdAt: smtpCredentials.createdAt,
    })
    .from(smtpCredentials)
    .where(eq(smtpCredentials.workspaceId, ws.id))
    .orderBy(desc(smtpCredentials.createdAt));
  res.json({
    credentials: rows,
    upstreamHealth: smtpProvider.getHealth(),
    relayGuidance: {
      host: process.env['SMTP_HOST']?.trim() || `smtp.${getMailDomainSuffix()} (requires TCP ingress)`,
      ports: [587, 465],
      tls: 'STARTTLS (587) / Implicit TLS (465)',
      upstreamConfigured: Boolean(process.env['SMTP_HOST']?.trim()),
    },
  });
});

appRouter.post('/smtp-credentials', requireWorkspace(['Owner', 'Admin', 'Developer']), async (req: AuthRequest, res: Response) => {
  const ws = req.workspace!;
  const body = req.body as { label?: string; environment?: 'test' | 'live'; rateLimitPerMin?: number };
  const label = String(body?.label ?? '').trim();
  if (!label || label.length > 80) {
    res.status(400).json({ error: 'Label is required.' });
    return;
  }
  const env = body.environment === 'live' ? 'live' : 'test';
  const username = `vrk_smtp_${env}_${crypto.randomBytes(6).toString('hex')}`;
  const password = crypto.randomBytes(20).toString('base64url');
  const [row] = await db
    .insert(smtpCredentials)
    .values({
      workspaceId: ws.id,
      createdBy: req.authUser!.id,
      label,
      username,
      hashedPassword: hashSecretScrypt(password),
      environment: env,
      rateLimitPerMin: Math.max(1, Math.min(1000, Number(body.rateLimitPerMin ?? 60))),
    })
    .returning();
  await writeAuditLog({
    workspaceId: ws.id,
    actorUserId: req.authUser!.id,
    actorEmail: req.authUser!.email,
    action: 'smtp_credential.created',
    resource: 'smtp_credential',
    resourceId: row!.id,
  });
  res.status(201).json({ credential: { ...row, hashedPassword: undefined }, passwordOnce: password });
});

appRouter.post('/smtp-credentials/:id/revoke', requireWorkspace(['Owner', 'Admin', 'Developer']), async (req: AuthRequest, res: Response) => {
  const ws = req.workspace!;
  await db
    .update(smtpCredentials)
    .set({ status: 'revoked', revokedAt: new Date() })
    .where(and(eq(smtpCredentials.id, String(req.params['id'] ?? '')), eq(smtpCredentials.workspaceId, ws.id)));
  res.json({ ok: true });
});

appRouter.post('/smtp-credentials/test', requireWorkspace(['Owner', 'Admin', 'Developer']), async (_req: AuthRequest, res: Response) => {
  const result = await smtpProvider.verifyConnection();
  res.status(result.ok ? 200 : 400).json(result);
});

// --- Templates ---
appRouter.get('/templates', requireWorkspace(), async (req: AuthRequest, res: Response) => {
  const rows = await db
    .select()
    .from(templates)
    .where(eq(templates.workspaceId, req.workspace!.id))
    .orderBy(desc(templates.updatedAt));
  res.json({ templates: rows });
});

appRouter.post('/templates', requireWorkspace(['Owner', 'Admin', 'Developer', 'Marketer']), async (req: AuthRequest, res: Response) => {
  const ws = req.workspace!;
  const body = req.body as { name?: string; slug?: string; subject?: string; htmlBody?: string; textBody?: string; status?: string };
  if (!body.name?.trim() || !body.subject?.trim() || !body.htmlBody?.trim()) {
    res.status(400).json({ error: 'Name, subject, and HTML body are required.' });
    return;
  }
  const slug = (body.slug?.trim() || body.name.trim())
    .toLowerCase()
    .replace(/[^a-z0-9-_]+/g, '-')
    .replace(/^-+|-+$/g, '')
    .slice(0, 64);
  const variables = extractTemplateVariables(body.subject, body.htmlBody, body.textBody);
  try {
    const [created] = await db
      .insert(templates)
      .values({
        workspaceId: ws.id,
        createdBy: req.authUser!.id,
        name: body.name.trim().slice(0, 100),
        slug,
        subject: body.subject.trim().slice(0, 300),
        htmlBody: body.htmlBody,
        textBody: body.textBody || null,
        variables,
        status: body.status === 'published' ? 'published' : 'draft',
      })
      .returning();
    res.status(201).json({ template: created });
  } catch {
    res.status(409).json({ error: `Template slug "${slug}" already exists.` });
  }
});

appRouter.patch('/templates/:id', requireWorkspace(['Owner', 'Admin', 'Developer', 'Marketer']), async (req: AuthRequest, res: Response) => {
  const ws = req.workspace!;
  const body = req.body as { name?: string; subject?: string; htmlBody?: string; textBody?: string; status?: string };
  const [existing] = await db
    .select()
    .from(templates)
    .where(and(eq(templates.id, String(req.params['id'] ?? '')), eq(templates.workspaceId, ws.id)))
    .limit(1);
  if (!existing) {
    res.status(404).json({ error: 'Template not found.' });
    return;
  }
  const nextSubject = body.subject?.trim() || existing.subject;
  const nextHtml = body.htmlBody ?? existing.htmlBody;
  const nextText = body.textBody !== undefined ? body.textBody : existing.textBody;
  const [updated] = await db
    .update(templates)
    .set({
      name: body.name?.trim().slice(0, 100) || existing.name,
      subject: nextSubject,
      htmlBody: nextHtml,
      textBody: nextText,
      variables: extractTemplateVariables(nextSubject, nextHtml, nextText),
      version: existing.version + 1,
      status: ['draft', 'published', 'archived'].includes(String(body.status)) ? String(body.status) : existing.status,
      updatedAt: new Date(),
    })
    .where(eq(templates.id, existing.id))
    .returning();
  res.json({ template: updated });
});

appRouter.delete('/templates/:id', requireWorkspace(['Owner', 'Admin', 'Developer']), async (req: AuthRequest, res: Response) => {
  await db.delete(templates).where(and(eq(templates.id, String(req.params['id'] ?? '')), eq(templates.workspaceId, req.workspace!.id)));
  res.json({ ok: true });
});

// --- Contacts & Segments ---
appRouter.get('/contacts', requireWorkspace(), async (req: AuthRequest, res: Response) => {
  const rows = await db
    .select()
    .from(contacts)
    .where(eq(contacts.workspaceId, req.workspace!.id))
    .orderBy(desc(contacts.createdAt))
    .limit(500);
  res.json({ contacts: rows });
});

appRouter.post('/contacts', requireWorkspace(['Owner', 'Admin', 'Developer', 'Marketer']), async (req: AuthRequest, res: Response) => {
  const ws = req.workspace!;
  const body = req.body as { email?: string; firstName?: string; lastName?: string; consentStatus?: string; consentSource?: string; tags?: string[] };
  if (!body.email || !isValidEmailSyntax(body.email)) {
    res.status(400).json({ error: 'Valid email address is required.' });
    return;
  }
  const email = extractEmailAddress(body.email);
  const consentStatus = ['subscribed', 'unsubscribed', 'unknown'].includes(String(body.consentStatus))
    ? String(body.consentStatus)
    : 'subscribed';
  const tags = Array.isArray(body.tags) ? body.tags.map((t) => String(t).trim()).filter(Boolean).slice(0, 20) : [];

  const [row] = await db
    .insert(contacts)
    .values({
      workspaceId: ws.id,
      email,
      firstName: body.firstName?.trim().slice(0, 80) || null,
      lastName: body.lastName?.trim().slice(0, 80) || null,
      consentStatus,
      consentSource: body.consentSource?.trim().slice(0, 120) || 'manual_dashboard',
      consentAt: consentStatus === 'subscribed' ? new Date() : null,
      tags,
      unsubscribeToken: crypto.randomBytes(20).toString('base64url'),
    })
    .onConflictDoUpdate({
      target: [contacts.workspaceId, contacts.email],
      set: {
        firstName: body.firstName?.trim().slice(0, 80) || undefined,
        lastName: body.lastName?.trim().slice(0, 80) || undefined,
        consentStatus,
        tags,
      },
    })
    .returning();

  await enqueueAutomationsForTrigger(ws.id, 'contact_created', {
    contactId: row!.id,
    email: row!.email,
    first_name: row!.firstName ?? '',
    last_name: row!.lastName ?? '',
  });
  res.status(201).json({ contact: row });
});

appRouter.post('/contacts/import', requireWorkspace(['Owner', 'Admin', 'Marketer']), async (req: AuthRequest, res: Response) => {
  const ws = req.workspace!;
  const csv = String((req.body as { csv?: string })?.csv ?? '');
  const consentSource = String((req.body as { consentSource?: string })?.consentSource ?? 'csv_import').slice(0, 120);
  const rows = parseCsv(csv).slice(0, 1000);
  let imported = 0;
  let skipped = 0;
  for (const r of rows) {
    const email = extractEmailAddress(r['email'] ?? '');
    if (!isValidEmailSyntax(email)) {
      skipped++;
      continue;
    }
    const status = r['consent_status'] === 'subscribed' || r['consent'] === 'subscribed' ? 'subscribed' : 'unknown';
    const tags = (r['tags'] ?? '')
      .split(/[;|]+/)
      .map((t) => t.trim())
      .filter(Boolean);
    await db
      .insert(contacts)
      .values({
        workspaceId: ws.id,
        email,
        firstName: r['first_name'] || r['firstname'] || null,
        lastName: r['last_name'] || r['lastname'] || null,
        consentStatus: status,
        consentSource,
        consentAt: status === 'subscribed' ? new Date() : null,
        tags,
        unsubscribeToken: crypto.randomBytes(20).toString('base64url'),
      })
      .onConflictDoNothing();
    imported++;
  }
  res.json({ imported, skipped });
});

appRouter.get('/contacts/export', requireWorkspace(['Owner', 'Admin', 'Marketer']), async (req: AuthRequest, res: Response) => {
  const rows = await db.select().from(contacts).where(eq(contacts.workspaceId, req.workspace!.id)).orderBy(asc(contacts.email));
  const header = 'email,first_name,last_name,consent_status,consent_source,tags,created_at';
  const lines = rows.map((c) =>
    [
      sanitizeCsvCell(c.email),
      sanitizeCsvCell(c.firstName),
      sanitizeCsvCell(c.lastName),
      sanitizeCsvCell(c.consentStatus),
      sanitizeCsvCell(c.consentSource),
      sanitizeCsvCell((c.tags ?? []).join('|')),
      sanitizeCsvCell(c.createdAt.toISOString()),
    ].join(','),
  );
  res.setHeader('Content-Type', 'text/csv; charset=utf-8');
  res.setHeader('Content-Disposition', 'attachment; filename="varkyro-contacts.csv"');
  res.send([header, ...lines].join('\n'));
});

appRouter.delete('/contacts/:id', requireWorkspace(['Owner', 'Admin', 'Marketer']), async (req: AuthRequest, res: Response) => {
  await db.delete(contacts).where(and(eq(contacts.id, String(req.params['id'] ?? '')), eq(contacts.workspaceId, req.workspace!.id)));
  res.json({ ok: true });
});

appRouter.post('/verify-email', requireWorkspace(), async (req: AuthRequest, res: Response) => {
  const email = String((req.body as { email?: string })?.email ?? '').trim();
  const result = await verifyEmailAddressRisk(email);
  await recordUsage({ workspaceId: req.workspace!.id, metric: 'email_verify', source: 'dashboard' });
  res.json(result);
});

appRouter.get('/segments', requireWorkspace(), async (req: AuthRequest, res: Response) => {
  const ws = req.workspace!;
  const [segs, allContacts] = await Promise.all([
    db.select().from(segments).where(eq(segments.workspaceId, ws.id)).orderBy(desc(segments.createdAt)),
    db.select().from(contacts).where(eq(contacts.workspaceId, ws.id)),
  ]);
  const enriched = segs.map((s) => {
    const memberCount = allContacts.filter((c) => {
      if (s.rules.consentStatus && c.consentStatus !== s.rules.consentStatus) return false;
      if (s.rules.tag && !(c.tags ?? []).includes(s.rules.tag)) return false;
      if (s.rules.emailContains && !c.email.toLowerCase().includes(s.rules.emailContains.toLowerCase())) return false;
      return true;
    }).length;
    return { ...s, memberCount };
  });
  res.json({ segments: enriched });
});

appRouter.post('/segments', requireWorkspace(['Owner', 'Admin', 'Marketer']), async (req: AuthRequest, res: Response) => {
  const body = req.body as { name?: string; description?: string; rules?: { consentStatus?: string; tag?: string; emailContains?: string } };
  if (!body.name?.trim()) {
    res.status(400).json({ error: 'Segment name is required.' });
    return;
  }
  const [created] = await db
    .insert(segments)
    .values({
      workspaceId: req.workspace!.id,
      name: body.name.trim().slice(0, 80),
      description: body.description?.trim().slice(0, 200) || null,
      rules: {
        consentStatus: body.rules?.consentStatus || undefined,
        tag: body.rules?.tag?.trim() || undefined,
        emailContains: body.rules?.emailContains?.trim() || undefined,
      },
    })
    .returning();
  res.status(201).json({ segment: created });
});

appRouter.delete('/segments/:id', requireWorkspace(['Owner', 'Admin', 'Marketer']), async (req: AuthRequest, res: Response) => {
  await db.delete(segments).where(and(eq(segments.id, String(req.params['id'] ?? '')), eq(segments.workspaceId, req.workspace!.id)));
  res.json({ ok: true });
});

// --- Campaigns ---
appRouter.get('/campaigns', requireWorkspace(), async (req: AuthRequest, res: Response) => {
  const rows = await db
    .select()
    .from(campaigns)
    .where(eq(campaigns.workspaceId, req.workspace!.id))
    .orderBy(desc(campaigns.createdAt));
  res.json({ campaigns: rows });
});

appRouter.post('/campaigns', requireWorkspace(['Owner', 'Admin', 'Marketer']), async (req: AuthRequest, res: Response) => {
  const ws = req.workspace!;
  const body = req.body as {
    name?: string;
    segmentId?: string | null;
    templateId?: string | null;
    environment?: 'test' | 'live';
    fromAddress?: string;
    subject?: string;
    htmlBody?: string;
    textBody?: string;
    scheduledFor?: string | null;
  };
  if (!body.name?.trim() || !body.fromAddress?.trim() || !body.subject?.trim() || !body.htmlBody?.trim()) {
    res.status(400).json({ error: 'Name, sender, subject, and HTML body are required.' });
    return;
  }
  if (!isValidEmailSyntax(body.fromAddress)) {
    res.status(400).json({ error: 'Invalid sender email address.' });
    return;
  }
  const [created] = await db
    .insert(campaigns)
    .values({
      workspaceId: ws.id,
      createdBy: req.authUser!.id,
      name: body.name.trim().slice(0, 120),
      segmentId: body.segmentId || null,
      templateId: body.templateId || null,
      environment: body.environment === 'live' ? 'live' : 'test',
      fromAddress: body.fromAddress.trim(),
      subject: body.subject.trim(),
      htmlBody: body.htmlBody,
      textBody: body.textBody || null,
      scheduledFor: body.scheduledFor ? new Date(body.scheduledFor) : null,
      status: 'draft',
    })
    .returning();
  res.status(201).json({ campaign: created });
});

appRouter.post('/campaigns/:id/send', requireWorkspace(['Owner', 'Admin', 'Marketer']), async (req: AuthRequest, res: Response) => {
  const ws = req.workspace!;
  const [camp] = await db
    .select()
    .from(campaigns)
    .where(and(eq(campaigns.id, String(req.params['id'] ?? '')), eq(campaigns.workspaceId, ws.id)))
    .limit(1);
  if (!camp || !['draft', 'paused', 'scheduled'].includes(camp.status)) {
    res.status(400).json({ error: 'Campaign cannot be launched from its current state.' });
    return;
  }
  const runAt = camp.scheduledFor && camp.scheduledFor.getTime() > Date.now() ? camp.scheduledFor : new Date();
  await db
    .update(campaigns)
    .set({ status: runAt.getTime() > Date.now() + 5000 ? 'scheduled' : 'sending' })
    .where(eq(campaigns.id, camp.id));
  await db.insert(queueJobs).values({
    workspaceId: ws.id,
    jobType: 'send_campaign',
    payloadRef: camp.id,
    payload: { campaignId: camp.id },
    status: 'pending',
    runAt,
  });
  scheduleWorkerDrain();
  res.json({ ok: true });
});

appRouter.post('/campaigns/:id/pause', requireWorkspace(['Owner', 'Admin', 'Marketer']), async (req: AuthRequest, res: Response) => {
  await db
    .update(campaigns)
    .set({ status: 'paused' })
    .where(and(eq(campaigns.id, String(req.params['id'] ?? '')), eq(campaigns.workspaceId, req.workspace!.id)));
  res.json({ ok: true });
});

appRouter.post('/campaigns/:id/cancel', requireWorkspace(['Owner', 'Admin', 'Marketer']), async (req: AuthRequest, res: Response) => {
  await db
    .update(campaigns)
    .set({ status: 'cancelled' })
    .where(and(eq(campaigns.id, String(req.params['id'] ?? '')), eq(campaigns.workspaceId, req.workspace!.id)));
  await db
    .update(queueJobs)
    .set({ status: 'cancelled' })
    .where(and(eq(queueJobs.payloadRef, String(req.params['id'] ?? '')), eq(queueJobs.status, 'pending')));
  res.json({ ok: true });
});

appRouter.delete('/campaigns/:id', requireWorkspace(['Owner', 'Admin']), async (req: AuthRequest, res: Response) => {
  await db.delete(campaigns).where(and(eq(campaigns.id, String(req.params['id'] ?? '')), eq(campaigns.workspaceId, req.workspace!.id)));
  res.json({ ok: true });
});

// --- Automations ---
appRouter.get('/automations', requireWorkspace(), async (req: AuthRequest, res: Response) => {
  const ws = req.workspace!;
  const [autos, runs] = await Promise.all([
    db.select().from(automations).where(eq(automations.workspaceId, ws.id)).orderBy(desc(automations.createdAt)),
    db.select().from(automationRuns).where(eq(automationRuns.workspaceId, ws.id)).orderBy(desc(automationRuns.startedAt)).limit(40),
  ]);
  res.json({ automations: autos, runs });
});

appRouter.post('/automations', requireWorkspace(['Owner', 'Admin', 'Developer', 'Marketer']), async (req: AuthRequest, res: Response) => {
  const ws = req.workspace!;
  const body = req.body as { name?: string; description?: string; triggerType?: string; steps?: AutomationStep[] };
  if (!body.name?.trim()) {
    res.status(400).json({ error: 'Automation name is required.' });
    return;
  }
  const trigger = ['contact_created', 'message_bounced', 'inbound_received', 'manual'].includes(String(body.triggerType))
    ? String(body.triggerType)
    : 'contact_created';
  const steps = Array.isArray(body.steps) ? body.steps.slice(0, 20) : [];
  const [created] = await db
    .insert(automations)
    .values({
      workspaceId: ws.id,
      createdBy: req.authUser!.id,
      name: body.name.trim().slice(0, 100),
      description: body.description?.trim().slice(0, 240) || null,
      triggerType: trigger,
      steps,
      status: 'paused',
    })
    .returning();
  res.status(201).json({ automation: created });
});

appRouter.patch('/automations/:id', requireWorkspace(['Owner', 'Admin', 'Developer', 'Marketer']), async (req: AuthRequest, res: Response) => {
  const body = req.body as { status?: string; steps?: AutomationStep[]; name?: string };
  const updates: Partial<typeof automations.$inferInsert> = {};
  if (body.status && ['active', 'paused', 'draft'].includes(body.status)) updates.status = body.status;
  if (Array.isArray(body.steps)) updates.steps = body.steps.slice(0, 20);
  if (body.name?.trim()) updates.name = body.name.trim().slice(0, 100);
  const [updated] = await db
    .update(automations)
    .set(updates)
    .where(and(eq(automations.id, String(req.params['id'] ?? '')), eq(automations.workspaceId, req.workspace!.id)))
    .returning();
  res.json({ automation: updated });
});

appRouter.post('/automations/:id/run', requireWorkspace(['Owner', 'Admin', 'Developer', 'Marketer']), async (req: AuthRequest, res: Response) => {
  const ws = req.workspace!;
  const [auto] = await db
    .select()
    .from(automations)
    .where(and(eq(automations.id, String(req.params['id'] ?? '')), eq(automations.workspaceId, ws.id)))
    .limit(1);
  if (!auto) {
    res.status(404).json({ error: 'Automation not found.' });
    return;
  }
  const payload = (req.body as { payload?: Record<string, unknown> })?.payload ?? { email: req.authUser!.email };
  await db.insert(queueJobs).values({
    workspaceId: ws.id,
    jobType: 'run_automation',
    payloadRef: auto.id,
    payload: { automationId: auto.id, triggerPayload: payload, startStepIndex: 0 },
    status: 'pending',
  });
  scheduleWorkerDrain();
  res.status(202).json({ ok: true });
});

appRouter.delete('/automations/:id', requireWorkspace(['Owner', 'Admin']), async (req: AuthRequest, res: Response) => {
  await db.delete(automations).where(and(eq(automations.id, String(req.params['id'] ?? '')), eq(automations.workspaceId, req.workspace!.id)));
  res.json({ ok: true });
});

// --- Inbound Inbox ---
appRouter.get('/inbound', requireWorkspace(), async (req: AuthRequest, res: Response) => {
  const rows = await db
    .select()
    .from(inboundMessages)
    .where(eq(inboundMessages.workspaceId, req.workspace!.id))
    .orderBy(desc(inboundMessages.receivedAt))
    .limit(100);
  res.json({
    messages: rows,
    webhookSecretConfigured: Boolean(process.env['INBOUND_WEBHOOK_SECRET']),
  });
});

appRouter.post('/inbound/test-ingest', requireWorkspace(['Owner', 'Admin', 'Developer']), async (req: AuthRequest, res: Response) => {
  const ws = req.workspace!;
  const body = req.body as { from?: string; to?: string; subject?: string; text?: string };
  if (!body.from || !body.to) {
    res.status(400).json({ error: 'From and to addresses are required.' });
    return;
  }
  const [saved] = await db
    .insert(inboundMessages)
    .values({
      workspaceId: ws.id,
      fromAddress: extractEmailAddress(body.from),
      toAddress: extractEmailAddress(body.to),
      subject: body.subject?.trim() || '(sandbox inbound test)',
      textBody: body.text || 'Test inbound payload generated inside workspace sandbox.',
      spamVerdict: 'sandbox_local',
      sizeBytes: Buffer.byteLength(body.text || '', 'utf8'),
      headers: { 'x-varkyro-source': 'workspace-sandbox-test' },
    })
    .returning();
  await recordDeliveryEvent({
    workspaceId: ws.id,
    recipient: saved!.toAddress,
    eventType: 'inbound_received',
    source: 'sandbox',
    diagnostic: `Sandbox test inbound message recorded from ${saved!.fromAddress}.`,
    metadata: { inboundId: saved!.id, email: saved!.fromAddress, subject: saved!.subject },
  });
  res.status(201).json({ message: saved });
});

appRouter.post('/inbound/process-mime', requireWorkspace(['Owner', 'Admin', 'Developer']), async (req: AuthRequest, res: Response) => {
  const ws = req.workspace!;
  const rawMime = typeof req.body === 'string' ? req.body : String(req.body?.mime ?? req.body?.rawMime ?? '');
  if (!rawMime.trim()) {
    res.status(400).json({ error: 'Raw MIME RFC 822 string is required in "mime" field or body.' });
    return;
  }
  const parsed = InboundEngine.parseMime(rawMime);
  const result = await InboundEngine.processInbound(parsed, { workspaceId: ws.id, bypassDomainCheck: true });
  res.status(result.ok ? 201 : 400).json({ ok: result.ok, result, parsed });
});

appRouter.patch('/inbound/:id', requireWorkspace(), async (req: AuthRequest, res: Response) => {
  const isRead = Boolean((req.body as { isRead?: boolean })?.isRead);
  await db
    .update(inboundMessages)
    .set({ isRead })
    .where(and(eq(inboundMessages.id, String(req.params['id'] ?? '')), eq(inboundMessages.workspaceId, req.workspace!.id)));
  res.json({ ok: true });
});

appRouter.delete('/inbound/:id', requireWorkspace(['Owner', 'Admin', 'Developer']), async (req: AuthRequest, res: Response) => {
  await db.delete(inboundMessages).where(and(eq(inboundMessages.id, String(req.params['id'] ?? '')), eq(inboundMessages.workspaceId, req.workspace!.id)));
  res.json({ ok: true });
});

// --- Suppressions ---
appRouter.get('/suppressions', requireWorkspace(), async (req: AuthRequest, res: Response) => {
  const rows = await db
    .select()
    .from(suppressions)
    .where(and(eq(suppressions.workspaceId, req.workspace!.id), eq(suppressions.scope, 'workspace')))
    .orderBy(desc(suppressions.createdAt))
    .limit(200);
  res.json({ suppressions: rows });
});

appRouter.post('/suppressions', requireWorkspace(['Owner', 'Admin', 'Developer', 'Marketer']), async (req: AuthRequest, res: Response) => {
  const body = req.body as { email?: string; reason?: string };
  if (!body.email || !isValidEmailSyntax(body.email)) {
    res.status(400).json({ error: 'Valid email is required.' });
    return;
  }
  const reason = ['hard_bounce', 'complaint', 'unsubscribe', 'manual', 'policy'].includes(String(body.reason))
    ? String(body.reason)
    : 'manual';
  const row = await addSuppression({
    workspaceId: req.workspace!.id,
    scope: 'workspace',
    email: body.email,
    reason,
    source: `dashboard:${req.authUser!.email}`,
  });
  res.status(201).json({ suppression: row });
});

appRouter.delete('/suppressions/:id', requireWorkspace(['Owner', 'Admin']), async (req: AuthRequest, res: Response) => {
  await db
    .delete(suppressions)
    .where(and(eq(suppressions.id, String(req.params['id'] ?? '')), eq(suppressions.workspaceId, req.workspace!.id)));
  await writeAuditLog({
    workspaceId: req.workspace!.id,
    actorUserId: req.authUser!.id,
    actorEmail: req.authUser!.email,
    action: 'suppression.removed',
    resource: 'suppression',
    resourceId: String(req.params['id'] ?? ''),
  });
  res.json({ ok: true });
});

// --- Webhooks & Logs ---
appRouter.get('/webhooks', requireWorkspace(['Owner', 'Admin', 'Developer']), async (req: AuthRequest, res: Response) => {
  const ws = req.workspace!;
  const [endpoints, attempts] = await Promise.all([
    db
      .select({
        id: webhookEndpoints.id,
        url: webhookEndpoints.url,
        description: webhookEndpoints.description,
        secretPrefix: webhookEndpoints.secretPrefix,
        enabled: webhookEndpoints.enabled,
        eventFilters: webhookEndpoints.eventFilters,
        createdAt: webhookEndpoints.createdAt,
      })
      .from(webhookEndpoints)
      .where(eq(webhookEndpoints.workspaceId, ws.id))
      .orderBy(desc(webhookEndpoints.createdAt)),
    db
      .select()
      .from(webhookAttempts)
      .where(eq(webhookAttempts.workspaceId, ws.id))
      .orderBy(desc(webhookAttempts.createdAt))
      .limit(80),
  ]);
  res.json({ endpoints, attempts });
});

appRouter.post('/webhooks', requireWorkspace(['Owner', 'Admin', 'Developer']), async (req: AuthRequest, res: Response) => {
  const body = req.body as { url?: string; description?: string; eventFilters?: string[] };
  const check = validatePublicWebhookUrl(String(body?.url ?? ''));
  if (!check.ok) {
    res.status(400).json({ error: check.error });
    return;
  }
  const sec = generateWebhookSecret();
  const filters = Array.isArray(body.eventFilters) && body.eventFilters.length ? body.eventFilters.map(String) : ['*'];
  const [created] = await db
    .insert(webhookEndpoints)
    .values({
      workspaceId: req.workspace!.id,
      url: check.url.toString(),
      description: body.description?.trim().slice(0, 200) || null,
      signingSecretEnc: sec.encrypted,
      secretPrefix: sec.prefix,
      eventFilters: filters,
    })
    .returning();
  res.status(201).json({
    endpoint: {
      id: created!.id,
      url: created!.url,
      description: created!.description,
      secretPrefix: created!.secretPrefix,
      enabled: created!.enabled,
      eventFilters: created!.eventFilters,
      createdAt: created!.createdAt,
    },
    signingSecretOnce: sec.fullSecret,
  });
});

appRouter.patch('/webhooks/:id', requireWorkspace(['Owner', 'Admin', 'Developer']), async (req: AuthRequest, res: Response) => {
  const enabled = Boolean((req.body as { enabled?: boolean })?.enabled);
  await db
    .update(webhookEndpoints)
    .set({ enabled })
    .where(and(eq(webhookEndpoints.id, String(req.params['id'] ?? '')), eq(webhookEndpoints.workspaceId, req.workspace!.id)));
  res.json({ ok: true });
});

appRouter.delete('/webhooks/:id', requireWorkspace(['Owner', 'Admin', 'Developer']), async (req: AuthRequest, res: Response) => {
  await db
    .delete(webhookEndpoints)
    .where(and(eq(webhookEndpoints.id, String(req.params['id'] ?? '')), eq(webhookEndpoints.workspaceId, req.workspace!.id)));
  res.json({ ok: true });
});

appRouter.post('/webhooks/:id/test', requireWorkspace(['Owner', 'Admin', 'Developer']), async (req: AuthRequest, res: Response) => {
  const ws = req.workspace!;
  const [ep] = await db
    .select({ id: webhookEndpoints.id })
    .from(webhookEndpoints)
    .where(and(eq(webhookEndpoints.id, String(req.params['id'] ?? '')), eq(webhookEndpoints.workspaceId, ws.id)))
    .limit(1);
  if (!ep) {
    res.status(404).json({ error: 'Endpoint not found.' });
    return;
  }
  await db.insert(queueJobs).values({
    workspaceId: ws.id,
    jobType: 'deliver_webhook',
    payloadRef: `${ep.id}:ping`,
    payload: {
      endpointId: ep.id,
      eventType: 'webhook.test',
      data: { message: 'VARKYRO signed test webhook event', workspaceId: ws.id },
    },
    status: 'pending',
    maxAttempts: 1,
  });
  await runWorkerTick(5);
  res.json({ ok: true });
});

appRouter.post('/webhook-attempts/:id/replay', requireWorkspace(['Owner', 'Admin', 'Developer']), async (req: AuthRequest, res: Response) => {
  const ws = req.workspace!;
  const [att] = await db
    .select()
    .from(webhookAttempts)
    .where(and(eq(webhookAttempts.id, String(req.params['id'] ?? '')), eq(webhookAttempts.workspaceId, ws.id)))
    .limit(1);
  if (!att) {
    res.status(404).json({ error: 'Attempt not found.' });
    return;
  }
  await db.insert(queueJobs).values({
    workspaceId: ws.id,
    jobType: 'deliver_webhook',
    payloadRef: `${att.endpointId}:replay:${att.id}`,
    payload: {
      endpointId: att.endpointId,
      eventId: att.eventId,
      eventType: att.eventType,
      data: att.payloadPreview ?? {},
    },
    status: 'pending',
    maxAttempts: 3,
  });
  scheduleWorkerDrain();
  res.json({ ok: true });
});

appRouter.get('/events', requireWorkspace(), async (req: AuthRequest, res: Response) => {
  const rows = await db
    .select()
    .from(deliveryEvents)
    .where(eq(deliveryEvents.workspaceId, req.workspace!.id))
    .orderBy(desc(deliveryEvents.occurredAt))
    .limit(120);
  res.json({ events: rows });
});

// --- Analytics ---
appRouter.get('/analytics', requireWorkspace(), async (req: AuthRequest, res: Response) => {
  const ws = req.workspace!;
  const days = req.query['range'] === '90d' ? 90 : req.query['range'] === '7d' ? 7 : 30;
  const env = req.query['env'] === 'live' ? 'live' : 'test';
  const since = new Date(Date.now() - days * 86_400_000);

  const [msgRows, domRows] = await Promise.all([
    db
      .select({
        status: messages.status,
        domainId: messages.domainId,
        createdAt: messages.createdAt,
      })
      .from(messages)
      .where(and(eq(messages.workspaceId, ws.id), eq(messages.environment, env), gte(messages.createdAt, since))),
    db.select().from(domains).where(eq(domains.workspaceId, ws.id)),
  ]);

  const bucketMap = new Map<string, { date: string; total: number; provider_accepted: number; delivered: number; bounced: number; failed: number }>();
  const dayCount = Math.min(days, 30);
  for (let i = dayCount - 1; i >= 0; i--) {
    const d = new Date(Date.now() - i * 86_400_000).toISOString().slice(0, 10);
    bucketMap.set(d, { date: d, total: 0, provider_accepted: 0, delivered: 0, bounced: 0, failed: 0 });
  }

  const funnel: Record<string, number> = {
    total: msgRows.length,
    queued: 0,
    provider_accepted: 0,
    delivered: 0,
    deferred: 0,
    bounced: 0,
    complained: 0,
    failed: 0,
    cancelled: 0,
  };
  const perDomain = new Map<string, { total: number; bounced: number; complained: number; failed: number }>();

  for (const m of msgRows) {
    if (m.status in funnel) funnel[m.status] = (funnel[m.status] ?? 0) + 1;
    const key = m.createdAt.toISOString().slice(0, 10);
    const b = bucketMap.get(key);
    if (b) {
      b.total++;
      if (m.status === 'provider_accepted') b.provider_accepted++;
      if (m.status === 'delivered') b.delivered++;
      if (m.status === 'bounced') b.bounced++;
      if (m.status === 'failed') b.failed++;
    }
    if (m.domainId) {
      const ds = perDomain.get(m.domainId) ?? { total: 0, bounced: 0, complained: 0, failed: 0 };
      ds.total++;
      if (m.status === 'bounced') ds.bounced++;
      if (m.status === 'complained') ds.complained++;
      if (m.status === 'failed') ds.failed++;
      perDomain.set(m.domainId, ds);
    }
  }

  const domainHealth = domRows.map((d) => {
    const stats = perDomain.get(d.id) ?? { total: 0, bounced: 0, complained: 0, failed: 0 };
    const bounceRate = stats.total > 0 ? Number(((stats.bounced / stats.total) * 100).toFixed(2)) : null;
    const complaintRate = stats.total > 0 ? Number(((stats.complained / stats.total) * 100).toFixed(3)) : null;
    return {
      id: d.id,
      domain: d.domain,
      status: d.status,
      spfStatus: d.spfStatus,
      dkimStatus: d.dkimStatus,
      dmarcStatus: d.dmarcStatus,
      total: stats.total,
      bounceRate,
      complaintRate,
      failed: stats.failed,
    };
  });

  res.json({
    rangeDays: days,
    environment: env,
    series: Array.from(bucketMap.values()),
    funnel,
    domainHealth,
  });
});

// --- Billing ---
appRouter.get('/billing', requireWorkspace(['Owner', 'Admin', 'Billing', 'Viewer']), async (req: AuthRequest, res: Response) => {
  const ws = req.workspace!;
  const [wsRow, invRows, payRows, usage, usedEmails] = await Promise.all([
    db.select().from(workspaces).where(eq(workspaces.id, ws.id)).limit(1),
    db.select().from(invoices).where(eq(invoices.workspaceId, ws.id)).orderBy(desc(invoices.createdAt)).limit(50),
    db.select().from(payments).where(eq(payments.workspaceId, ws.id)).orderBy(desc(payments.createdAt)).limit(50),
    getUsageBreakdown(ws.id),
    getMonthlyEmailUsage(ws.id),
  ]);
  res.json({
    workspace: wsRow[0],
    usage,
    usedEmails,
    invoices: invRows,
    payments: payRows,
    gateways: {
      razorpayConfigured: Boolean(process.env['RAZORPAY_KEY_ID'] && process.env['RAZORPAY_KEY_SECRET']),
      paddleConfigured: Boolean(process.env['PADDLE_API_KEY']),
    },
  });
});

appRouter.patch('/billing/settings', requireWorkspace(['Owner', 'Billing']), async (req: AuthRequest, res: Response) => {
  const body = req.body as { billingCurrency?: string; overagePolicy?: string };
  const updates: Partial<typeof workspaces.$inferInsert> = {};
  if (body.billingCurrency && ['INR', 'USD', 'GBP', 'AED', 'SAR', 'JPY', 'PKR'].includes(body.billingCurrency)) {
    updates.billingCurrency = body.billingCurrency;
  }
  if (body.overagePolicy && ['reject', 'pause'].includes(body.overagePolicy)) {
    updates.overagePolicy = body.overagePolicy;
  }
  const [updated] = await db.update(workspaces).set(updates).where(eq(workspaces.id, req.workspace!.id)).returning();
  res.json({ workspace: updated });
});

appRouter.post('/billing/checkout', requireWorkspace(['Owner', 'Billing']), async (req: AuthRequest, res: Response) => {
  const ws = req.workspace!;
  const body = req.body as { planId?: string; currency?: string };
  const plan = PLANS.find((p) => p.id === body.planId);
  if (!plan) {
    res.status(400).json({ error: 'Selected plan does not exist.' });
    return;
  }
  if (plan.id === 'free') {
    const [updated] = await db
      .update(workspaces)
      .set({ planId: 'free', monthlyQuota: plan.monthlyQuota, retentionDays: plan.retentionDays })
      .where(eq(workspaces.id, ws.id))
      .returning();
    await writeAuditLog({
      workspaceId: ws.id,
      actorUserId: req.authUser!.id,
      actorEmail: req.authUser!.email,
      action: 'billing.plan_changed_free',
      resource: 'workspace',
      resourceId: ws.id,
    });
    res.json({ status: 'active', workspace: updated, message: 'Workspace switched to Free plan (1,000 monthly sends).' });
    return;
  }
  if (plan.custom) {
    res.json({
      status: 'contact_sales',
      message: 'Enterprise plans are contract-based. Submit a request via the Contact page for volume pricing and legal review.',
    });
    return;
  }

  const currency = body.currency && ['INR', 'USD', 'GBP', 'AED', 'SAR', 'JPY', 'PKR'].includes(body.currency)
    ? body.currency
    : ws.billingCurrency;
  const isIndia = currency === 'INR';

  if (isIndia) {
    const keyId = process.env['RAZORPAY_KEY_ID']?.trim();
    const keySecret = process.env['RAZORPAY_KEY_SECRET']?.trim();
    if (!keyId || !keySecret) {
      res.status(501).json({
        status: 'awaiting_provider',
        gateway: 'razorpay',
        message:
          'Razorpay is not configured yet (requires approved KYC merchant account plus RAZORPAY_KEY_ID, RAZORPAY_KEY_SECRET, and RAZORPAY_WEBHOOK_SECRET in server Secrets). Your plan was NOT changed and no charge was made.',
      });
      return;
    }
    const subtotalMinor = plan.inrMonthly * 100;
    const gstMinor = Math.round(subtotalMinor * 0.18);
    const totalMinor = subtotalMinor + gstMinor;
    let orderRes: globalThis.Response;
    try {
      orderRes = await fetch('https://api.razorpay.com/v1/orders', {
        method: 'POST',
        headers: {
          Authorization: `Basic ${Buffer.from(`${keyId}:${keySecret}`).toString('base64')}`,
          'Content-Type': 'application/json',
        },
        body: JSON.stringify({
          amount: totalMinor,
          currency: 'INR',
          receipt: `vrk_${ws.id.slice(0, 8)}_${Date.now()}`,
          notes: { workspaceId: ws.id, planId: plan.id },
        }),
        signal: AbortSignal.timeout(12_000),
      });
    } catch (err) {
      console.error('Razorpay order request failed:', err instanceof Error ? err.message : err);
      res.status(504).json({ error: 'Razorpay gateway did not respond in time. Please try again.' });
      return;
    }
    const orderJson = (await orderRes.json().catch(() => ({}))) as { id?: string; error?: { description?: string } };
    if (!orderRes.ok || !orderJson.id) {
      res.status(502).json({ error: orderJson.error?.description || 'Failed to create Razorpay order.' });
      return;
    }
    const now = new Date();
    const end = new Date(now.getTime() + 30 * 86_400_000);
    const [inv] = await db
      .insert(invoices)
      .values({
        workspaceId: ws.id,
        provider: 'razorpay',
        providerInvoiceId: orderJson.id,
        planId: plan.id,
        amountMinor: subtotalMinor,
        taxMinor: gstMinor,
        currency: 'INR',
        status: 'pending',
        periodStart: now,
        periodEnd: end,
      })
      .returning();
    await db.insert(payments).values({
      workspaceId: ws.id,
      invoiceId: inv!.id,
      provider: 'razorpay',
      providerPaymentId: orderJson.id,
      amountMinor: totalMinor,
      currency: 'INR',
      status: 'pending',
    });
    res.json({
      status: 'pending_checkout',
      gateway: 'razorpay',
      orderId: orderJson.id,
      amountMinor: totalMinor,
      currency: 'INR',
      keyId,
      message: 'Razorpay order created. Entitlements activate only after server-verified signed webhook confirmation.',
    });
    return;
  }

  // International: Paddle proposed
  res.status(501).json({
    status: 'awaiting_provider',
    gateway: 'paddle',
    message:
      'International checkout via Paddle requires an approved Paddle Merchant of Record account and PADDLE_API_KEY + PADDLE_WEBHOOK_SECRET in server Secrets. Your plan was NOT changed.',
  });
});

// --- Team & RBAC ---
appRouter.get('/team', requireWorkspace(), async (req: AuthRequest, res: Response) => {
  const rows = await db
    .select({
      id: workspaceMembers.id,
      email: workspaceMembers.email,
      role: workspaceMembers.role,
      status: workspaceMembers.status,
      createdAt: workspaceMembers.createdAt,
      fullName: users.fullName,
    })
    .from(workspaceMembers)
    .leftJoin(users, eq(workspaceMembers.userId, users.id))
    .where(eq(workspaceMembers.workspaceId, req.workspace!.id))
    .orderBy(asc(workspaceMembers.createdAt));
  res.json({ members: rows });
});

appRouter.post('/team/invite', requireWorkspace(['Owner', 'Admin']), async (req: AuthRequest, res: Response) => {
  const ws = req.workspace!;
  const body = req.body as { email?: string; role?: string };
  if (!body.email || !isValidEmailSyntax(body.email)) {
    res.status(400).json({ error: 'Valid email address is required.' });
    return;
  }
  const role = RBAC_ROLES.includes(body.role as (typeof RBAC_ROLES)[number]) ? String(body.role) : 'Developer';
  if (role === 'Owner' && ws.role !== 'Owner') {
    res.status(403).json({ error: 'Only an Owner can invite another Owner.' });
    return;
  }
  const email = extractEmailAddress(body.email);
  const [existingUser] = await db.select({ id: users.id }).from(users).where(eq(users.email, email)).limit(1);
  try {
    const [created] = await db
      .insert(workspaceMembers)
      .values({
        workspaceId: ws.id,
        userId: existingUser?.id ?? null,
        email,
        role,
        invitedBy: req.authUser!.id,
        status: existingUser ? 'active' : 'invited',
      })
      .returning();
    await writeAuditLog({
      workspaceId: ws.id,
      actorUserId: req.authUser!.id,
      actorEmail: req.authUser!.email,
      action: 'team.member_invited',
      resource: 'workspace_member',
      resourceId: created!.id,
      metadata: { email, role },
    });
    res.status(201).json({ member: created });
  } catch {
    res.status(409).json({ error: `${email} is already a member or invited.` });
  }
});

appRouter.patch('/team/:id', requireWorkspace(['Owner', 'Admin']), async (req: AuthRequest, res: Response) => {
  const role = String((req.body as { role?: string })?.role ?? '');
  if (!RBAC_ROLES.includes(role as (typeof RBAC_ROLES)[number])) {
    res.status(400).json({ error: 'Invalid RBAC role.' });
    return;
  }
  if (role === 'Owner' && req.workspace!.role !== 'Owner') {
    res.status(403).json({ error: 'Only an Owner can assign the Owner role.' });
    return;
  }
  const [updated] = await db
    .update(workspaceMembers)
    .set({ role })
    .where(and(eq(workspaceMembers.id, String(req.params['id'] ?? '')), eq(workspaceMembers.workspaceId, req.workspace!.id)))
    .returning();
  await writeAuditLog({
    workspaceId: req.workspace!.id,
    actorUserId: req.authUser!.id,
    actorEmail: req.authUser!.email,
    action: 'team.role_changed',
    resource: 'workspace_member',
    resourceId: String(req.params['id'] ?? ''),
    metadata: { role },
  });
  res.json({ member: updated });
});

appRouter.delete('/team/:id', requireWorkspace(['Owner', 'Admin']), async (req: AuthRequest, res: Response) => {
  const ws = req.workspace!;
  const [target] = await db
    .select()
    .from(workspaceMembers)
    .where(and(eq(workspaceMembers.id, String(req.params['id'] ?? '')), eq(workspaceMembers.workspaceId, ws.id)))
    .limit(1);
  if (!target) {
    res.status(404).json({ error: 'Member not found.' });
    return;
  }
  if (target.role === 'Owner') {
    const owners = await db
      .select({ total: count() })
      .from(workspaceMembers)
      .where(and(eq(workspaceMembers.workspaceId, ws.id), eq(workspaceMembers.role, 'Owner')));
    if (Number(owners[0]?.total ?? 0) <= 1) {
      res.status(400).json({ error: 'Workspace must keep at least one Owner.' });
      return;
    }
  }
  await db.delete(workspaceMembers).where(eq(workspaceMembers.id, target.id));
  await writeAuditLog({
    workspaceId: ws.id,
    actorUserId: req.authUser!.id,
    actorEmail: req.authUser!.email,
    action: 'team.member_removed',
    resource: 'workspace_member',
    resourceId: target.id,
    metadata: { email: target.email },
  });
  res.json({ ok: true });
});

appRouter.get('/audit-logs', requireWorkspace(), async (req: AuthRequest, res: Response) => {
  const rows = await db
    .select()
    .from(auditLogs)
    .where(eq(auditLogs.workspaceId, req.workspace!.id))
    .orderBy(desc(auditLogs.createdAt))
    .limit(100);
  res.json({ logs: rows });
});

// --- Support ---
appRouter.get('/support', requireWorkspace(), async (req: AuthRequest, res: Response) => {
  const rows = await db
    .select()
    .from(supportTickets)
    .where(eq(supportTickets.workspaceId, req.workspace!.id))
    .orderBy(desc(supportTickets.createdAt))
    .limit(50);
  res.json({ tickets: rows });
});

appRouter.post('/support', requireWorkspace(), async (req: AuthRequest, res: Response) => {
  const body = req.body as { subject?: string; category?: string; priority?: string; body?: string };
  if (!body.subject?.trim() || !body.body?.trim()) {
    res.status(400).json({ error: 'Subject and message body are required.' });
    return;
  }
  const [created] = await db
    .insert(supportTickets)
    .values({
      workspaceId: req.workspace!.id,
      userId: req.authUser!.id,
      subject: body.subject.trim().slice(0, 140),
      category: String(body.category ?? 'general').slice(0, 40),
      priority: ['low', 'normal', 'high', 'urgent'].includes(String(body.priority)) ? String(body.priority) : 'normal',
      body: body.body.trim().slice(0, 4000),
    })
    .returning();
  res.status(201).json({ ticket: created });
});

// --- Sender Identities ---
appRouter.get('/sender-identities', requireWorkspace(), async (req: AuthRequest, res: Response) => {
  const rows = await db
    .select()
    .from(senderIdentities)
    .where(eq(senderIdentities.workspaceId, req.workspace!.id))
    .orderBy(desc(senderIdentities.isDefault), desc(senderIdentities.createdAt));
  res.json({ senderIdentities: rows });
});

appRouter.post(
  '/sender-identities',
  requireWorkspace(['Owner', 'Admin', 'Developer']),
  async (req: AuthRequest, res: Response) => {
    const ws = req.workspace!;
    const body = req.body as { email?: string; displayName?: string; replyTo?: string; isDefault?: boolean };
    const rawEmail = String(body.email ?? '').trim();
    const displayName = String(body.displayName ?? '').trim().slice(0, 120);
    const rawReplyTo = String(body.replyTo ?? '').trim();

    if (!rawEmail || !isValidEmailSyntax(rawEmail)) {
      res.status(400).json({ error: 'Enter a valid sender email address.' });
      return;
    }
    if (!displayName) {
      res.status(400).json({ error: 'Display name is required.' });
      return;
    }
    if (rawReplyTo && !isValidEmailSyntax(rawReplyTo)) {
      res.status(400).json({ error: 'Reply-to must be a valid email address.' });
      return;
    }

    const email = extractEmailAddress(rawEmail).toLowerCase();
    const replyTo = rawReplyTo ? extractEmailAddress(rawReplyTo).toLowerCase() : null;
    const domainName = extractDomainFromEmail(email);

    const [matchedDomain] = domainName
      ? await db
          .select({ id: domains.id, status: domains.status })
          .from(domains)
          .where(and(eq(domains.workspaceId, ws.id), eq(domains.domain, domainName)))
          .limit(1)
      : [];

    const status = matchedDomain?.status === 'verified' ? 'verified' : 'pending';
    const isDefault = Boolean(body.isDefault);

    try {
      if (isDefault) {
        await db
          .update(senderIdentities)
          .set({ isDefault: false, updatedAt: new Date() })
          .where(eq(senderIdentities.workspaceId, ws.id));
      }

      const [created] = await db
        .insert(senderIdentities)
        .values({
          workspaceId: ws.id,
          domainId: matchedDomain?.id ?? null,
          email,
          displayName,
          replyTo,
          isDefault,
          status,
        })
        .returning();

      await writeAuditLog({
        workspaceId: ws.id,
        actorUserId: req.authUser!.id,
        actorEmail: req.authUser!.email,
        action: 'sender_identity.created',
        resource: 'sender_identity',
        resourceId: created!.id,
        metadata: { email, status, isDefault },
        ip: req.ip,
      });

      res.status(201).json({ senderIdentity: created });
    } catch (err: unknown) {
      const code = typeof err === 'object' && err !== null && 'code' in err ? String((err as { code?: unknown }).code) : '';
      if (code === '23505') {
        res.status(409).json({ error: 'A sender identity for this email already exists in the workspace.' });
        return;
      }
      console.error('Failed to create sender identity:', err);
      res.status(500).json({ error: 'Failed to create sender identity.' });
    }
  },
);

appRouter.delete(
  '/sender-identities/:id',
  requireWorkspace(['Owner', 'Admin', 'Developer']),
  async (req: AuthRequest, res: Response) => {
    const ws = req.workspace!;
    const id = String(req.params['id'] ?? '');
    const deleted = await db
      .delete(senderIdentities)
      .where(and(eq(senderIdentities.id, id), eq(senderIdentities.workspaceId, ws.id)))
      .returning({ id: senderIdentities.id, email: senderIdentities.email });

    if (deleted.length === 0) {
      res.status(404).json({ error: 'Sender identity not found.' });
      return;
    }

    await enqueueDeletionTombstone('sender_identity', id, ws.id);
    await writeAuditLog({
      workspaceId: ws.id,
      actorUserId: req.authUser!.id,
      actorEmail: req.authUser!.email,
      action: 'sender_identity.deleted',
      resource: 'sender_identity',
      resourceId: id,
      metadata: { email: deleted[0]!.email },
      ip: req.ip,
    });

    res.json({ ok: true });
  },
);
