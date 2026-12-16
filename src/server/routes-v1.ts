import crypto from 'node:crypto';
import { Router, type Response } from 'express';
import { and, desc, eq, gt, inArray, isNull, lte, ne } from 'drizzle-orm';
import { z } from 'zod';
import { db } from '../db/index.ts';
import {
  apiKeys,
  deliveryEvents,
  dnsChecks,
  domains,
  messageRecipients,
  messages,
  otpCodes,
  queueJobs,
  senderIdentities,
  webhookEndpoints,
  workspaces,
} from '../db/schema.ts';
import { requireApiKey, type AuthRequest } from '../middleware/auth.ts';
import {
  generateApiKey,
  generateDkimKeyPair,
  generateNumericOtp,
  generateWebhookSecret,
  getMailDomainSuffix,
  isUuid,
  isValidEmailSyntax,
  sha256Hex,
  timingSafeEqualHex,
  validatePublicDomain,
  validatePublicWebhookUrl,
} from './crypto.ts';
import { verifyDomainDns, verifyEmailAddressRisk } from './dns.ts';
import { getMonthlyEmailUsage, getUsageBreakdown, recordUsage, writeAuditLog } from './audit.ts';
import { recordDeliveryEvent, submitEmail } from './email-engine.ts';
import { checkRateLimitDurable } from './rate-limit.ts';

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

export const v1Router = Router();
v1Router.param('id', (_req, res, next, value: string) => {
  if (!isUuid(String(value))) {
    res.status(400).json({ error: 'Invalid resource identifier.', code: 'INVALID_ID' });
    return;
  }
  next();
});

async function applyRateLimit(req: AuthRequest, res: Response, limit: number): Promise<boolean> {
  const key = req.apiKeyContext ? `v1:${req.apiKeyContext.workspaceId}` : `v1:${req.ip}`;
  const rl = await checkRateLimitDurable(key, limit, 60_000);
  res.setHeader('X-RateLimit-Limit', String(rl.limit));
  res.setHeader('X-RateLimit-Remaining', String(rl.remaining));
  res.setHeader('X-RateLimit-Reset', String(rl.resetEpochSeconds));
  if (!rl.allowed) {
    res.setHeader('Retry-After', String(rl.retryAfterSeconds));
    res.status(429).json({
      error: 'Rate limit exceeded. Retry after the indicated window.',
      code: 'RATE_LIMITED',
      retryAfterSeconds: rl.retryAfterSeconds,
      requestId: req.requestId,
    });
    return false;
  }
  return true;
}

const sendEmailSchema = z.object({
  from: z.string().min(3).max(320),
  to: z.union([z.string().min(3).max(320), z.array(z.string().min(3).max(320)).min(1).max(50)]),
  cc: z.array(z.string().min(3).max(320)).max(25).optional(),
  bcc: z.array(z.string().min(3).max(320)).max(25).optional(),
  replyTo: z.string().max(320).optional(),
  subject: z.string().max(500).optional(),
  html: z.string().max(262_144).optional(),
  text: z.string().max(262_144).optional(),
  templateId: z.string().uuid().optional(),
  variables: z.record(z.string(), z.union([z.string(), z.number(), z.boolean(), z.null()])).optional(),
  headers: z.record(z.string(), z.string()).optional(),
  tags: z.record(z.string(), z.string()).optional(),
  idempotencyKey: z.string().max(128).optional(),
  scheduledFor: z.string().max(64).optional(),
});

