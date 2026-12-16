import { Router, type Response } from 'express';
import { and, asc, count, desc, eq, inArray, lte, sql } from 'drizzle-orm';
import { db } from '../db/index.ts';
import {
  auditLogs,
  backupSnapshots,
  contactInquiries,
  deliveryEvents,
  domains,
  invoices,
  messages,
  otpCodes,
  payments,
  providerConfigs,
  queueJobs,
  rateLimitBuckets,
  statusIncidents,
  supportTickets,
  suppressions,
  users,
  workspaces,
} from '../db/schema.ts';
import { requireAdmin, requireAuth, type AuthRequest } from '../middleware/auth.ts';
import { writeAuditLog } from './audit.ts';
import { createEncryptedSnapshot, runRestoreDrill } from './backup-engine.ts';
import { getAllProviderHealth } from './email-providers.ts';
import { addSuppression, runWorkerTick } from './email-engine.ts';
import { isUuid } from './crypto.ts';
import { getActiveDataArchitecture } from './data-ownership.ts';
import { getFirestoreEngineStatus } from './firestore-engine-store.ts';
import { getSyncStats, runSyncReconciliation } from './sync-reconciler.ts';

export const adminRouter = Router();
adminRouter.use(requireAuth, requireAdmin);
adminRouter.param('id', (_req, res, next, value: string) => {
  if (!isUuid(String(value))) {
    res.status(400).json({ error: 'Invalid resource identifier.', code: 'INVALID_ID' });
    return;
  }
  next();
});

async function ensureProviderConfigs() {
  const existing = await db.select().from(providerConfigs).orderBy(asc(providerConfigs.priority));
  if (existing.length) return existing;
  const defaults = [
    {
      providerKey: 'resend',
      displayName: 'Resend HTTPS API',
      enabled: true,
      emergencyDisabled: false,
      priority: 10,
      regions: ['ap-south-1', 'ap-southeast-1', 'us-east-1', 'eu-central-1'],
      notes: 'Requires RESEND_API_KEY env var for live traffic.',
    },
    {
      providerKey: 'smtp',
      displayName: 'SMTP / TLS Relay',
      enabled: true,
      emergencyDisabled: false,
      priority: 20,
      regions: ['ap-south-1', 'ap-southeast-1', 'us-east-1', 'eu-central-1'],
      notes: 'Requires SMTP_HOST, SMTP_PORT, SMTP_USER, SMTP_PASS env vars.',
    },
    {
      providerKey: 'sandbox',
      displayName: 'VARKYRO Test Sandbox',
      enabled: true,
      emergencyDisabled: false,
      priority: 99,
      regions: ['ap-south-1', 'ap-southeast-1', 'us-east-1', 'eu-central-1'],
      notes: 'Local test-environment capture sink. Never sends externally.',
    },
  ];
  return db.insert(providerConfigs).values(defaults).onConflictDoNothing().returning();
}

adminRouter.get('/overview', async (_req: AuthRequest, res: Response) => {
  try {
    const [uCount, wsCount, domCount, msgStates, queueStates, paidSum, openTickets, newInquiries] = await Promise.all([
      db.select({ total: count() }).from(users),
      db.select({ total: count() }).from(workspaces),
      db.select({ total: count() }).from(domains),
      db.select({ status: messages.status, total: count() }).from(messages).groupBy(messages.status),
      db.select({ status: queueJobs.status, total: count() }).from(queueJobs).groupBy(queueJobs.status),
      db
        .select({ total: sql<number>`coalesce(sum(${payments.amountMinor}), 0)::int` })
        .from(payments)
        .where(eq(payments.status, 'paid')),
      db.select({ total: count() }).from(supportTickets).where(inArray(supportTickets.status, ['open', 'in_progress'])),
      db.select({ total: count() }).from(contactInquiries).where(eq(contactInquiries.status, 'new')),
    ]);

    const messagesByState: Record<string, number> = {};
    for (const r of msgStates) messagesByState[r.status] = Number(r.total);
    const queueByState: Record<string, number> = {};
    for (const r of queueStates) queueByState[r.status] = Number(r.total);

    res.json({
      totals: {
        users: Number(uCount[0]?.total ?? 0),
        workspaces: Number(wsCount[0]?.total ?? 0),
        domains: Number(domCount[0]?.total ?? 0),
        verifiedPaidRevenueMinor: Number(paidSum[0]?.total ?? 0),
        openTickets: Number(openTickets[0]?.total ?? 0),
        newInquiries: Number(newInquiries[0]?.total ?? 0),
      },
      messagesByState,
      queueByState,
      providers: getAllProviderHealth(),
    });
  } catch (err) {
    console.error('Admin overview failed:', err);
    res.status(500).json({ error: 'Failed to load admin overview.' });
  }
});

