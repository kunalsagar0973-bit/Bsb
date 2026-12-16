import crypto from 'node:crypto';
import { and, asc, desc, eq, inArray, isNull, lte, or, sql } from 'drizzle-orm';
import { db } from '../db/index.ts';
import {
  automationRuns,
  automations,
  campaigns,
  contacts,
  deliveryEvents,
  domains,
  messageRecipients,
  messages,
  providerConfigs,
  queueJobs,
  segments,
  suppressions,
  templates,
  usageRecords,
  webhookAttempts,
  webhookEndpoints,
  workspaces,
} from '../db/schema.ts';
import {
  currentBillingPeriod,
  decryptString,
  extractDomainFromEmail,
  extractEmailAddress,
  hmacSha256Hex,
  isValidEmailSyntax,
  renderTemplateString,
  sha256Hex,
  validatePublicWebhookUrl,
} from './crypto.ts';
import { verifyHostnameNotPrivate } from './dns.ts';
import { selectDeliveryProvider } from './email-providers.ts';
import { getMonthlyEmailUsage, recordUsage } from './audit.ts';
import { isFirestoreEngineConfigured } from './firestore-engine-store.ts';
import { enqueueSyncEvent } from './sync-reconciler.ts';

const MESSAGE_STATUS_RANK: Record<string, number> = {
  accepted_by_api: 0,
  queued: 1,
  processing: 2,
  deferred: 2,
  provider_accepted: 3,
  delivered: 4,
  bounced: 5,
  failed: 5,
  complained: 6,
  cancelled: 6,
};

const TERMINAL_MESSAGE_STATUSES = new Set(['cancelled', 'failed', 'complained']);

/**
 * Prevents delayed or out-of-order provider webhooks from regressing message state
 * (e.g. an overdue "provider_accepted" arriving after "delivered").
 * Async post-acceptance bounces and complaints may still advance from "delivered".
 */
export function isValidMessageStatusTransition(current: string, next: string): boolean {
  if (current === next) return false;
  if (TERMINAL_MESSAGE_STATUSES.has(current)) return false;
  if (current === 'bounced') return next === 'complained';
  if (current === 'delivered') return next === 'bounced' || next === 'complained';
  const curRank = MESSAGE_STATUS_RANK[current];
  const nextRank = MESSAGE_STATUS_RANK[next];
  if (curRank === undefined || nextRank === undefined) return false;
  return nextRank >= curRank;
}

function isPgUniqueViolation(err: unknown): boolean {
  if (!err || typeof err !== 'object') return false;
  const e = err as { code?: unknown; cause?: { code?: unknown } };
  return e.code === '23505' || e.cause?.code === '23505';
}

export interface SubmitEmailInput {
  workspaceId: string;
  environment: 'test' | 'live';
  from: string;
  to: string[];
  cc?: string[];
  bcc?: string[];
  replyTo?: string | null;
  subject?: string;
  html?: string | null;
  text?: string | null;
  templateId?: string | null;
  variables?: Record<string, string | number | boolean | null>;
  headers?: Record<string, string>;
  tags?: Record<string, string>;
  idempotencyKey?: string | null;
  scheduledFor?: string | null;
  campaignId?: string | null;
  source?: string;
}

export interface SubmitEmailOutcome {
  ok: true;
  idempotentReplay?: boolean;
  messageId: string;
  status: string;
  recipientCount: number;
  suppressedRecipients: string[];
  environment: 'test' | 'live';
}

export interface SubmitEmailError {
  ok: false;
  httpStatus: number;
  code: string;
  message: string;
}

const MAX_BODY_BYTES = 256 * 1024;
const MAX_RECIPIENTS = 50;

export async function isEmailSuppressed(workspaceId: string, email: string): Promise<boolean> {
  const hash = sha256Hex(email.trim().toLowerCase());
  const found = await db
    .select({ id: suppressions.id })
    .from(suppressions)
    .where(
      and(
        eq(suppressions.emailHash, hash),
        or(eq(suppressions.scope, 'global'), eq(suppressions.workspaceId, workspaceId)),
      ),
    )
    .limit(1);
  return found.length > 0;
}

export async function addSuppression(params: {
  workspaceId: string | null;
  scope?: 'workspace' | 'global';
  email: string;
  reason: string;
  source: string;
}) {
  const normalized = extractEmailAddress(params.email);
  const hash = sha256Hex(normalized);
  const existing = await db
    .select({ id: suppressions.id })
    .from(suppressions)
    .where(
      and(
        eq(suppressions.emailHash, hash),
        eq(suppressions.scope, params.scope ?? 'workspace'),
        params.workspaceId ? eq(suppressions.workspaceId, params.workspaceId) : isNull(suppressions.workspaceId),
      ),
    )
    .limit(1);
  if (existing.length) return existing[0]!;
  const [inserted] = await db
    .insert(suppressions)
    .values({
      workspaceId: params.scope === 'global' ? null : params.workspaceId,
      scope: params.scope ?? 'workspace',
      email: normalized,
      emailHash: hash,
      reason: params.reason,
      source: params.source,
    })
    .returning();
  return inserted!;
}