v1Router.post('/emails', requireApiKey('emails:send'), async (req: AuthRequest, res: Response) => {
  if (!(await applyRateLimit(req, res, 120))) return;
  const ctx = req.apiKeyContext!;
  const parsed = sendEmailSchema.safeParse(req.body);
  if (!parsed.success) {
    res.status(400).json({ error: parsed.error.issues[0]?.message || 'Invalid payload.', code: 'VALIDATION_ERROR', requestId: req.requestId });
    return;
  }
  const idem = parsed.data.idempotencyKey || String(req.headers['idempotency-key'] ?? '').trim() || null;
  await recordUsage({ workspaceId: ctx.workspaceId, metric: 'api_call', environment: ctx.environment, source: 'v1_api' });

  const outcome = await submitEmail({
    workspaceId: ctx.workspaceId,
    environment: ctx.environment,
    from: parsed.data.from,
    to: Array.isArray(parsed.data.to) ? parsed.data.to : [parsed.data.to],
    cc: parsed.data.cc,
    bcc: parsed.data.bcc,
    replyTo: parsed.data.replyTo,
    subject: parsed.data.subject,
    html: parsed.data.html,
    text: parsed.data.text,
    templateId: parsed.data.templateId,
    variables: parsed.data.variables,
    headers: parsed.data.headers,
    tags: parsed.data.tags,
    idempotencyKey: idem,
    scheduledFor: parsed.data.scheduledFor,
    source: 'api',
  });

  if (!outcome.ok) {
    res.status(outcome.httpStatus).json({ error: outcome.message, code: outcome.code, requestId: req.requestId });
    return;
  }
  res.status(outcome.idempotentReplay ? 200 : 202).json({
    id: outcome.messageId,
    status: outcome.status,
    environment: outcome.environment,
    recipientCount: outcome.recipientCount,
    suppressedRecipients: outcome.suppressedRecipients,
    idempotentReplay: Boolean(outcome.idempotentReplay),
    requestId: req.requestId,
  });
});

v1Router.post('/emails/batch', requireApiKey('emails:send'), async (req: AuthRequest, res: Response) => {
  if (!(await applyRateLimit(req, res, 30))) return;
  const ctx = req.apiKeyContext!;
  const body = req.body as { messages?: unknown[] };
  if (!Array.isArray(body?.messages) || body.messages.length === 0 || body.messages.length > 50) {
    res.status(400).json({ error: 'Provide between 1 and 50 messages in "messages" array.', code: 'VALIDATION_ERROR' });
    return;
  }
  const results = [];
  for (let i = 0; i < body.messages.length; i++) {
    const parsed = sendEmailSchema.safeParse(body.messages[i]);
    if (!parsed.success) {
      results.push({ index: i, ok: false, code: 'VALIDATION_ERROR', error: parsed.error.issues[0]?.message });
      continue;
    }
    const outcome = await submitEmail({
      workspaceId: ctx.workspaceId,
      environment: ctx.environment,
      from: parsed.data.from,
      to: Array.isArray(parsed.data.to) ? parsed.data.to : [parsed.data.to],
      cc: parsed.data.cc,
      bcc: parsed.data.bcc,
      replyTo: parsed.data.replyTo,
      subject: parsed.data.subject,
      html: parsed.data.html,
      text: parsed.data.text,
      templateId: parsed.data.templateId,
      variables: parsed.data.variables,
      headers: parsed.data.headers,
      tags: parsed.data.tags,
      idempotencyKey: parsed.data.idempotencyKey,
      scheduledFor: parsed.data.scheduledFor,
      source: 'api_batch',
    });
    results.push(
      outcome.ok
        ? { index: i, ok: true, id: outcome.messageId, status: outcome.status, idempotentReplay: Boolean(outcome.idempotentReplay) }
        : { index: i, ok: false, code: outcome.code, error: outcome.message },
    );
  }
  res.json({ results, requestId: req.requestId });
});

v1Router.get('/emails', requireApiKey('emails:read'), async (req: AuthRequest, res: Response) => {
  if (!(await applyRateLimit(req, res, 180))) return;
  const ctx = req.apiKeyContext!;
  const limit = Math.max(1, Math.min(100, Number(req.query['limit'] ?? 25)));
  const rows = await db
    .select({
      id: messages.id,
      environment: messages.environment,
      fromAddress: messages.fromAddress,
      subject: messages.subject,
      status: messages.status,
      recipientCount: messages.recipientCount,
      providerName: messages.providerName,
      providerMessageId: messages.providerMessageId,
      safeErrorCode: messages.safeErrorCode,
      scheduledFor: messages.scheduledFor,
      createdAt: messages.createdAt,
    })
    .from(messages)
    .where(and(eq(messages.workspaceId, ctx.workspaceId), eq(messages.environment, ctx.environment)))
    .orderBy(desc(messages.createdAt))
    .limit(limit);
  res.json({ data: rows, requestId: req.requestId });
});