adminRouter.get('/workspaces', async (_req: AuthRequest, res: Response) => {
  const rows = await db
    .select({
      id: workspaces.id,
      name: workspaces.name,
      slug: workspaces.slug,
      planId: workspaces.planId,
      monthlyQuota: workspaces.monthlyQuota,
      status: workspaces.status,
      region: workspaces.region,
      billingCurrency: workspaces.billingCurrency,
      createdAt: workspaces.createdAt,
      ownerEmail: users.email,
    })
    .from(workspaces)
    .leftJoin(users, eq(workspaces.ownerId, users.id))
    .orderBy(desc(workspaces.createdAt))
    .limit(100);
  res.json({ workspaces: rows });
});

adminRouter.patch('/workspaces/:id', async (req: AuthRequest, res: Response) => {
  const id = String(req.params['id'] ?? '');
  const body = req.body as { status?: string; planId?: string; monthlyQuota?: number; reason?: string };
  const reason = String(body?.reason ?? '').trim();
  if (reason.length < 3) {
    res.status(400).json({ error: 'An audit reason is required for admin workspace mutations.' });
    return;
  }
  const [before] = await db.select().from(workspaces).where(eq(workspaces.id, id)).limit(1);
  if (!before) {
    res.status(404).json({ error: 'Workspace not found.' });
    return;
  }
  const updates: Partial<typeof workspaces.$inferInsert> = {};
  if (body.status && ['active', 'suspended', 'throttled'].includes(body.status)) updates.status = body.status;
  if (body.planId && ['free', 'starter', 'growth', 'pro', 'business', 'enterprise'].includes(body.planId)) {
    updates.planId = body.planId;
  }
  if (typeof body.monthlyQuota === 'number' && body.monthlyQuota >= 0 && body.monthlyQuota <= 100_000_000) {
    updates.monthlyQuota = Math.floor(body.monthlyQuota);
  }
  if (Object.keys(updates).length === 0) {
    res.status(400).json({ error: 'No valid workspace fields supplied to update.' });
    return;
  }
  const [after] = await db.update(workspaces).set(updates).where(eq(workspaces.id, id)).returning();
  await writeAuditLog({
    workspaceId: id,
    actorUserId: req.authUser!.id,
    actorEmail: req.authUser!.email,
    actorType: 'admin',
    action: 'admin.workspace.updated',
    resource: 'workspace',
    resourceId: id,
    reason,
    metadata: {
      before: { status: before.status, planId: before.planId, monthlyQuota: before.monthlyQuota },
      after: { status: after!.status, planId: after!.planId, monthlyQuota: after!.monthlyQuota },
    },
    ip: req.ip,
  });
  res.json({ workspace: after });
});

adminRouter.get('/domains', async (_req: AuthRequest, res: Response) => {
  const rows = await db
    .select({
      id: domains.id,
      workspaceId: domains.workspaceId,
      domain: domains.domain,
      purpose: domains.purpose,
      status: domains.status,
      spfStatus: domains.spfStatus,
      dkimStatus: domains.dkimStatus,
      dmarcStatus: domains.dmarcStatus,
      lastCheckedAt: domains.lastCheckedAt,
      workspaceName: workspaces.name,
    })
    .from(domains)
    .leftJoin(workspaces, eq(domains.workspaceId, workspaces.id))
    .orderBy(desc(domains.createdAt))
    .limit(100);
  res.json({ domains: rows });
});