export async function submitEmail(input: SubmitEmailInput): Promise<SubmitEmailOutcome | SubmitEmailError> {
  const [ws] = await db.select().from(workspaces).where(eq(workspaces.id, input.workspaceId)).limit(1);
  if (!ws) {
    return { ok: false, httpStatus: 404, code: 'WORKSPACE_NOT_FOUND', message: 'Workspace not found.' };
  }
  if (ws.status !== 'active') {
    return {
      ok: false,
      httpStatus: 403,
      code: 'WORKSPACE_SUSPENDED',
      message: `Workspace is currently ${ws.status}. Sending is disabled.`,
    };
  }

  // Idempotency check
  if (input.idempotencyKey?.trim()) {
    const existing = await db
      .select()
      .from(messages)
      .where(and(eq(messages.workspaceId, ws.id), eq(messages.idempotencyKey, input.idempotencyKey.trim())))
      .limit(1);
    if (existing.length) {
      return {
        ok: true,
        idempotentReplay: true,
        messageId: existing[0]!.id,
        status: existing[0]!.status,
        recipientCount: existing[0]!.recipientCount,
        suppressedRecipients: [],
        environment: existing[0]!.environment as 'test' | 'live',
      };
    }
  }

  if (!isValidEmailSyntax(input.from)) {
    return { ok: false, httpStatus: 400, code: 'INVALID_FROM', message: 'Sender "from" address is invalid.' };
  }

  const fromDomain = extractDomainFromEmail(input.from);
  if (!fromDomain) {
    return { ok: false, httpStatus: 400, code: 'INVALID_FROM_DOMAIN', message: 'Sender domain could not be parsed.' };
  }

  // Domain lookup & verification check
  const [domainRow] = await db
    .select()
    .from(domains)
    .where(and(eq(domains.workspaceId, ws.id), eq(domains.domain, fromDomain)))
    .limit(1);

  if (domainRow?.status === 'suspended') {
    return { ok: false, httpStatus: 403, code: 'DOMAIN_SUSPENDED', message: `Domain ${fromDomain} is suspended.` };
  }

  if (input.environment === 'live' && (!domainRow || domainRow.status !== 'verified')) {
    return {
      ok: false,
      httpStatus: 403,
      code: 'DOMAIN_NOT_VERIFIED',
      message: `Live sends require a verified domain for ${fromDomain}. Add and verify its DNS records first, or switch to the Test environment.`,
    };
  }

  const toList = input.to.map((e) => extractEmailAddress(e)).filter(Boolean);
  const ccList = (input.cc ?? []).map((e) => extractEmailAddress(e)).filter(Boolean);
  const bccList = (input.bcc ?? []).map((e) => extractEmailAddress(e)).filter(Boolean);
  const allRecipients = [
    ...toList.map((r) => ({ recipient: r, type: 'to' as const })),
    ...ccList.map((r) => ({ recipient: r, type: 'cc' as const })),
    ...bccList.map((r) => ({ recipient: r, type: 'bcc' as const })),
  ];

  if (!toList.length) {
    return { ok: false, httpStatus: 400, code: 'MISSING_RECIPIENT', message: 'At least one "to" recipient is required.' };
  }
  if (allRecipients.length > MAX_RECIPIENTS) {
    return {
      ok: false,
      httpStatus: 400,
      code: 'TOO_MANY_RECIPIENTS',
      message: `Maximum ${MAX_RECIPIENTS} recipients allowed per request.`,
    };
  }
  for (const r of allRecipients) {
    if (!isValidEmailSyntax(r.recipient)) {
      return { ok: false, httpStatus: 400, code: 'INVALID_RECIPIENT', message: `Invalid recipient email: ${r.recipient}` };
    }
  }
  if (input.replyTo && !isValidEmailSyntax(input.replyTo)) {
    return { ok: false, httpStatus: 400, code: 'INVALID_REPLY_TO', message: 'Invalid replyTo email address.' };
  }

  // Resolve template if provided
  let subject = (input.subject ?? '').trim();
  let htmlBody = input.html ?? null;
  let textBody = input.text ?? null;
  if (input.templateId) {
    const [tpl] = await db
      .select()
      .from(templates)
      .where(and(eq(templates.id, input.templateId), eq(templates.workspaceId, ws.id)))
      .limit(1);
    if (!tpl) {
      return { ok: false, httpStatus: 404, code: 'TEMPLATE_NOT_FOUND', message: 'Referenced template was not found.' };
    }
    const vars = input.variables ?? {};
    subject = renderTemplateString(subject || tpl.subject, vars, false);
    htmlBody = renderTemplateString(tpl.htmlBody, vars, true);
    textBody = tpl.textBody ? renderTemplateString(tpl.textBody, vars, false) : textBody;
  }

  if (!subject) {
    return { ok: false, httpStatus: 400, code: 'MISSING_SUBJECT', message: 'Email subject is required.' };
  }
  if (!htmlBody && !textBody) {
    return {
      ok: false,
      httpStatus: 400,
      code: 'MISSING_BODY',
      message: 'Provide either "html", "text", or a valid "templateId".',
    };
  }
  const bodySize = Buffer.byteLength((htmlBody ?? '') + (textBody ?? '') + subject, 'utf8');
  if (bodySize > MAX_BODY_BYTES) {
    return { ok: false, httpStatus: 413, code: 'PAYLOAD_TOO_LARGE', message: 'Email content exceeds 256 KB limit.' };
  }

  // Schedule validation
  let scheduledDate: Date | null = null;
  if (input.scheduledFor) {
    const parsed = new Date(input.scheduledFor);
    if (Number.isNaN(parsed.getTime())) {
      return { ok: false, httpStatus: 400, code: 'INVALID_SCHEDULE', message: 'scheduledFor must be a valid ISO-8601 timestamp.' };
    }
    const maxFuture = Date.now() + 30 * 24 * 60 * 60 * 1000;
    if (parsed.getTime() > maxFuture) {
      return { ok: false, httpStatus: 400, code: 'SCHEDULE_TOO_FAR', message: 'scheduledFor cannot be more than 30 days ahead.' };
    }
    if (parsed.getTime() > Date.now() + 5000) {
      scheduledDate = parsed;
    }
  }

  // Check suppressions
  const hashes = Array.from(new Set(allRecipients.map((r) => sha256Hex(r.recipient))));
  const suppressedRows = await db
    .select({ emailHash: suppressions.emailHash })
    .from(suppressions)
    .where(
      and(
        inArray(suppressions.emailHash, hashes),
        or(eq(suppressions.scope, 'global'), eq(suppressions.workspaceId, ws.id)),
      ),
    );
  const suppressedSet = new Set(suppressedRows.map((r) => r.emailHash));
  const eligible = allRecipients.filter((r) => !suppressedSet.has(sha256Hex(r.recipient)));
  const suppressedRecipients = allRecipients
    .filter((r) => suppressedSet.has(sha256Hex(r.recipient)))
    .map((r) => r.recipient);

  if (!eligible.length) {
    return {
      ok: false,
      httpStatus: 422,
      code: 'ALL_RECIPIENTS_SUPPRESSED',
      message: 'Every recipient is on the suppression list (bounced, complained, unsubscribed, or blocked).',
    };
  }

  // Quota check
  const period = currentBillingPeriod();
  const used = await getMonthlyEmailUsage(ws.id, period);
  if (ws.overagePolicy === 'reject' && used + eligible.length > ws.monthlyQuota) {
    return {
      ok: false,
      httpStatus: 429,
      code: 'QUOTA_EXCEEDED',
      message: `Monthly quota (${ws.monthlyQuota.toLocaleString()} sends) reached. Used: ${used.toLocaleString()}. No automatic upgrade or hidden overage charge is applied.`,
    };
  }

  // Transactional outbox: persist message + recipients + usage ledger + delivery events + durable queue job
  const trimmedIdem = input.idempotencyKey?.trim() || null;
  let created: typeof messages.$inferSelect;
  try {
    created = await db.transaction(async (tx) => {
    const [msg] = await tx
      .insert(messages)
      .values({
        workspaceId: ws.id,
        domainId: domainRow?.id ?? null,
        templateId: input.templateId ?? null,
        campaignId: input.campaignId ?? null,
        environment: input.environment,
        fromAddress: input.from.trim(),
        replyTo: input.replyTo?.trim() ?? null,
        subject,
        htmlBody,
        textBody,
        headers: input.headers ?? {},
        tags: input.tags ?? {},
        status: 'queued',
        recipientCount: eligible.length,
        idempotencyKey: input.idempotencyKey?.trim() || null,
        scheduledFor: scheduledDate,
      })
      .returning();

    const messageId = msg!.id;

    await tx.insert(messageRecipients).values([
      ...eligible.map((r) => ({
        messageId,
        workspaceId: ws.id,
        recipient: r.recipient,
        recipientType: r.type,
        state: 'queued',
      })),
      ...suppressedRecipients.map((addr) => ({
        messageId,
        workspaceId: ws.id,
        recipient: addr,
        recipientType: 'to',
        state: 'failed',
        safeErrorCode: 'SUPPRESSED',
      })),
    ]);

    await tx.insert(deliveryEvents).values([
      {
        workspaceId: ws.id,
        messageId,
        eventType: 'accepted_by_api',
        source: input.source ?? 'api',
        diagnostic: `Accepted ${eligible.length} eligible recipient(s).${suppressedRecipients.length ? ` Skipped ${suppressedRecipients.length} suppressed.` : ''}`,
      },
      {
        workspaceId: ws.id,
        messageId,
        eventType: 'queued',
        source: 'system',
        diagnostic: scheduledDate
          ? `Scheduled in durable queue for ${scheduledDate.toISOString()}.`
          : 'Enqueued in durable PostgreSQL queue awaiting sending worker.',
      },
    ]);

    await tx
      .insert(usageRecords)
      .values({
        workspaceId: ws.id,
        metric: 'email_send',
        quantity: eligible.length,
        environment: input.environment,
        period,
        idempotencyKey: `msg:${messageId}`,
        source: input.source ?? 'api',
      })
      .onConflictDoNothing();

    await tx.insert(queueJobs).values({
      workspaceId: ws.id,
      jobType: 'send_email',
      payloadRef: messageId,
      payload: { messageId },
      status: 'pending',
      runAt: scheduledDate ?? new Date(),
      maxAttempts: 5,
    });

    return msg!;
    });
  } catch (err) {
    // Recover gracefully if two concurrent requests raced with the same Idempotency-Key
    if (trimmedIdem && isPgUniqueViolation(err)) {
      const [existing] = await db
        .select()
        .from(messages)
        .where(and(eq(messages.workspaceId, ws.id), eq(messages.idempotencyKey, trimmedIdem)))
        .limit(1);
      if (existing) {
        return {
          ok: true,
          idempotentReplay: true,
          messageId: existing.id,
          status: existing.status,
          recipientCount: existing.recipientCount,
          suppressedRecipients: [],
          environment: existing.environment as 'test' | 'live',
        };
      }
    }
    throw err;
  }

  if (isFirestoreEngineConfigured()) {
    void enqueueSyncEvent({
      workspaceId: ws.id,
      targetStore: 'firestore_engine',
      entityType: 'message',
      entityId: created.id,
      operation: 'upsert',
      idempotencyKey: `msg:create:${created.id}`,
      payload: {
        workspaceId: ws.id,
        environment: created.environment,
        fromAddress: created.fromAddress,
        subject: created.subject,
        status: created.status,
        recipientCount: created.recipientCount,
        createdAt: created.createdAt.toISOString(),
      },
    });
  }

  if (!scheduledDate) {
    scheduleWorkerDrain();
  }

  return {
    ok: true,
    messageId: created.id,
    status: created.status,
    recipientCount: eligible.length,
    suppressedRecipients,
    environment: input.environment,
  };
}

