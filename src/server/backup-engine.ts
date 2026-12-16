import fs from 'node:fs/promises';
import path from 'node:path';
import crypto from 'node:crypto';
import { eq } from 'drizzle-orm';
import { db } from '../db/index.ts';
import {
  apiKeys,
  auditLogs,
  automationRuns,
  automations,
  backupSnapshots,
  campaigns,
  contactInquiries,
  contacts,
  deliveryEvents,
  dnsChecks,
  domains,
  emailAccounts,
  inboundMessages,
  invoices,
  messageRecipients,
  messages,
  payments,
  providerConfigs,
  segments,
  senderIdentities,
  smtpCredentials,
  statusIncidents,
  supportTickets,
  suppressions,
  templates,
  usageRecords,
  users,
  webhookEndpoints,
  workspaceMembers,
  workspaces,
} from '../db/schema.ts';
import { decryptBuffer, encryptBuffer, isEncryptionKeyConfigured, sha256Hex } from './crypto.ts';

const BACKUP_DIR = path.resolve(process.cwd(), 'backups');

function resolveSafeBackupPath(filename: string): string {
  const clean = path.basename(filename);
  if (!/^[a-zA-Z0-9._-]+$/.test(clean)) {
    throw new Error('Invalid backup filename.');
  }
  const resolved = path.resolve(BACKUP_DIR, clean);
  if (!resolved.startsWith(BACKUP_DIR + path.sep)) {
    throw new Error('Backup path escapes confined directory.');
  }
  return resolved;
}

export async function createEncryptedSnapshot(actorUserId: string) {
  await fs.mkdir(BACKUP_DIR, { recursive: true });

  const [
    usersRows,
    workspacesRows,
    membersRows,
    domainsRows,
    dnsChecksRows,
    emailAccountsRows,
    senderIdentitiesRows,
    apiKeysRows,
    smtpCredsRows,
    templatesRows,
    messagesRows,
    recipientsRows,
    eventsRows,
    contactsRows,
    segmentsRows,
    campaignsRows,
    automationsRows,
    automationRunsRows,
    inboundRows,
    suppressionsRows,
    usageRows,
    webhooksRows,
    invoicesRows,
    paymentsRows,
    providersRows,
    incidentsRows,
    ticketsRows,
    inquiriesRows,
    auditRows,
  ] = await Promise.all([
    db.select().from(users),
    db.select().from(workspaces),
    db.select().from(workspaceMembers),
    db.select().from(domains),
    db.select().from(dnsChecks),
    db.select().from(emailAccounts),
    db.select().from(senderIdentities),
    db.select().from(apiKeys),
    db.select().from(smtpCredentials),
    db.select().from(templates),
    db.select().from(messages),
    db.select().from(messageRecipients),
    db.select().from(deliveryEvents),
    db.select().from(contacts),
    db.select().from(segments),
    db.select().from(campaigns),
    db.select().from(automations),
    db.select().from(automationRuns),
    db.select().from(inboundMessages),
    db.select().from(suppressions),
    db.select().from(usageRecords),
    db.select().from(webhookEndpoints),
    db.select().from(invoices),
    db.select().from(payments),
    db.select().from(providerConfigs),
    db.select().from(statusIncidents),
    db.select().from(supportTickets),
    db.select().from(contactInquiries),
    db.select().from(auditLogs),
  ]);

  const tables: Record<string, unknown[]> = {
    users: usersRows,
    workspaces: workspacesRows,
    workspace_members: membersRows,
    domains: domainsRows,
    dns_checks: dnsChecksRows,
    email_accounts: emailAccountsRows,
    sender_identities: senderIdentitiesRows,
    api_keys: apiKeysRows,
    smtp_credentials: smtpCredsRows,
    templates: templatesRows,
    messages: messagesRows,
    message_recipients: recipientsRows,
    delivery_events: eventsRows,
    contacts: contactsRows,
    segments: segmentsRows,
    campaigns: campaignsRows,
    automations: automationsRows,
    automation_runs: automationRunsRows,
    inbound_messages: inboundRows,
    suppressions: suppressionsRows,
    usage_records: usageRows,
    webhook_endpoints: webhooksRows,
    invoices: invoicesRows,
    payments: paymentsRows,
    provider_configs: providersRows,
    status_incidents: incidentsRows,
    support_tickets: ticketsRows,
    contact_inquiries: inquiriesRows,
    audit_logs: auditRows,
  };

  const tableCounts: Record<string, number> = {};
  for (const [k, rows] of Object.entries(tables)) {
    tableCounts[k] = rows.length;
  }

  const envelope = {
    schemaVersion: '1.1',
    exportedAt: new Date().toISOString(),
    tableCounts,
    tables,
  };

  const plainJson = Buffer.from(JSON.stringify(envelope), 'utf8');
  const checksumSha256 = sha256Hex(plainJson.toString('utf8'));
  const encrypted = encryptBuffer(plainJson);

  const fileName = `varkyro-snapshot-${Date.now()}-${crypto.randomBytes(4).toString('hex')}.vrkbak`;
  const targetPath = resolveSafeBackupPath(fileName);
  await fs.writeFile(targetPath, encrypted, { mode: 0o600 });

  const configured = isEncryptionKeyConfigured();
  const [record] = await db
    .insert(backupSnapshots)
    .values({
      createdBy: actorUserId,
      kind: 'logical_snapshot',
      status: 'completed',
      encrypted: true,
      keyMode: configured ? 'configured_env' : 'ephemeral_session',
      checksumSha256,
      sizeBytes: encrypted.byteLength,
      tableCounts,
      storageFile: fileName,
      rpoNote: configured
        ? 'Encrypted with configured BACKUP_ENCRYPTION_KEY. Copy off-host to independent object storage for production DR.'
        : 'Encrypted with ephemeral server-memory key. Configure BACKUP_ENCRYPTION_KEY in Secrets so snapshots remain decryptable after restarts.',
    })
    .returning();

  return record!;
}