adminRouter.patch('/domains/:id', async (req: AuthRequest, res: Response) => {
  const id = String(req.params['id'] ?? '');
  const body = req.body as { status?: string; reason?: string };
  if (!body.reason || body.reason.trim().length < 3) {
    res.status(400).json({ error: 'Audit reason is required.' });
    return;
  }
  if (!body.status || !['pending', 'suspended'].includes(body.status)) {
    res.status(400).json({ error: 'Admins can only suspend a domain or reset it to pending for real DNS re-verification.' });
    return;
  }
  const [updated] = await db.update(domains).set({ status: body.status }).where(eq(domains.id, id)).returning();
  if (!updated) {
    res.status(404).json({ error: 'Domain not found.' });
    return;
  }
  await writeAuditLog({
    workspaceId: updated.workspaceId,
    actorUserId: req.authUser!.id,
    actorEmail: req.authUser!.email,
    actorType: 'admin',
    action: `admin.domain.${body.status}`,
    resource: 'domain',
    resourceId: id,
    reason: body.reason.trim(),
    ip: req.ip,
  });
  res.json({ domain: { ...updated, dkimPrivateKeyEnc: undefined } });
});

adminRouter.get('/queue', async (_req: AuthRequest, res: Response) => {
  const rows = await db.select().from(queueJobs).orderBy(desc(queueJobs.createdAt)).limit(100);
  res.json({ jobs: rows });
});

adminRouter.post('/queue/:id/replay', async (req: AuthRequest, res: Response) => {
  const id = String(req.params['id'] ?? '');
  const [updated] = await db
    .update(queueJobs)
    .set({ status: 'pending', runAt: new Date(), leaseUntil: null, lastError: null, attempts: 0, updatedAt: new Date() })
    .where(and(eq(queueJobs.id, id), inArray(queueJobs.status, ['dead_letter', 'retry_scheduled', 'cancelled'])))
    .returning();
  if (!updated) {
    res.status(404).json({ error: 'Job not found or not replayable.' });
    return;
  }
  await writeAuditLog({
    workspaceId: updated.workspaceId,
    actorUserId: req.authUser!.id,
    actorEmail: req.authUser!.email,
    actorType: 'admin',
    action: 'admin.queue.replayed',
    resource: 'queue_job',
    resourceId: id,
    ip: req.ip,
  });
  res.json({ job: updated });
});

adminRouter.post('/queue/:id/cancel', async (req: AuthRequest, res: Response) => {
  const id = String(req.params['id'] ?? '');
  const [updated] = await db
    .update(queueJobs)
    .set({ status: 'cancelled', leaseUntil: null, updatedAt: new Date() })
    .where(and(eq(queueJobs.id, id), inArray(queueJobs.status, ['pending', 'retry_scheduled'])))
    .returning();
  if (!updated) {
    res.status(404).json({ error: 'Job not found or not cancellable.' });
    return;
  }
  res.json({ job: updated });
});

adminRouter.post('/queue/drain', async (_req: AuthRequest, res: Response) => {
  const processed = await runWorkerTick(15);
  res.json({ processed });
});

adminRouter.get('/providers', async (_req: AuthRequest, res: Response) => {
  const configs = await ensureProviderConfigs();
  const health = getAllProviderHealth();
  res.json({ configs, health });
});

adminRouter.patch('/providers/:id', async (req: AuthRequest, res: Response) => {
  const id = String(req.params['id'] ?? '');
  const body = req.body as { enabled?: boolean; emergencyDisabled?: boolean; priority?: number; notes?: string };
  const updates: Partial<typeof providerConfigs.$inferInsert> = { updatedAt: new Date() };
  if (typeof body.enabled === 'boolean') updates.enabled = body.enabled;
  if (typeof body.emergencyDisabled === 'boolean') updates.emergencyDisabled = body.emergencyDisabled;
  if (typeof body.priority === 'number') updates.priority = Math.max(1, Math.min(999, Math.floor(body.priority)));
  if (typeof body.notes === 'string') updates.notes = body.notes.slice(0, 300);
  const [updated] = await db.update(providerConfigs).set(updates).where(eq(providerConfigs.id, id)).returning();
  if (!updated) {
    res.status(404).json({ error: 'Provider config not found.' });
    return;
  }
  await writeAuditLog({
    actorUserId: req.authUser!.id,
    actorEmail: req.authUser!.email,
    actorType: 'admin',
    action: 'admin.provider.updated',
    resource: 'provider_config',
    resourceId: updated.providerKey,
    metadata: updates,
    ip: req.ip,
  });
  res.json({ config: updated });
});