export async function recordDeliveryEvent(params: {
  workspaceId: string;
  messageId?: string | null;
  recipient?: string | null;
  eventType: string;
  source: string;
  providerEventId?: string | null;
  diagnostic: string;
  metadata?: Record<string, unknown>;
  occurredAt?: Date;
}) {
  const inserted = await db
    .insert(deliveryEvents)
    .values({
      workspaceId: params.workspaceId,
      messageId: params.messageId ?? null,
      recipient: params.recipient ?? null,
      eventType: params.eventType,
      source: params.source,
      providerEventId: params.providerEventId ?? null,
      diagnostic: params.diagnostic,
      metadata: params.metadata ?? {},
      occurredAt: params.occurredAt ?? new Date(),
    })
    .onConflictDoNothing()
    .returning();

  const eventRow = inserted[0];
  if (!eventRow) return null; // Duplicate providerEventId deduplicated

  const messageStateEvents = new Set([
    'accepted_by_api',
    'queued',
    'processing',
    'provider_accepted',
    'delivered',
    'deferred',
    'bounced',
    'complained',
    'failed',
    'cancelled',
  ]);

  if (params.messageId && messageStateEvents.has(params.eventType)) {
    const [currentMsg] = await db
      .select({ status: messages.status })
      .from(messages)
      .where(eq(messages.id, params.messageId))
      .limit(1);

    const shouldAdvanceMessage = !currentMsg || isValidMessageStatusTransition(currentMsg.status, params.eventType);
    if (shouldAdvanceMessage) {
      await db
        .update(messages)
        .set({ status: params.eventType, updatedAt: new Date() })
        .where(eq(messages.id, params.messageId));
    }

    if (params.recipient) {
      const [currentRecip] = await db
        .select({ id: messageRecipients.id, state: messageRecipients.state })
        .from(messageRecipients)
        .where(
          and(
            eq(messageRecipients.messageId, params.messageId),
            eq(messageRecipients.recipient, params.recipient.toLowerCase()),
          ),
        )
        .limit(1);
      if (currentRecip && isValidMessageStatusTransition(currentRecip.state, params.eventType)) {
        await db
          .update(messageRecipients)
          .set({ state: params.eventType, providerEventId: params.providerEventId ?? null, updatedAt: new Date() })
          .where(eq(messageRecipients.id, currentRecip.id));
      }
    } else if (shouldAdvanceMessage) {
      await db
        .update(messageRecipients)
        .set({ state: params.eventType, updatedAt: new Date() })
        .where(
          and(eq(messageRecipients.messageId, params.messageId), sql`${messageRecipients.safeErrorCode} IS DISTINCT FROM 'SUPPRESSED'`),
        );
    }
  }

  // Auto-suppress on bounce/complaint/unsubscribe
  if (params.recipient && (params.eventType === 'bounced' || params.eventType === 'complained')) {
    await addSuppression({
      workspaceId: params.workspaceId,
      scope: 'workspace',
      email: params.recipient,
      reason: params.eventType === 'bounced' ? 'hard_bounce' : 'complaint',
      source: params.source,
    });
    await db
      .update(contacts)
      .set({ consentStatus: params.eventType })
      .where(and(eq(contacts.workspaceId, params.workspaceId), eq(contacts.email, params.recipient.toLowerCase())));
  }

  // Fan out to matching enabled webhook endpoints
  const webhookEventName =
    params.eventType === 'inbound_received' ? 'inbound.received' : `message.${params.eventType}`;
  const endpoints = await db
    .select()
    .from(webhookEndpoints)
    .where(and(eq(webhookEndpoints.workspaceId, params.workspaceId), eq(webhookEndpoints.enabled, true)));

  const matching = endpoints.filter(
    (ep) => ep.eventFilters.includes('*') || ep.eventFilters.includes(webhookEventName),
  );
  if (matching.length) {
    await db.insert(queueJobs).values(
      matching.map((ep) => ({
        workspaceId: params.workspaceId,
        jobType: 'deliver_webhook',
        payloadRef: `${ep.id}:${eventRow.id}`,
        payload: {
          endpointId: ep.id,
          eventId: eventRow.id,
          eventType: webhookEventName,
          data: {
            messageId: params.messageId,
            recipient: params.recipient,
            eventType: params.eventType,
            source: params.source,
            diagnostic: params.diagnostic,
            occurredAt: eventRow.occurredAt.toISOString(),
          },
        },
        status: 'pending',
        maxAttempts: 5,
      })),
    );
    scheduleWorkerDrain();
  }

  // Trigger matching automations for bounce or generic events
  if (params.eventType === 'bounced' || params.eventType === 'inbound_received') {
    const triggerType = params.eventType === 'bounced' ? 'message_bounced' : 'inbound_received';
    await enqueueAutomationsForTrigger(params.workspaceId, triggerType, {
      messageId: params.messageId,
      recipient: params.recipient,
      eventType: params.eventType,
      ...(params.metadata ?? {}),
    });
  }

  if (isFirestoreEngineConfigured()) {
    void enqueueSyncEvent({
      workspaceId: params.workspaceId,
      targetStore: 'firestore_engine',
      entityType: 'delivery_event',
      entityId: eventRow.id,
      operation: 'upsert',
      idempotencyKey: `ev:${eventRow.id}`,
      payload: {
        workspaceId: params.workspaceId,
        messageId: params.messageId ?? null,
        recipient: params.recipient ?? null,
        eventType: params.eventType,
        source: params.source,
        diagnostic: params.diagnostic,
        occurredAt: eventRow.occurredAt.toISOString(),
      },
    });
  }

  return eventRow;
}