v1Router.get('/emails/:id', requireApiKey('emails:read'), async (req: AuthRequest, res: Response) => {
  if (!(await applyRateLimit(req, res, 180))) return;
  const ctx = req.apiKeyContext!;
  const id = String(req.params['id'] ?? '');
  const [msg] = await db
    .select()
    .from(messages)
    .where(and(eq(messages.id, id), eq(messages.workspaceId, ctx.workspaceId)))
    .limit(1);
  if (!msg) {
    res.status(404).json({ error: 'Message not found.', code: 'NOT_FOUND' });
    return;
  }
  const [recipients, events] = await Promise.all([
    db.select().from(messageRecipients).where(eq(messageRecipients.messageId, msg.id)),
    db.select().from(deliveryEvents).where(eq(deliveryEvents.messageId, msg.id)).orderBy(desc(deliveryEvents.occurredAt)),
  ]);
  res.json({
    id: msg.id,
    environment: msg.environment,
    from: msg.fromAddress,
    subject: msg.subject,
    status: msg.status,
    providerName: msg.providerName,
    providerMessageId: msg.providerMessageId,
    safeErrorCode: msg.safeErrorCode,
    safeErrorMessage: msg.safeErrorMessage,
    createdAt: msg.createdAt,
    recipients,
    events,
    requestId: req.requestId,
  });
});

v1Router.post('/emails/:id/cancel', requireApiKey('emails:send'), async (req: AuthRequest, res: Response) => {
  if (!(await applyRateLimit(req, res, 60))) return;
  const ctx = req.apiKeyContext!;
  const id = String(req.params['id'] ?? '');
  const [msg] = await db
    .select()
    .from(messages)
    .where(and(eq(messages.id, id), eq(messages.workspaceId, ctx.workspaceId)))
    .limit(1);
  if (!msg) {
    res.status(404).json({ error: 'Message not found.', code: 'NOT_FOUND' });
    return;
  }
  if (!['accepted_by_api', 'queued', 'deferred'].includes(msg.status)) {
    res.status(409).json({ error: `Cannot cancel message in state "${msg.status}".`, code: 'NOT_CANCELLABLE' });
    return;
  }
  await db
    .update(queueJobs)
    .set({ status: 'cancelled', updatedAt: new Date() })
    .where(and(eq(queueJobs.payloadRef, msg.id), inArray(queueJobs.status, ['pending', 'retry_scheduled'])));
  await recordDeliveryEvent({
    workspaceId: ctx.workspaceId,
    messageId: msg.id,
    eventType: 'cancelled',
    source: 'api',
    diagnostic: 'Cancelled prior to irreversible dispatch.',
  });
  res.json({ id: msg.id, status: 'cancelled', requestId: req.requestId });
});