adminRouter.get('/abuse', async (_req: AuthRequest, res: Response) => {
  const [stats, globalSupps] = await Promise.all([
    db
      .select({
        workspaceId: deliveryEvents.workspaceId,
        workspaceName: workspaces.name,
        eventType: deliveryEvents.eventType,
        total: count(),
      })
      .from(deliveryEvents)
      .leftJoin(workspaces, eq(deliveryEvents.workspaceId, workspaces.id))
      .groupBy(deliveryEvents.workspaceId, workspaces.name, deliveryEvents.eventType),
    db.select().from(suppressions).where(eq(suppressions.scope, 'global')).orderBy(desc(suppressions.createdAt)).limit(100),
  ]);

  const byWs = new Map<string, { workspaceId: string; workspaceName: string; total: number; bounced: number; complained: number; failed: number }>();
  for (const r of stats) {
    const entry = byWs.get(r.workspaceId) ?? {
      workspaceId: r.workspaceId,
      workspaceName: r.workspaceName ?? 'Unknown',
      total: 0,
      bounced: 0,
      complained: 0,
      failed: 0,
    };
    const n = Number(r.total);
    if (r.eventType === 'provider_accepted' || r.eventType === 'delivered') entry.total += n;
    if (r.eventType === 'bounced') entry.bounced += n;
    if (r.eventType === 'complained') entry.complained += n;
    if (r.eventType === 'failed') entry.failed += n;
    byWs.set(r.workspaceId, entry);
  }
  res.json({ workspaceRisk: Array.from(byWs.values()), globalSuppressions: globalSupps });
});

adminRouter.post('/abuse/global-suppression', async (req: AuthRequest, res: Response) => {
  const body = req.body as { email?: string; reason?: string };
  if (!body.email || !body.email.includes('@')) {
    res.status(400).json({ error: 'Valid email is required.' });
    return;
  }
  const row = await addSuppression({
    workspaceId: null,
    scope: 'global',
    email: body.email,
    reason: body.reason?.trim() || 'policy',
    source: `admin:${req.authUser!.email}`,
  });
  await writeAuditLog({
    actorUserId: req.authUser!.id,
    actorEmail: req.authUser!.email,
    actorType: 'admin',
    action: 'admin.suppression.global_added',
    resource: 'suppression',
    resourceId: row.id,
    metadata: { email: body.email },
  });
  res.status(201).json({ suppression: row });
});

adminRouter.get('/billing', async (_req: AuthRequest, res: Response) => {
  const [invRows, payRows] = await Promise.all([
    db.select().from(invoices).orderBy(desc(invoices.createdAt)).limit(100),
    db.select().from(payments).orderBy(desc(payments.createdAt)).limit(100),
  ]);
  res.json({ invoices: invRows, payments: payRows });
});

adminRouter.get('/support', async (_req: AuthRequest, res: Response) => {
  const [tickets, inquiries] = await Promise.all([
    db.select().from(supportTickets).orderBy(desc(supportTickets.createdAt)).limit(100),
    db.select().from(contactInquiries).orderBy(desc(contactInquiries.createdAt)).limit(100),
  ]);
  res.json({ tickets, inquiries });
});

adminRouter.patch('/support/:id', async (req: AuthRequest, res: Response) => {
  const id = String(req.params['id'] ?? '');
  const body = req.body as { status?: string; adminNote?: string };
  const updates: Partial<typeof supportTickets.$inferInsert> = { updatedAt: new Date() };
  if (body.status && ['open', 'in_progress', 'resolved', 'closed'].includes(body.status)) updates.status = body.status;
  if (typeof body.adminNote === 'string') updates.adminNote = body.adminNote.slice(0, 2000);
  const [updated] = await db.update(supportTickets).set(updates).where(eq(supportTickets.id, id)).returning();
  if (!updated) {
    res.status(404).json({ error: 'Ticket not found.' });
    return;
  }
  await writeAuditLog({
    workspaceId: updated.workspaceId,
    actorUserId: req.authUser!.id,
    actorEmail: req.authUser!.email,
    actorType: 'admin',
    action: 'admin.support.updated',
    resource: 'support_ticket',
    resourceId: id,
    metadata: { status: updated.status },
    ip: req.ip,
  });
  res.json({ ticket: updated });
});