export async function enqueueAutomationsForTrigger(
  workspaceId: string,
  triggerType: string,
  triggerPayload: Record<string, unknown>,
) {
  try {
    const active = await db
      .select({ id: automations.id })
      .from(automations)
      .where(
        and(
          eq(automations.workspaceId, workspaceId),
          eq(automations.triggerType, triggerType),
          eq(automations.status, 'active'),
        ),
      );
    if (!active.length) return;
    await db.insert(queueJobs).values(
      active.map((a) => ({
        workspaceId,
        jobType: 'run_automation',
        payloadRef: a.id,
        payload: { automationId: a.id, triggerPayload, startStepIndex: 0 },
        status: 'pending',
        maxAttempts: 3,
      })),
    );
    scheduleWorkerDrain();
  } catch (err) {
    console.error('Failed to enqueue automation trigger:', err);
  }
}

function backoffSeconds(attempt: number, retryAfter?: number): number {
  if (retryAfter && retryAfter > 0) return Math.min(retryAfter, 3600);
  const base = Math.min(900, 10 * 2 ** Math.max(0, attempt - 1));
  const jitter = Math.floor(Math.random() * Math.max(3, base * 0.2));
  return base + jitter;
}

async function handleSendEmailJob(job: typeof queueJobs.$inferSelect) {
  const messageId = String(job.payload['messageId'] ?? job.payloadRef);
  const [msg] = await db.select().from(messages).where(eq(messages.id, messageId)).limit(1);
  if (!msg || msg.status === 'cancelled' || msg.status === 'delivered' || msg.status === 'provider_accepted') {
    return { done: true as const };
  }

  const [ws] = await db.select().from(workspaces).where(eq(workspaces.id, msg.workspaceId)).limit(1);
  if (!ws || ws.status !== 'active') {
    await db
      .update(messages)
      .set({ status: 'failed', safeErrorCode: 'WORKSPACE_SUSPENDED', safeErrorMessage: 'Workspace suspended.', updatedAt: new Date() })
      .where(eq(messages.id, msg.id));
    return { done: true as const };
  }

  await db.update(messages).set({ status: 'processing', updatedAt: new Date() }).where(eq(messages.id, msg.id));

  const recips = await db.select().from(messageRecipients).where(eq(messageRecipients.messageId, msg.id));
  const activeRecips = recips.filter((r) => r.safeErrorCode !== 'SUPPRESSED');

  // Re-check suppression list right before send
  const stillEligible: typeof activeRecips = [];
  for (const r of activeRecips) {
    const suppressed = await isEmailSuppressed(msg.workspaceId, r.recipient);
    if (suppressed) {
      await db
        .update(messageRecipients)
        .set({ state: 'failed', safeErrorCode: 'SUPPRESSED', updatedAt: new Date() })
        .where(eq(messageRecipients.id, r.id));
    } else {
      stillEligible.push(r);
    }
  }

  if (!stillEligible.length) {
    await db
      .update(messages)
      .set({
        status: 'failed',
        safeErrorCode: 'ALL_RECIPIENTS_SUPPRESSED',
        safeErrorMessage: 'All recipients became suppressed before dispatch.',
        updatedAt: new Date(),
      })
      .where(eq(messages.id, msg.id));
    await recordDeliveryEvent({
      workspaceId: msg.workspaceId,
      messageId: msg.id,
      eventType: 'failed',
      source: 'worker',
      diagnostic: 'All recipients were suppressed during pre-send re-check.',
    });
    return { done: true as const };
  }

  // Domain check for live
  let dkimPayload: { domainName: string; keySelector: string; privateKeyEnc: string } | null = null;
  if (msg.domainId) {
    const [dom] = await db.select().from(domains).where(eq(domains.id, msg.domainId)).limit(1);
    if (dom?.status === 'suspended') {
      await db
        .update(messages)
        .set({ status: 'failed', safeErrorCode: 'DOMAIN_SUSPENDED', safeErrorMessage: 'Sender domain suspended.', updatedAt: new Date() })
        .where(eq(messages.id, msg.id));
      return { done: true as const };
    }
    if (msg.environment === 'live' && dom?.status !== 'verified') {
      await db
        .update(messages)
        .set({ status: 'failed', safeErrorCode: 'DOMAIN_NOT_VERIFIED', safeErrorMessage: 'Sender domain is not verified.', updatedAt: new Date() })
        .where(eq(messages.id, msg.id));
      return { done: true as const };
    }
    if (dom?.dkimPrivateKeyEnc && dom.dkimStatus === 'pass') {
      dkimPayload = {
        domainName: dom.domain,
        keySelector: dom.dkimSelector,
        privateKeyEnc: dom.dkimPrivateKeyEnc,
      };
    }
  }

  // Load provider routing configs
  const configs = await db.select().from(providerConfigs).orderBy(asc(providerConfigs.priority));
  const disabled = new Set(configs.filter((c) => !c.enabled || c.emergencyDisabled).map((c) => c.providerKey));
  const preferred = configs
    .filter((c) => c.providerKey === 'smtp' || c.providerKey === 'resend')
    .map((c) => c.providerKey as 'smtp' | 'resend');

  const provider = selectDeliveryProvider(
    msg.environment as 'test' | 'live',
    disabled,
    preferred.length ? preferred : ['resend', 'smtp'],
  );

  if (!provider) {
    const diagnostic =
      msg.environment === 'live'
        ? 'No live email delivery provider is configured and enabled. Set SMTP_HOST/SMTP_USER/SMTP_PASS or RESEND_API_KEY in server Secrets.'
        : 'Test sandbox provider is disabled by administrator.';
    await db
      .update(messages)
      .set({
        status: 'failed',
        safeErrorCode: 'PROVIDER_NOT_CONFIGURED',
        safeErrorMessage: diagnostic,
        updatedAt: new Date(),
      })
      .where(eq(messages.id, msg.id));
    await recordDeliveryEvent({
      workspaceId: msg.workspaceId,
      messageId: msg.id,
      eventType: 'failed',
      source: 'worker',
      diagnostic,
    });
    return { done: true as const };
  }

  const sendPayload = {
    messageId: msg.id,
    idempotencyKey: msg.idempotencyKey ?? `vrk:${msg.id}`,
    from: msg.fromAddress,
    to: stillEligible.filter((r) => r.recipientType === 'to').map((r) => r.recipient),
    cc: stillEligible.filter((r) => r.recipientType === 'cc').map((r) => r.recipient),
    bcc: stillEligible.filter((r) => r.recipientType === 'bcc').map((r) => r.recipient),
    replyTo: msg.replyTo,
    subject: msg.subject,
    html: msg.htmlBody,
    text: msg.textBody,
    headers: msg.headers ?? {},
    dkim: dkimPayload,
  };

  let result = await provider.send(sendPayload);

  // Safe provider failover: only on live retryable errors when a distinct secondary live adapter is configured & enabled
  if (msg.environment === 'live' && result.outcome === 'retryable_error') {
    const excludePrimary = new Set(disabled);
    excludePrimary.add(provider.key);
    const fallbackProvider = selectDeliveryProvider(
      'live',
      excludePrimary,
      preferred.length ? preferred : ['resend', 'smtp'],
    );
    if (fallbackProvider) {
      await recordDeliveryEvent({
        workspaceId: msg.workspaceId,
        messageId: msg.id,
        eventType: 'deferred',
        source: provider.key,
        diagnostic: `Primary provider (${provider.key}) returned retryable error (${result.safeErrorCode ?? 'DEFERRED'}); attempting safe failover to ${fallbackProvider.key}.`,
      });
      result = await fallbackProvider.send(sendPayload);
    }
  }

  if (result.outcome === 'accepted') {
    await db
      .update(messages)
      .set({
        status: 'provider_accepted',
        providerName: result.providerName,
        providerMessageId: result.providerMessageId ?? null,
        providerRequestId: result.providerRequestId ?? null,
        safeErrorCode: null,
        safeErrorMessage: null,
        updatedAt: new Date(),
      })
      .where(eq(messages.id, msg.id));

    await recordDeliveryEvent({
      workspaceId: msg.workspaceId,
      messageId: msg.id,
      eventType: 'provider_accepted',
      source: result.providerName,
      diagnostic: result.diagnostic,
      metadata: { providerMessageId: result.providerMessageId },
    });
    return { done: true as const };
  }

  if (result.outcome === 'retryable_error' && job.attempts < job.maxAttempts) {
    const delay = backoffSeconds(job.attempts, result.retryAfterSeconds);
    await db
      .update(messages)
      .set({
        status: 'deferred',
        providerName: result.providerName,
        safeErrorCode: result.safeErrorCode ?? 'DEFERRED',
        safeErrorMessage: result.diagnostic,
        updatedAt: new Date(),
      })
      .where(eq(messages.id, msg.id));
    await recordDeliveryEvent({
      workspaceId: msg.workspaceId,
      messageId: msg.id,
      eventType: 'deferred',
      source: result.providerName,
      diagnostic: `${result.diagnostic} Retrying in ${delay}s.`,
    });
    return { done: false as const, retryInSeconds: delay, error: result.diagnostic };
  }

  await db
    .update(messages)
    .set({
      status: 'failed',
      providerName: result.providerName,
      safeErrorCode: result.safeErrorCode ?? 'SEND_FAILED',
      safeErrorMessage: result.diagnostic,
      updatedAt: new Date(),
    })
    .where(eq(messages.id, msg.id));
  await recordDeliveryEvent({
    workspaceId: msg.workspaceId,
    messageId: msg.id,
    eventType: 'failed',
    source: result.providerName,
    diagnostic: result.diagnostic,
  });
  return { done: false as const, deadLetter: true, error: result.diagnostic };
}