export async function runRestoreDrill(snapshotId: string) {
  const started = Date.now();
  const [snap] = await db.select().from(backupSnapshots).where(eq(backupSnapshots.id, snapshotId)).limit(1);
  if (!snap || !snap.storageFile) {
    throw new Error('Snapshot not found or has no local archive file.');
  }

  try {
    const filePath = resolveSafeBackupPath(snap.storageFile);
    const raw = await fs.readFile(filePath);
    const decrypted = decryptBuffer(raw);
    const computedChecksum = sha256Hex(decrypted.toString('utf8'));
    if (computedChecksum !== snap.checksumSha256) {
      throw new Error('SHA-256 checksum mismatch between stored archive and catalog record.');
    }
    const parsed = JSON.parse(decrypted.toString('utf8')) as {
      tableCounts?: Record<string, number>;
      tables?: Record<string, unknown[]>;
    };
    if (!parsed.tables || !parsed.tableCounts) {
      throw new Error('Snapshot envelope is missing table payloads.');
    }
    for (const [table, expectedCount] of Object.entries(snap.tableCounts)) {
      const actual = Array.isArray(parsed.tables[table]) ? parsed.tables[table]!.length : -1;
      if (actual !== expectedCount) {
        throw new Error(`Row count mismatch in ${table}: expected ${expectedCount}, observed ${actual}.`);
      }
    }
    const rtoMs = Date.now() - started;
    const isPersistentKey = snap.keyMode === 'configured_env';
    const [updated] = await db
      .update(backupSnapshots)
      .set({
        status: isPersistentKey ? 'verified' : 'verified_ephemeral',
        rtoMs,
        verifiedAt: new Date(),
        rpoNote: isPersistentKey
          ? `Restore drill verified checksum, decryption, JSON structure, and all ${Object.keys(snap.tableCounts).length} table row counts in ${rtoMs} ms. Replicate off-host for production DR.`
          : `In-process restore drill verified checksum and all ${Object.keys(snap.tableCounts).length} table row counts in ${rtoMs} ms, but this snapshot uses an ephemeral session key and will NOT be decryptable after a server restart. Configure BACKUP_ENCRYPTION_KEY in Secrets for durable backups.`,
      })
      .where(eq(backupSnapshots.id, snap.id))
      .returning();
    return updated!;
  } catch (err: unknown) {
    const rtoMs = Date.now() - started;
    const reason = err instanceof Error ? err.message : 'Restore drill failed.';
    const [updated] = await db
      .update(backupSnapshots)
      .set({
        status: 'failed',
        rtoMs,
        rpoNote: `Restore drill failed: ${reason}`,
      })
      .where(eq(backupSnapshots.id, snap.id))
      .returning();
    return updated!;
  }
}