adminRouter.patch('/inquiries/:id', async (req: AuthRequest, res: Response) => {
  const id = String(req.params['id'] ?? '');
  const body = req.body as { status?: string };
  if (!body.status || !['new', 'reviewed', 'replied', 'archived'].includes(body.status)) {
    res.status(400).json({ error: 'Status must be new, reviewed, replied, or archived.' });
    return;
  }
  const [updated] = await db
    .update(contactInquiries)
    .set({ status: body.status })
    .where(eq(contactInquiries.id, id))
    .returning();
  if (!updated) {
    res.status(404).json({ error: 'Inquiry not found.' });
    return;
  }
  await writeAuditLog({
    actorUserId: req.authUser!.id,
    actorEmail: req.authUser!.email,
    actorType: 'admin',
    action: 'admin.inquiry.updated',
    resource: 'contact_inquiry',
    resourceId: id,
    metadata: { status: updated.status },
    ip: req.ip,
  });
  res.json({ inquiry: updated });
});

adminRouter.get('/incidents', async (_req: AuthRequest, res: Response) => {
  const rows = await db.select().from(statusIncidents).orderBy(desc(statusIncidents.createdAt)).limit(50);
  res.json({ incidents: rows });
});

adminRouter.post('/incidents', async (req: AuthRequest, res: Response) => {
  const body = req.body as { title?: string; component?: string; severity?: string; status?: string; message?: string };
  if (!body.title?.trim() || !body.message?.trim() || !body.component?.trim()) {
    res.status(400).json({ error: 'Title, component, and message are required.' });
    return;
  }
  const [created] = await db
    .insert(statusIncidents)
    .values({
      title: body.title.trim().slice(0, 140),
      component: body.component.trim().slice(0, 80),
      severity: ['operational', 'degraded', 'partial_outage', 'major_outage', 'maintenance'].includes(String(body.severity))
        ? String(body.severity)
        : 'degraded',
      status: ['investigating', 'identified', 'monitoring', 'resolved'].includes(String(body.status))
        ? String(body.status)
        : 'investigating',
      message: body.message.trim().slice(0, 2000),
      createdBy: req.authUser!.id,
    })
    .returning();
  res.status(201).json({ incident: created });
});

adminRouter.patch('/incidents/:id', async (req: AuthRequest, res: Response) => {
  const id = String(req.params['id'] ?? '');
  const body = req.body as { status?: string; message?: string };
  const status = ['investigating', 'identified', 'monitoring', 'resolved'].includes(String(body.status))
    ? String(body.status)
    : undefined;
  if (!status && !body.message?.trim()) {
    res.status(400).json({ error: 'Provide a valid status or updated message.' });
    return;
  }
  const [updated] = await db
    .update(statusIncidents)
    .set({
      ...(status ? { status, resolvedAt: status === 'resolved' ? new Date() : null } : {}),
      ...(body.message?.trim() ? { message: body.message.trim().slice(0, 2000) } : {}),
    })
    .where(eq(statusIncidents.id, id))
    .returning();
  if (!updated) {
    res.status(404).json({ error: 'Incident not found.' });
    return;
  }
  await writeAuditLog({
    actorUserId: req.authUser!.id,
    actorEmail: req.authUser!.email,
    actorType: 'admin',
    action: 'admin.incident.updated',
    resource: 'status_incident',
    resourceId: id,
    metadata: { status: updated.status },
    ip: req.ip,
  });
  res.json({ incident: updated });
});

adminRouter.get('/backups', async (_req: AuthRequest, res: Response) => {
  const rows = await db.select().from(backupSnapshots).orderBy(desc(backupSnapshots.createdAt)).limit(50);
  res.json({ backups: rows });
});

adminRouter.post('/backups', async (req: AuthRequest, res: Response) => {
  try {
    const snap = await createEncryptedSnapshot(req.authUser!.id);
    await writeAuditLog({
      actorUserId: req.authUser!.id,
      actorEmail: req.authUser!.email,
      actorType: 'admin',
      action: 'admin.backup.created',
      resource: 'backup_snapshot',
      resourceId: snap.id,
      metadata: { sizeBytes: snap.sizeBytes, keyMode: snap.keyMode },
      ip: req.ip,
    });
    res.status(201).json({ backup: snap });
  } catch (err) {
    console.error('Backup snapshot failed:', err);
    res.status(500).json({ error: 'Failed to create encrypted backup snapshot.' });
  }
});