async function handleWebhookDeliveryJob(job: typeof queueJobs.$inferSelect) {
  const endpointId = String(job.payload['endpointId'] ?? '');
  const eventId = job.payload['eventId'] ? String(job.payload['eventId']) : null;
  const eventType = String(job.payload['eventType'] ?? 'message.event');
  const data = (job.payload['data'] as Record<string, unknown>) ?? {};

  const [endpoint] = await db.select().from(webhookEndpoints).where(eq(webhookEndpoints.id, endpointId)).limit(1);
  if (!endpoint || !endpoint.enabled) {
    return { done: true as const };
  }

  const urlCheck = validatePublicWebhookUrl(endpoint.url);
  if (!urlCheck.ok) {
    await db.insert(webhookAttempts).values({
      workspaceId: endpoint.workspaceId,
      endpointId: endpoint.id,
      eventId,
      eventType,
      attempt: job.attempts,
      status: 'dead_letter',
      errorMessage: urlCheck.error,
      payloadPreview: data,
    });
    return { done: false as const, deadLetter: true, error: urlCheck.error };
  }

  const isPublic = await verifyHostnameNotPrivate(urlCheck.url.hostname);
  if (!isPublic) {
    const errMsg = 'Blocked webhook delivery: destination hostname resolved to a private or unresolvable address.';
    await db.insert(webhookAttempts).values({
      workspaceId: endpoint.workspaceId,
      endpointId: endpoint.id,
      eventId,
      eventType,
      attempt: job.attempts,
      status: 'failed',
      errorMessage: errMsg,
      payloadPreview: data,
    });
    return { done: false as const, deadLetter: true, error: errMsg };
  }

  let secret: string;
  try {
    secret = decryptString(endpoint.signingSecretEnc);
  } catch {
    const errMsg =
      'Unable to decrypt webhook signing secret. Configure a persistent BACKUP_ENCRYPTION_KEY in server Secrets or recreate this webhook endpoint.';
    await db.insert(webhookAttempts).values({
      workspaceId: endpoint.workspaceId,
      endpointId: endpoint.id,
      eventId,
      eventType,
      attempt: job.attempts,
      status: 'dead_letter',
      errorMessage: errMsg,
      payloadPreview: data,
    });
    return { done: false as const, deadLetter: true, error: errMsg };
  }

  const timestamp = String(Math.floor(Date.now() / 1000));
  const rawBody = JSON.stringify({
    id: eventId ?? crypto.randomUUID(),
    type: eventType,
    createdAt: new Date().toISOString(),
    data,
  });
  const signature = hmacSha256Hex(secret, `${timestamp}.${rawBody}`);

  const started = Date.now();
  const controller = new AbortController();
  const timeout = setTimeout(() => controller.abort(), 10_000);
  try {
    const res = await fetch(endpoint.url, {
      method: 'POST',
      headers: {
        'Content-Type': 'application/json',
        'User-Agent': 'VARKYRO-Webhooks/1.0',
        'X-Varkyro-Event': eventType,
        'X-Varkyro-Event-Id': eventId ?? job.id,
        'X-Varkyro-Timestamp': timestamp,
        'X-Varkyro-Signature': `t=${timestamp},v1=${signature}`,
      },
      body: rawBody,
      redirect: 'manual',
      signal: controller.signal,
    });
    const latencyMs = Date.now() - started;
    if (res.status >= 200 && res.status < 300) {
      await db.insert(webhookAttempts).values({
        workspaceId: endpoint.workspaceId,
        endpointId: endpoint.id,
        eventId,
        eventType,
        attempt: job.attempts,
        responseCode: res.status,
        latencyMs,
        status: 'succeeded',
        payloadPreview: data,
      });
      return { done: true as const };
    }
    const errMsg = `Endpoint responded with HTTP ${res.status}.`;
    const canRetry = job.attempts < job.maxAttempts;
    const delay = backoffSeconds(job.attempts);
    await db.insert(webhookAttempts).values({
      workspaceId: endpoint.workspaceId,
      endpointId: endpoint.id,
      eventId,
      eventType,
      attempt: job.attempts,
      responseCode: res.status,
      latencyMs,
      status: canRetry ? 'failed' : 'dead_letter',
      errorMessage: errMsg,
      nextRetryAt: canRetry ? new Date(Date.now() + delay * 1000) : null,
      payloadPreview: data,
    });
    return canRetry
      ? { done: false as const, retryInSeconds: delay, error: errMsg }
      : { done: false as const, deadLetter: true, error: errMsg };
  } catch (err: unknown) {
    const latencyMs = Date.now() - started;
    const errMsg = err instanceof Error ? err.message : 'Webhook request failed.';
    const canRetry = job.attempts < job.maxAttempts;
    const delay = backoffSeconds(job.attempts);
    await db.insert(webhookAttempts).values({
      workspaceId: endpoint.workspaceId,
      endpointId: endpoint.id,
      eventId,
      eventType,
      attempt: job.attempts,
      latencyMs,
      status: canRetry ? 'failed' : 'dead_letter',
      errorMessage: errMsg,
      nextRetryAt: canRetry ? new Date(Date.now() + delay * 1000) : null,
      payloadPreview: data,
    });
    return canRetry
      ? { done: false as const, retryInSeconds: delay, error: errMsg }
      : { done: false as const, deadLetter: true, error: errMsg };
  } finally {
    clearTimeout(timeout);
  }
}