v1Router.post('/domains', requireApiKey('domains:manage'), async (req: AuthRequest, res: Response) => {
  if (!(await applyRateLimit(req, res, 30))) return;
  const ctx = req.apiKeyContext!;
  const body = req.body as { domain?: string; purpose?: string; region?: string };
  const safeDomain = validatePublicDomain(String(body?.domain ?? ''));
  if (!safeDomain) {
    res.status(400).json({ error: 'Provide a valid public domain name.', code: 'INVALID_DOMAIN' });
    return;
  }
  const purpose = ['sending', 'inbound', 'both'].includes(String(body?.purpose)) ? String(body.purpose) : 'both';
  const region = ['ap-south-1', 'ap-southeast-1', 'us-east-1', 'eu-central-1'].includes(String(body?.region))
    ? String(body.region)
    : 'ap-south-1';

  const mailSuffix = getMailDomainSuffix();
  const ownershipToken = `varkyro-verify=${crypto.randomBytes(18).toString('hex')}`;
  const dkimSelector = `vrk${crypto.randomBytes(3).toString('hex')}`;
  const dkim = generateDkimKeyPair();

  try {
    const [created] = await db
      .insert(domains)
      .values({
        workspaceId: ctx.workspaceId,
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
    res.status(201).json({ domain: { ...created, dkimPrivateKeyEnc: undefined }, requestId: req.requestId });
  } catch {
    res.status(409).json({ error: `Domain ${safeDomain} is already registered in this workspace.`, code: 'DUPLICATE_DOMAIN' });
  }
});

v1Router.get('/domains/:id/dns', requireApiKey('domains:read'), async (req: AuthRequest, res: Response) => {
  if (!(await applyRateLimit(req, res, 120))) return;
  const ctx = req.apiKeyContext!;
  const [dom] = await db
    .select()
    .from(domains)
    .where(and(eq(domains.id, String(req.params['id'] ?? '')), eq(domains.workspaceId, ctx.workspaceId)))
    .limit(1);
  if (!dom) {
    res.status(404).json({ error: 'Domain not found.', code: 'NOT_FOUND' });
    return;
  }
  const checks = await db.select().from(dnsChecks).where(eq(dnsChecks.domainId, dom.id)).orderBy(desc(dnsChecks.checkedAt)).limit(25);
  res.json({
    domain: dom.domain,
    status: dom.status,
    records: [
      { type: 'TXT', purpose: 'Ownership', host: `_varkyro-verification.${dom.domain}`, value: dom.ownershipToken, status: dom.ownershipStatus },
      { type: 'TXT', purpose: 'DKIM', host: `${dom.dkimSelector}._domainkey.${dom.domain}`, value: dom.dkimPublicKey, status: dom.dkimStatus },
      { type: 'TXT', purpose: 'SPF', host: dom.domain, value: dom.spfExpected, status: dom.spfStatus },
      { type: 'TXT', purpose: 'DMARC', host: `_dmarc.${dom.domain}`, value: dom.dmarcExpected, status: dom.dmarcStatus },
      { type: 'MX', purpose: 'Inbound', host: dom.domain, value: dom.mxExpected, status: dom.mxStatus },
    ],
    checks,
  });
});

v1Router.post('/domains/:id/verify', requireApiKey('domains:manage'), async (req: AuthRequest, res: Response) => {
  if (!(await applyRateLimit(req, res, 20))) return;
  const ctx = req.apiKeyContext!;
  const [dom] = await db
    .select()
    .from(domains)
    .where(and(eq(domains.id, String(req.params['id'] ?? '')), eq(domains.workspaceId, ctx.workspaceId)))
    .limit(1);
  if (!dom) {
    res.status(404).json({ error: 'Domain not found.', code: 'NOT_FOUND' });
    return;
  }
  const result = await verifyDomainDns(dom);
  await db.insert(dnsChecks).values(
    result.checks.map((c) => ({
      domainId: dom.id,
      workspaceId: ctx.workspaceId,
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
  const nextStatus = dom.status === 'suspended' ? 'suspended' : result.overallStatus;
  await db
    .update(domains)
    .set({
      ownershipStatus: result.ownershipStatus,
      dkimStatus: result.dkimStatus,
      spfStatus: result.spfStatus,
      dmarcStatus: result.dmarcStatus,
      mxStatus: result.mxStatus,
      status: nextStatus,
      lastCheckedAt: new Date(),
      verifiedAt: nextStatus === 'verified' ? new Date() : null,
    })
    .where(eq(domains.id, dom.id));

  // Keep linked non-disabled sender identities aligned with the domain verification result
  if (nextStatus !== 'suspended') {
    await db
      .update(senderIdentities)
      .set({
        status: nextStatus === 'verified' ? 'verified' : 'pending',
        updatedAt: new Date(),
      })
      .where(
        and(
          eq(senderIdentities.workspaceId, ctx.workspaceId),
          eq(senderIdentities.domainId, dom.id),
          ne(senderIdentities.status, 'disabled'),
        ),
      );
  }
  res.json({ domain: dom.domain, status: nextStatus, checks: result.checks });
});

v1Router.post('/api-keys', requireApiKey('keys:manage'), async (req: AuthRequest, res: Response) => {
  if (!(await applyRateLimit(req, res, 20))) return;
  const ctx = req.apiKeyContext!;
  const body = req.body as { name?: string; scopes?: string[] };
  const name = String(body?.name ?? '').trim();
  if (!name || name.length > 80) {
    res.status(400).json({ error: 'Provide a key name (1–80 chars).' });
    return;
  }
  const rawScopes = Array.isArray(body?.scopes) && body.scopes.length ? body.scopes.map((s) => String(s).trim()) : ['emails:send', 'emails:read'];
  const invalidScopes = rawScopes.filter((s) => !ALLOWED_API_KEY_SCOPES.has(s));
  if (invalidScopes.length > 0) {
    res.status(400).json({ error: `Unsupported API key scope(s): ${invalidScopes.slice(0, 5).join(', ')}`, code: 'INVALID_SCOPE' });
    return;
  }
  const scopes = Array.from(new Set(rawScopes));
  const generated = generateApiKey(ctx.environment);
  const [row] = await db
    .insert(apiKeys)
    .values({
      workspaceId: ctx.workspaceId,
      name,
      environment: ctx.environment,
      prefix: generated.prefix,
      hashedSecret: generated.hashedSecret,
      scopes,
    })
    .returning();
  await writeAuditLog({ workspaceId: ctx.workspaceId, actorType: 'api_key', action: 'api_key.created', resource: 'api_key', resourceId: row!.id });
  res.status(201).json({ id: row!.id, prefix: row!.prefix, secret: generated.fullKey, scopes: row!.scopes });
});

v1Router.post('/webhooks', requireApiKey('webhooks:manage'), async (req: AuthRequest, res: Response) => {
  if (!(await applyRateLimit(req, res, 20))) return;
  const ctx = req.apiKeyContext!;
  const body = req.body as { url?: string; description?: string; eventFilters?: string[] };
  const check = validatePublicWebhookUrl(String(body?.url ?? ''));
  if (!check.ok) {
    res.status(400).json({ error: check.error });
    return;
  }
  const sec = generateWebhookSecret();
  const filters = Array.isArray(body?.eventFilters) && body.eventFilters.length ? body.eventFilters.map(String) : ['*'];
  const [row] = await db
    .insert(webhookEndpoints)
    .values({
      workspaceId: ctx.workspaceId,
      url: check.url.toString(),
      description: body?.description?.trim().slice(0, 200) || null,
      signingSecretEnc: sec.encrypted,
      secretPrefix: sec.prefix,
      eventFilters: filters,
    })
    .returning();
  res.status(201).json({ id: row!.id, url: row!.url, signingSecret: sec.fullSecret, eventFilters: row!.eventFilters });
});

v1Router.post('/otp/send', requireApiKey('otp:manage'), async (req: AuthRequest, res: Response) => {
  if (!(await applyRateLimit(req, res, 30))) return;
  const ctx = req.apiKeyContext!;
  const body = req.body as { recipient?: string; from?: string; purpose?: string; ttlSeconds?: number };
  const recipient = String(body?.recipient ?? '').trim().toLowerCase();
  const from = String(body?.from ?? '').trim();
  if (!isValidEmailSyntax(recipient) || !isValidEmailSyntax(from)) {
    res.status(400).json({ error: 'Valid "recipient" and "from" email addresses are required.' });
    return;
  }
  const cooldownCutoff = new Date(Date.now() - 45_000);
  const recent = await db
    .select({ id: otpCodes.id })
    .from(otpCodes)
    .where(and(eq(otpCodes.workspaceId, ctx.workspaceId), eq(otpCodes.recipient, recipient), gt(otpCodes.createdAt, cooldownCutoff)))
    .limit(1);
  if (recent.length) {
    res.status(429).json({ error: 'Please wait 45 seconds before requesting another OTP for this address.' });
    return;
  }
  const ttl = Math.max(60, Math.min(1800, Number(body?.ttlSeconds ?? 600)));
  const code = generateNumericOtp(6);
  const expiresAt = new Date(Date.now() + ttl * 1000);
  const purpose = String(body?.purpose ?? 'verification').slice(0, 60);

  const sendOutcome = await submitEmail({
    workspaceId: ctx.workspaceId,
    environment: ctx.environment,
    from,
    to: [recipient],
    subject: `Your verification code: ${code}`,
    text: `Your one-time verification code is ${code}. It expires in ${Math.round(ttl / 60)} minutes. Do not share this code.`,
    html: `<p>Your one-time verification code is:</p><p style="font-size:28px;font-weight:700;letter-spacing:6px;font-family:monospace;">${code}</p><p>It expires in ${Math.round(ttl / 60)} minutes.</p>`,
    source: 'otp',
  });
  if (!sendOutcome.ok) {
    res.status(sendOutcome.httpStatus).json({ error: sendOutcome.message, code: sendOutcome.code });
    return;
  }
  const [otpRow] = await db
    .insert(otpCodes)
    .values({
      workspaceId: ctx.workspaceId,
      recipient,
      purpose,
      codeHash: sha256Hex(code),
      expiresAt,
      messageId: sendOutcome.messageId,
    })
    .returning();
  await recordUsage({ workspaceId: ctx.workspaceId, metric: 'otp_send', environment: ctx.environment, source: 'otp' });

  res.status(202).json({
    id: otpRow!.id,
    messageId: sendOutcome.messageId,
    expiresAt: expiresAt.toISOString(),
    environment: ctx.environment,
    // Only echo code in test sandbox when no external mail is sent.
    sandboxPreviewCode: ctx.environment === 'test' ? code : undefined,
  });
});

v1Router.post('/otp/verify', requireApiKey('otp:manage'), async (req: AuthRequest, res: Response) => {
  if (!(await applyRateLimit(req, res, 30))) return;
  const ctx = req.apiKeyContext!;
  const body = req.body as { recipient?: string; code?: string };
  const recipient = String(body?.recipient ?? '').trim().toLowerCase();
  const code = String(body?.code ?? '').trim();
  if (!recipient || !/^\d{6}$/.test(code)) {
    res.status(400).json({ verified: false, error: 'Recipient and 6-digit code are required.' });
    return;
  }
  const [latest] = await db
    .select()
    .from(otpCodes)
    .where(and(eq(otpCodes.workspaceId, ctx.workspaceId), eq(otpCodes.recipient, recipient), isNull(otpCodes.consumedAt)))
    .orderBy(desc(otpCodes.createdAt))
    .limit(1);
  if (!latest || latest.expiresAt.getTime() < Date.now()) {
    res.status(400).json({ verified: false, error: 'Code is invalid or expired.' });
    return;
  }
  if (latest.attempts >= latest.maxAttempts) {
    res.status(429).json({ verified: false, error: 'Maximum verification attempts exceeded.' });
    return;
  }
  const matched = timingSafeEqualHex(latest.codeHash, sha256Hex(code));
  await db
    .update(otpCodes)
    .set({
      attempts: latest.attempts + 1,
      consumedAt: matched ? new Date() : null,
    })
    .where(eq(otpCodes.id, latest.id));

  if (!matched) {
    res.status(400).json({ verified: false, error: 'Incorrect verification code.', remainingAttempts: Math.max(0, latest.maxAttempts - latest.attempts - 1) });
    return;
  }
  res.json({ verified: true, otpId: latest.id });
});

v1Router.post('/verify-email', requireApiKey('emails:read'), async (req: AuthRequest, res: Response) => {
  if (!(await applyRateLimit(req, res, 60))) return;
  const ctx = req.apiKeyContext!;
  const email = String((req.body as { email?: string })?.email ?? '').trim();
  if (!email) {
    res.status(400).json({ error: 'Provide an "email" field.' });
    return;
  }
  const result = await verifyEmailAddressRisk(email);
  await recordUsage({ workspaceId: ctx.workspaceId, metric: 'email_verify', environment: ctx.environment, source: 'v1_api' });
  res.json(result);
});

v1Router.get('/usage', requireApiKey('usage:read'), async (req: AuthRequest, res: Response) => {
  const ctx = req.apiKeyContext!;
  const [ws] = await db.select().from(workspaces).where(eq(workspaces.id, ctx.workspaceId)).limit(1);
  const breakdown = await getUsageBreakdown(ctx.workspaceId);
  const used = await getMonthlyEmailUsage(ctx.workspaceId, breakdown.period);
  res.json({
    period: breakdown.period,
    planId: ws?.planId ?? 'free',
    monthlyQuota: ws?.monthlyQuota ?? 1000,
    emailSendsUsed: used,
    emailSendsRemaining: Math.max(0, (ws?.monthlyQuota ?? 1000) - used),
    metrics: breakdown.metrics,
  });
});

v1Router.get('/events', requireApiKey('events:read'), async (req: AuthRequest, res: Response) => {
  const ctx = req.apiKeyContext!;
  const limit = Math.max(1, Math.min(100, Number(req.query['limit'] ?? 50)));
  const before = req.query['before'] ? new Date(String(req.query['before'])) : null;
  const rows = await db
    .select()
    .from(deliveryEvents)
    .where(
      before && !Number.isNaN(before.getTime())
        ? and(eq(deliveryEvents.workspaceId, ctx.workspaceId), lte(deliveryEvents.occurredAt, before))
        : eq(deliveryEvents.workspaceId, ctx.workspaceId),
    )
    .orderBy(desc(deliveryEvents.occurredAt))
    .limit(limit);
  res.json({ data: rows });
});