adminRouter.post('/backups/:id/drill', async (req: AuthRequest, res: Response) => {
  try {
    const updated = await runRestoreDrill(String(req.params['id'] ?? ''));
    await writeAuditLog({
      actorUserId: req.authUser!.id,
      actorEmail: req.authUser!.email,
      actorType: 'admin',
      action: 'admin.backup.restore_drill',
      resource: 'backup_snapshot',
      resourceId: updated.id,
      metadata: { status: updated.status, rtoMs: updated.rtoMs },
      ip: req.ip,
    });
    res.json({ backup: updated });
  } catch (err: unknown) {
    res.status(400).json({ error: err instanceof Error ? err.message : 'Restore drill failed.' });
  }
});

adminRouter.get('/audit-logs', async (_req: AuthRequest, res: Response) => {
  const rows = await db.select().from(auditLogs).orderBy(desc(auditLogs.createdAt)).limit(150);
  res.json({ logs: rows });
});

adminRouter.get('/architecture', async (_req: AuthRequest, res: Response) => {
  try {
    const [sync, sizeRes, tablesRes] = await Promise.all([
      getSyncStats(),
      db.execute(sql`SELECT pg_database_size(current_database())::bigint AS total_bytes`),
      db.execute(sql`
        SELECT
          relname AS table_name,
          coalesce(n_live_tup, 0)::bigint AS live_rows,
          pg_total_relation_size(relid)::bigint AS total_bytes
        FROM pg_stat_user_tables
        WHERE schemaname = 'public'
        ORDER BY pg_total_relation_size(relid) DESC, relname ASC
      `),
    ]);

    const sizeRows = (sizeRes as { rows?: Array<{ total_bytes?: string | number }> }).rows ?? [];
    const tableRows =
      (tablesRes as { rows?: Array<{ table_name?: string; live_rows?: string | number; total_bytes?: string | number }> })
        .rows ?? [];

    res.json({
      architecture: getActiveDataArchitecture(),
      firestore: getFirestoreEngineStatus(),
      sync,
      storage: {
        totalBytes: Number(sizeRows[0]?.total_bytes ?? 0),
        tableCount: tableRows.length,
        tables: tableRows.map((r) => ({
          tableName: String(r.table_name ?? ''),
          liveRows: Number(r.live_rows ?? 0),
          totalBytes: Number(r.total_bytes ?? 0),
        })),
      },
    });
  } catch (err) {
    console.error('Admin architecture lookup failed:', err);
    res.status(500).json({ error: 'Failed to load architecture status.' });
  }
});

adminRouter.post('/architecture/reconcile', async (req: AuthRequest, res: Response) => {
  try {
    const run = await runSyncReconciliation({ triggeredBy: req.authUser!.id });
    await writeAuditLog({
      actorUserId: req.authUser!.id,
      actorEmail: req.authUser!.email,
      actorType: 'admin',
      action: 'admin.architecture.reconcile',
      resource: 'reconciliation_run',
      resourceId: run.id,
      metadata: {
        status: run.status,
        processed: run.eventsProcessed,
        synced: run.eventsSynced,
        failed: run.eventsFailed,
        drift: run.driftCount,
      },
      ip: req.ip,
    });
    res.json({ run });
  } catch (err) {
    console.error('Sync reconciliation failed:', err);
    res.status(500).json({ error: 'Failed to run sync reconciliation.' });
  }
});

adminRouter.post('/retention/run', async (req: AuthRequest, res: Response) => {
  try {
    const now = new Date();
    const [removedLimits, removedOtps] = await Promise.all([
      db.delete(rateLimitBuckets).where(lte(rateLimitBuckets.resetAt, now)).returning({ key: rateLimitBuckets.key }),
      db.delete(otpCodes).where(lte(otpCodes.expiresAt, now)).returning({ id: otpCodes.id }),
    ]);

    const deletedRateLimits = removedLimits.length;
    const deletedOtps = removedOtps.length;

    await writeAuditLog({
      actorUserId: req.authUser!.id,
      actorEmail: req.authUser!.email,
      actorType: 'admin',
      action: 'admin.retention.pruned',
      resource: 'retention',
      metadata: { deletedRateLimits, deletedOtps },
      ip: req.ip,
    });

    res.json({ deletedRateLimits, deletedOtps });
  } catch (err) {
    console.error('Retention cleanup failed:', err);
    res.status(500).json({ error: 'Failed to run retention cleanup.' });
  }
});