async function handleCampaignJob(job: typeof queueJobs.$inferSelect) {
  const campaignId = String(job.payload['campaignId'] ?? job.payloadRef);
  const [camp] = await db.select().from(campaigns).where(eq(campaigns.id, campaignId)).limit(1);
  if (!camp || camp.status === 'cancelled' || camp.status === 'sent' || camp.status === 'paused') {
    return { done: true as const };
  }

  await db
    .update(campaigns)
    .set({ status: 'sending', startedAt: camp.startedAt ?? new Date() })
    .where(eq(campaigns.id, camp.id));

  let allContacts = await db
    .select()
    .from(contacts)
    .where(and(eq(contacts.workspaceId, camp.workspaceId), eq(contacts.consentStatus, 'subscribed')));

  if (camp.segmentId) {
    const [seg] = await db.select().from(segments).where(eq(segments.id, camp.segmentId)).limit(1);
    if (seg) {
      allContacts = allContacts.filter((c) => {
        if (seg.rules.tag && !(c.tags ?? []).includes(seg.rules.tag)) return false;
        if (seg.rules.emailContains && !c.email.toLowerCase().includes(seg.rules.emailContains.toLowerCase())) {
          return false;
        }
        return true;
      });
    }
  }

  let queued = 0;
  let skipped = 0;
  const appUrl = (process.env['APP_URL'] || 'http://localhost:3000').replace(/\/$/, '');

  for (let idx = 0; idx < allContacts.length; idx++) {
    const contact = allContacts[idx]!;
    // Re-check campaign status periodically so Cancel/Pause truly halts mid-flight
    if (idx > 0 && idx % 10 === 0) {
      const [fresh] = await db
        .select({ status: campaigns.status })
        .from(campaigns)
        .where(eq(campaigns.id, camp.id))
        .limit(1);
      if (!fresh || fresh.status === 'cancelled' || fresh.status === 'paused') {
        await db
          .update(campaigns)
          .set({
            totalTargeted: allContacts.length,
            totalQueued: queued,
            totalSkippedSuppressed: skipped,
          })
          .where(eq(campaigns.id, camp.id));
        return { done: true as const };
      }
    }
    const suppressed = await isEmailSuppressed(camp.workspaceId, contact.email);
    if (suppressed) {
      skipped++;
      continue;
    }
    const unsubUrl = `${appUrl}/unsubscribe/${contact.unsubscribeToken}`;
    const vars = {
      email: contact.email,
      first_name: contact.firstName ?? '',
      last_name: contact.lastName ?? '',
      unsubscribe_url: unsubUrl,
    };
    const renderedHtml = `${renderTemplateString(camp.htmlBody, vars, true)}\n<p style="font-size:12px;color:#71717a;margin-top:24px;">If you no longer wish to receive these emails, <a href="${unsubUrl}">unsubscribe here</a>.</p>`;
    const renderedText = `${renderTemplateString(camp.textBody || '', vars, false)}\n\nUnsubscribe: ${unsubUrl}`.trim();

    const res = await submitEmail({
      workspaceId: camp.workspaceId,
      environment: camp.environment as 'test' | 'live',
      from: camp.fromAddress,
      to: [contact.email],
      subject: renderTemplateString(camp.subject, vars, false),
      html: renderedHtml,
      text: renderedText,
      headers: {
        'List-Unsubscribe': `<${unsubUrl}>`,
        'List-Unsubscribe-Post': 'List-Unsubscribe=One-Click',
      },
      campaignId: camp.id,
      idempotencyKey: `camp:${camp.id}:${contact.id}`,
      source: 'campaign',
    });

    if (res.ok) {
      queued++;
    } else if (res.code === 'QUOTA_EXCEEDED') {
      await db
        .update(campaigns)
        .set({
          status: 'paused',
          totalTargeted: allContacts.length,
          totalQueued: queued,
          totalSkippedSuppressed: skipped,
        })
        .where(eq(campaigns.id, camp.id));
      return { done: true as const };
    } else {
      skipped++;
    }
  }

  await db
    .update(campaigns)
    .set({
      status: 'sent',
      totalTargeted: allContacts.length,
      totalQueued: queued,
      totalSkippedSuppressed: skipped,
      completedAt: new Date(),
    })
    .where(eq(campaigns.id, camp.id));

  return { done: true as const };
}

