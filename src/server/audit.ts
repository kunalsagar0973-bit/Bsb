import { and, eq, sql } from 'drizzle-orm';
import { db } from '../db/index.ts';
import { auditLogs, usageRecords } from '../db/schema.ts';
import { currentBillingPeriod, sha256Hex } from './crypto.ts';

export async function writeAuditLog(params: {
  workspaceId?: string | null;
  actorUserId?: string | null;
  actorEmail?: string | null;
  actorType?: 'user' | 'api_key' | 'system' | 'admin';
  action: string;
  resource: string;
  resourceId?: string | null;
  reason?: string | null;
  metadata?: Record<string, unknown>;
  ip?: string | null;
}) {
  try {
    await db.insert(auditLogs).values({
      workspaceId: params.workspaceId ?? null,
      actorUserId: params.actorUserId ?? null,
      actorEmail: params.actorEmail ?? null,
      actorType: params.actorType ?? 'user',
      action: params.action,
      resource: params.resource,
      resourceId: params.resourceId ?? null,
      reason: params.reason ?? null,
      metadata: params.metadata ?? {},
      ipHash: params.ip ? sha256Hex(params.ip).slice(0, 24) : null,
    });
  } catch (err) {
    console.error('Audit log insert failed:', err);
  }
}

export async function recordUsage(params: {
  workspaceId: string;
  metric: 'email_send' | 'api_call' | 'inbound_email' | 'automation_run' | 'otp_send' | 'email_verify';
  quantity?: number;
  environment?: 'test' | 'live';
  idempotencyKey?: string;
  source: string;
}) {
  try {
    await db
      .insert(usageRecords)
      .values({
        workspaceId: params.workspaceId,
        metric: params.metric,
        quantity: params.quantity ?? 1,
        environment: params.environment ?? 'test',
        period: currentBillingPeriod(),
        idempotencyKey: params.idempotencyKey ?? null,
        source: params.source,
      })
      .onConflictDoNothing();
  } catch (err) {
    console.error('Usage record insert failed:', err);
  }
}

export async function getMonthlyEmailUsage(workspaceId: string, period = currentBillingPeriod()): Promise<number> {
  const rows = await db
    .select({ total: sql<number>`coalesce(sum(${usageRecords.quantity}), 0)::int` })
    .from(usageRecords)
    .where(
      and(
        eq(usageRecords.workspaceId, workspaceId),
        eq(usageRecords.period, period),
        eq(usageRecords.metric, 'email_send'),
      ),
    );
  return rows[0]?.total ?? 0;
}

export async function getUsageBreakdown(workspaceId: string, period = currentBillingPeriod()) {
  const rows = await db
    .select({
      metric: usageRecords.metric,
      total: sql<number>`coalesce(sum(${usageRecords.quantity}), 0)::int`,
    })
    .from(usageRecords)
    .where(and(eq(usageRecords.workspaceId, workspaceId), eq(usageRecords.period, period)))
    .groupBy(usageRecords.metric);

  const map: Record<string, number> = {
    email_send: 0,
    api_call: 0,
    inbound_email: 0,
    automation_run: 0,
    otp_send: 0,
    email_verify: 0,
  };
  for (const r of rows) {
    map[r.metric] = r.total;
  }
  return { period, metrics: map };
}