async function handleAutomationJob(job: typeof queueJobs.$inferSelect) {
  const automationId = String(job.payload['automationId'] ?? job.payloadRef);
  const triggerPayload = (job.payload['triggerPayload'] as Record<string, unknown>) ?? {};
  const startStepIndex = Number(job.payload['startStepIndex'] ?? 0);
  const existingRunId = job.payload['runId'] ? String(job.payload['runId']) : null;

  const [auto] = await db.select().from(automations).where(eq(automations.id, automationId)).limit(1);
  if (!auto) return { done: true as const };

  let runId = existingRunId;
  let stepLogs: Array<{ stepId: string; type: string; status: string; detail: string; at: string }> = [];

  if (runId) {
    const [existing] = await db.select().from(automationRuns).where(eq(automationRuns.id, runId)).limit(1);
    if (existing) stepLogs = existing.stepLogs ?? [];
  } else {
    const [createdRun] = await db
      .insert(automationRuns)
      .values({
        workspaceId: auto.workspaceId,
        automationId: auto.id,
        triggerPayload,
        status: 'running',
        stepLogs: [],
      })
      .returning();
    runId = createdRun!.id;
    await db
      .update(automations)
      .set({ totalRuns: sql`${automations.totalRuns} + 1`, lastRunAt: new Date() })
      .where(eq(automations.id, auto.id));
    await recordUsage({
      workspaceId: auto.workspaceId,
      metric: 'automation_run',
      source: 'automation',
      idempotencyKey: `autorun:${runId}`,
    });
  }

  const steps = auto.steps ?? [];
  for (let i = startStepIndex; i < steps.length; i++) {
    const step = steps[i]!;
    if (step.type === 'delay') {
      const minutes = Math.max(1, Math.min(10080, Number(step.config['minutes'] || 1)));
      stepLogs.push({
        stepId: step.id,
        type: 'delay',
        status: 'scheduled',
        detail: `Paused workflow for ${minutes} minute(s) via durable queue.`,
        at: new Date().toISOString(),
      });
      await db.update(automationRuns).set({ stepLogs }).where(eq(automationRuns.id, runId));
      await db.insert(queueJobs).values({
        workspaceId: auto.workspaceId,
        jobType: 'run_automation',
        payloadRef: auto.id,
        payload: { automationId: auto.id, triggerPayload, startStepIndex: i + 1, runId },
        status: 'pending',
        runAt: new Date(Date.now() + minutes * 60 * 1000),
      });
      return { done: true as const };
    }

    if (step.type === 'condition') {
      const field = step.config['field'] || 'email';
      const op = step.config['operator'] || 'contains';
      const expected = (step.config['value'] || '').toLowerCase();
      const actual = String(triggerPayload[field] ?? '').toLowerCase();
      const matched =
        op === 'equals' ? actual === expected : op === 'not_empty' ? actual.length > 0 : actual.includes(expected);
      stepLogs.push({
        stepId: step.id,
        type: 'condition',
        status: matched ? 'passed' : 'stopped',
        detail: `Checked ${field} ${op} "${expected}" -> ${matched ? 'true' : 'false'}.`,
        at: new Date().toISOString(),
      });
      if (!matched) {
        await db
          .update(automationRuns)
          .set({ status: 'skipped', stepLogs, completedAt: new Date() })
          .where(eq(automationRuns.id, runId));
        return { done: true as const };
      }
      continue;
    }

    if (step.type === 'send_email' || step.type === 'send_template') {
      const recipient = String(step.config['to'] || triggerPayload['email'] || triggerPayload['recipient'] || '').trim();
      const from = String(step.config['from'] || 'noreply@example.com').trim();
      if (!recipient) {
        stepLogs.push({
          stepId: step.id,
          type: step.type,
          status: 'failed',
          detail: 'No recipient email found in step config or trigger payload.',
          at: new Date().toISOString(),
        });
        continue;
      }
      const res = await submitEmail({
        workspaceId: auto.workspaceId,
        environment: (step.config['environment'] === 'live' ? 'live' : 'test'),
        from,
        to: [recipient],
        subject: step.config['subject'] || 'Automated message',
        html: step.type === 'send_email' ? step.config['html'] || `<p>${step.config['text'] || 'Hello'}</p>` : undefined,
        text: step.config['text'] || undefined,
        templateId: step.type === 'send_template' ? step.config['templateId'] || null : null,
        variables: Object.fromEntries(
          Object.entries(triggerPayload).map(([k, v]) => [k, typeof v === 'string' || typeof v === 'number' ? v : '']),
        ),
        idempotencyKey: `auto:${runId}:${step.id}`,
        source: 'automation',
      });
      stepLogs.push({
        stepId: step.id,
        type: step.type,
        status: res.ok ? 'completed' : 'failed',
        detail: res.ok ? `Queued message ${res.messageId}.` : `${res.code}: ${res.message}`,
        at: new Date().toISOString(),
      });
      continue;
    }

    if (step.type === 'webhook') {
      const endpointId = step.config['endpointId'];
      if (endpointId) {
        await db.insert(queueJobs).values({
          workspaceId: auto.workspaceId,
          jobType: 'deliver_webhook',
          payloadRef: `${endpointId}:${runId}`,
          payload: { endpointId, eventType: 'automation.step', data: { automationId: auto.id, runId, triggerPayload } },
          status: 'pending',
        });
        stepLogs.push({
          stepId: step.id,
          type: 'webhook',
          status: 'queued',
          detail: `Enqueued signed webhook delivery to endpoint ${endpointId}.`,
          at: new Date().toISOString(),
        });
      }
    }
  }

  await db
    .update(automationRuns)
    .set({ status: 'completed', stepLogs, completedAt: new Date() })
    .where(eq(automationRuns.id, runId));
  return { done: true as const };
}

const WORKER_ID = `worker-${crypto.randomBytes(4).toString('hex')}`;
let isDraining = false;
let workerStopped = false;
let drainTimer: NodeJS.Timeout | null = null;
const idleWaiters: Array<() => void> = [];

function notifyIdleWaiters() {
  if (isDraining) return;
  while (idleWaiters.length) {
    const fn = idleWaiters.shift();
    fn?.();
  }
}

export function startWorker(): void {
  workerStopped = false;
}

export function stopWorker(): void {
  workerStopped = true;
  if (drainTimer) {
    clearTimeout(drainTimer);
    drainTimer = null;
  }
}

export function waitForWorkerIdle(timeoutMs = 8000): Promise<void> {
  if (!isDraining) return Promise.resolve();
  return new Promise((resolve) => {
    let settled = false;
    const done = () => {
      if (settled) return;
      settled = true;
      clearTimeout(timer);
      resolve();
    };
    const timer = setTimeout(done, Math.max(100, timeoutMs));
    timer.unref?.();
    idleWaiters.push(done);
  });
}

export async function runWorkerTick(maxJobs = 5): Promise<number> {
  if (isDraining || workerStopped) return 0;
  isDraining = true;
  let processed = 0;
  try {
    for (let i = 0; i < maxJobs; i++) {
      if (workerStopped) break;
      const claimed = await db.transaction(async (tx) => {
        const now = new Date();
        const due = await tx
          .select()
          .from(queueJobs)
          .where(
            or(
              and(inArray(queueJobs.status, ['pending', 'retry_scheduled']), lte(queueJobs.runAt, now)),
              and(eq(queueJobs.status, 'leased'), lte(queueJobs.leaseUntil, now)),
            ),
          )
          .orderBy(asc(queueJobs.runAt))
          .limit(1)
          .for('update', { skipLocked: true });

        const job = due[0];
        if (!job) return null;

        const leaseUntil = new Date(Date.now() + 60_000);
        const [updated] = await tx
          .update(queueJobs)
          .set({
            status: 'leased',
            attempts: job.attempts + 1,
            leaseUntil,
            leasedBy: WORKER_ID,
            updatedAt: now,
          })
          .where(eq(queueJobs.id, job.id))
          .returning();
        return updated ?? null;
      });

      if (!claimed) break;
      processed++;

      try {
        let outcome: { done: true } | { done: false; retryInSeconds?: number; deadLetter?: boolean; error: string };
        if (claimed.jobType === 'send_email') {
          outcome = await handleSendEmailJob(claimed);
        } else if (claimed.jobType === 'deliver_webhook') {
          outcome = await handleWebhookDeliveryJob(claimed);
        } else if (claimed.jobType === 'send_campaign') {
          outcome = await handleCampaignJob(claimed);
        } else if (claimed.jobType === 'run_automation') {
          outcome = await handleAutomationJob(claimed);
        } else {
          outcome = { done: true };
        }

        if (outcome.done) {
          await db
            .update(queueJobs)
            .set({ status: 'completed', leaseUntil: null, updatedAt: new Date() })
            .where(and(eq(queueJobs.id, claimed.id), eq(queueJobs.leasedBy, WORKER_ID)));
        } else if (outcome.deadLetter || claimed.attempts >= claimed.maxAttempts) {
          await db
            .update(queueJobs)
            .set({ status: 'dead_letter', leaseUntil: null, lastError: outcome.error, updatedAt: new Date() })
            .where(and(eq(queueJobs.id, claimed.id), eq(queueJobs.leasedBy, WORKER_ID)));
        } else {
          const delay = outcome.retryInSeconds ?? backoffSeconds(claimed.attempts);
          await db
            .update(queueJobs)
            .set({
              status: 'retry_scheduled',
              leaseUntil: null,
              runAt: new Date(Date.now() + delay * 1000),
              lastError: outcome.error,
              updatedAt: new Date(),
            })
            .where(and(eq(queueJobs.id, claimed.id), eq(queueJobs.leasedBy, WORKER_ID)));
        }
      } catch (err: unknown) {
        const errMsg = err instanceof Error ? err.message : 'Unexpected worker error.';
        console.error(`Worker job ${claimed.id} (${claimed.jobType}) failed:`, err);
        const nextStatus = claimed.attempts >= claimed.maxAttempts ? 'dead_letter' : 'retry_scheduled';
        await db
          .update(queueJobs)
          .set({
            status: nextStatus,
            leaseUntil: null,
            runAt: new Date(Date.now() + backoffSeconds(claimed.attempts) * 1000),
            lastError: errMsg,
            updatedAt: new Date(),
          })
          .where(and(eq(queueJobs.id, claimed.id), eq(queueJobs.leasedBy, WORKER_ID)));
      }
    }
  } finally {
    isDraining = false;
    notifyIdleWaiters();
  }
  return processed;
}

export function scheduleWorkerDrain(delayMs = 200) {
  if (workerStopped || drainTimer) return;
  drainTimer = setTimeout(async () => {
    drainTimer = null;
    if (workerStopped) return;
    try {
      const count = await runWorkerTick(8);
      if (count >= 8 && !workerStopped) scheduleWorkerDrain(400);
    } catch (err) {
      console.error('Worker drain tick error:', err);
    }
  }, delayMs);
  drainTimer.unref?.();
}

export async function getRecentEvents(workspaceId: string, limit = 50) {
  return db
    .select()
    .from(deliveryEvents)
    .where(eq(deliveryEvents.workspaceId, workspaceId))
    .orderBy(desc(deliveryEvents.occurredAt))
    .limit(limit);
}
