import {
  boolean,
  index,
  integer,
  jsonb,
  pgTable,
  text,
  timestamp,
  uniqueIndex,
  uuid,
} from 'drizzle-orm/pg-core';

export const users = pgTable('users', {
  id: uuid('id').defaultRandom().primaryKey(),
  uid: text('uid').notNull().unique(),
  email: text('email').notNull(),
  fullName: text('full_name'),
  passwordHash: text('password_hash'),
  status: text('status').notNull().default('active'),
  isPlatformAdmin: boolean('is_platform_admin').notNull().default(false),
  mfaEnabled: boolean('mfa_enabled').notNull().default(false),
  mfaSecretEnc: text('mfa_secret_enc'),
  mfaRecoveryHashes: jsonb('mfa_recovery_hashes').$type<string[]>().default([]),
  notificationPrefs: jsonb('notification_prefs')
    .$type<{ securityAlerts: boolean; bounceAlerts: boolean; billingNotices: boolean }>()
    .default({ securityAlerts: true, bounceAlerts: true, billingNotices: true }),
  lastLoginAt: timestamp('last_login_at').defaultNow(),
  createdAt: timestamp('created_at').defaultNow().notNull(),
});

export const userSessions = pgTable(
  'user_sessions',
  {
    id: uuid('id').defaultRandom().primaryKey(),
    userId: uuid('user_id')
      .notNull()
      .references(() => users.id, { onDelete: 'cascade' }),
    label: text('label').notNull().default('Web session'),
    tokenHash: text('token_hash'),
    expiresAt: timestamp('expires_at'),
    ipHash: text('ip_hash'),
    userAgent: text('user_agent'),
    revokedAt: timestamp('revoked_at'),
    lastSeenAt: timestamp('last_seen_at').defaultNow().notNull(),
    createdAt: timestamp('created_at').defaultNow().notNull(),
  },
  (t) => [
    index('user_sessions_user_idx').on(t.userId, t.createdAt),
    uniqueIndex('user_sessions_token_hash_uidx').on(t.tokenHash),
  ],
);

export const workspaces = pgTable('workspaces', {
  id: uuid('id').defaultRandom().primaryKey(),
  ownerId: uuid('owner_id')
    .notNull()
    .references(() => users.id, { onDelete: 'cascade' }),
  name: text('name').notNull(),
  slug: text('slug').notNull().unique(),
  planId: text('plan_id').notNull().default('free'),
  billingCurrency: text('billing_currency').notNull().default('INR'),
  region: text('region').notNull().default('ap-south-1'),
  status: text('status').notNull().default('active'),
  monthlyQuota: integer('monthly_quota').notNull().default(1000),
  overagePolicy: text('overage_policy').notNull().default('reject'),
  sandboxEnabled: boolean('sandbox_enabled').notNull().default(true),
  retentionDays: integer('retention_days').notNull().default(30),
  createdAt: timestamp('created_at').defaultNow().notNull(),
});

export const workspaceMembers = pgTable(
  'workspace_members',
  {
    id: uuid('id').defaultRandom().primaryKey(),
    workspaceId: uuid('workspace_id')
      .notNull()
      .references(() => workspaces.id, { onDelete: 'cascade' }),
    userId: uuid('user_id').references(() => users.id, { onDelete: 'cascade' }),
    email: text('email').notNull(),
    role: text('role').notNull().default('Developer'),
    invitedBy: uuid('invited_by').references(() => users.id, { onDelete: 'set null' }),
    status: text('status').notNull().default('active'),
    createdAt: timestamp('created_at').defaultNow().notNull(),
  },
  (t) => [
    uniqueIndex('workspace_members_ws_email_uidx').on(t.workspaceId, t.email),
    index('workspace_members_ws_idx').on(t.workspaceId, t.createdAt),
  ],
);

export const domains = pgTable(
  'domains',
  {
    id: uuid('id').defaultRandom().primaryKey(),
    workspaceId: uuid('workspace_id')
      .notNull()
      .references(() => workspaces.id, { onDelete: 'cascade' }),
    domain: text('domain').notNull(),
    purpose: text('purpose').notNull().default('both'),
    region: text('region').notNull().default('ap-south-1'),
    status: text('status').notNull().default('pending'),
    ownershipToken: text('ownership_token').notNull(),
    dkimSelector: text('dkim_selector').notNull(),
    dkimPublicKey: text('dkim_public_key').notNull(),
    dkimPrivateKeyEnc: text('dkim_private_key_enc'),
    spfExpected: text('spf_expected').notNull(),
    dmarcExpected: text('dmarc_expected').notNull(),
    mxExpected: text('mx_expected').notNull(),
    ownershipStatus: text('ownership_status').notNull().default('pending'),
    dkimStatus: text('dkim_status').notNull().default('pending'),
    spfStatus: text('spf_status').notNull().default('pending'),
    dmarcStatus: text('dmarc_status').notNull().default('pending'),
    mxStatus: text('mx_status').notNull().default('pending'),
    lastCheckedAt: timestamp('last_checked_at'),
    verifiedAt: timestamp('verified_at'),
    createdAt: timestamp('created_at').defaultNow().notNull(),
  },
  (t) => [
    uniqueIndex('domains_ws_domain_uidx').on(t.workspaceId, t.domain),
    index('domains_ws_idx').on(t.workspaceId, t.createdAt),
  ],
);

export const dnsChecks = pgTable(
  'dns_checks',
  {
    id: uuid('id').defaultRandom().primaryKey(),
    domainId: uuid('domain_id')
      .notNull()
      .references(() => domains.id, { onDelete: 'cascade' }),
    workspaceId: uuid('workspace_id')
      .notNull()
      .references(() => workspaces.id, { onDelete: 'cascade' }),
    recordType: text('record_type').notNull(),
    host: text('host').notNull(),
    expectedValue: text('expected_value').notNull(),
    observedValue: text('observed_value'),
    resolver: text('resolver').notNull(),
    result: text('result').notNull(),
    diagnostic: text('diagnostic'),
    durationMs: integer('duration_ms'),
    checkedAt: timestamp('checked_at').defaultNow().notNull(),
  },
  (t) => [index('dns_checks_domain_idx').on(t.domainId, t.checkedAt)],
);

export const apiKeys = pgTable(
  'api_keys',
  {
    id: uuid('id').defaultRandom().primaryKey(),
    workspaceId: uuid('workspace_id')
      .notNull()
      .references(() => workspaces.id, { onDelete: 'cascade' }),
    createdBy: uuid('created_by').references(() => users.id, { onDelete: 'set null' }),
    name: text('name').notNull(),
    environment: text('environment').notNull().default('test'),
    prefix: text('prefix').notNull(),
    hashedSecret: text('hashed_secret').notNull().unique(),
    scopes: jsonb('scopes').$type<string[]>().notNull(),
    lastUsedAt: timestamp('last_used_at'),
    revokedAt: timestamp('revoked_at'),
    createdAt: timestamp('created_at').defaultNow().notNull(),
  },
  (t) => [index('api_keys_ws_idx').on(t.workspaceId, t.createdAt)],
);

export const smtpCredentials = pgTable(
  'smtp_credentials',
  {
    id: uuid('id').defaultRandom().primaryKey(),
    workspaceId: uuid('workspace_id')
      .notNull()
      .references(() => workspaces.id, { onDelete: 'cascade' }),
    createdBy: uuid('created_by').references(() => users.id, { onDelete: 'set null' }),
    label: text('label').notNull(),
    username: text('username').notNull().unique(),
    hashedPassword: text('hashed_password').notNull(),
    environment: text('environment').notNull().default('test'),
    rateLimitPerMin: integer('rate_limit_per_min').notNull().default(60),
    status: text('status').notNull().default('active'),
    lastUsedAt: timestamp('last_used_at'),
    revokedAt: timestamp('revoked_at'),
    createdAt: timestamp('created_at').defaultNow().notNull(),
  },
  (t) => [index('smtp_creds_ws_idx').on(t.workspaceId, t.createdAt)],
);

export const templates = pgTable(
  'templates',
  {
    id: uuid('id').defaultRandom().primaryKey(),
    workspaceId: uuid('workspace_id')
      .notNull()
      .references(() => workspaces.id, { onDelete: 'cascade' }),
    createdBy: uuid('created_by').references(() => users.id, { onDelete: 'set null' }),
    name: text('name').notNull(),
    slug: text('slug').notNull(),
    subject: text('subject').notNull(),
    htmlBody: text('html_body').notNull(),
    textBody: text('text_body'),
    variables: jsonb('variables').$type<string[]>().notNull().default([]),
    version: integer('version').notNull().default(1),
    status: text('status').notNull().default('draft'),
    updatedAt: timestamp('updated_at').defaultNow().notNull(),
    createdAt: timestamp('created_at').defaultNow().notNull(),
  },
  (t) => [
    uniqueIndex('templates_ws_slug_uidx').on(t.workspaceId, t.slug),
    index('templates_ws_idx').on(t.workspaceId, t.createdAt),
  ],
);

export const messages = pgTable(
  'messages',
  {
    id: uuid('id').defaultRandom().primaryKey(),
    workspaceId: uuid('workspace_id')
      .notNull()
      .references(() => workspaces.id, { onDelete: 'cascade' }),
    domainId: uuid('domain_id').references(() => domains.id, { onDelete: 'set null' }),
    templateId: uuid('template_id').references(() => templates.id, { onDelete: 'set null' }),
    campaignId: uuid('campaign_id'),
    environment: text('environment').notNull().default('test'),
    fromAddress: text('from_address').notNull(),
    replyTo: text('reply_to'),
    subject: text('subject').notNull(),
    htmlBody: text('html_body'),
    textBody: text('text_body'),
    headers: jsonb('headers').$type<Record<string, string>>(),
    tags: jsonb('tags').$type<Record<string, string>>(),
    status: text('status').notNull().default('accepted_by_api'),
    recipientCount: integer('recipient_count').notNull().default(1),
    providerName: text('provider_name'),
    providerMessageId: text('provider_message_id'),
    providerRequestId: text('provider_request_id'),
    idempotencyKey: text('idempotency_key'),
    scheduledFor: timestamp('scheduled_for'),
    safeErrorCode: text('safe_error_code'),
    safeErrorMessage: text('safe_error_message'),
    createdAt: timestamp('created_at').defaultNow().notNull(),
    updatedAt: timestamp('updated_at').defaultNow().notNull(),
  },
  (t) => [
    index('messages_ws_created_idx').on(t.workspaceId, t.createdAt),
    uniqueIndex('messages_ws_idem_uidx').on(t.workspaceId, t.idempotencyKey),
  ],
);

export const messageRecipients = pgTable(
  'message_recipients',
  {
    id: uuid('id').defaultRandom().primaryKey(),
    messageId: uuid('message_id')
      .notNull()
      .references(() => messages.id, { onDelete: 'cascade' }),
    workspaceId: uuid('workspace_id')
      .notNull()
      .references(() => workspaces.id, { onDelete: 'cascade' }),
    recipient: text('recipient').notNull(),
    recipientType: text('recipient_type').notNull().default('to'),
    state: text('state').notNull().default('queued'),
    safeErrorCode: text('safe_error_code'),
    providerEventId: text('provider_event_id'),
    updatedAt: timestamp('updated_at').defaultNow().notNull(),
    createdAt: timestamp('created_at').defaultNow().notNull(),
  },
  (t) => [
    index('msg_recipients_msg_idx').on(t.messageId),
    index('msg_recipients_ws_idx').on(t.workspaceId, t.createdAt),
  ],
);

export const deliveryEvents = pgTable(
  'delivery_events',
  {
    id: uuid('id').defaultRandom().primaryKey(),
    workspaceId: uuid('workspace_id')
      .notNull()
      .references(() => workspaces.id, { onDelete: 'cascade' }),
    messageId: uuid('message_id').references(() => messages.id, { onDelete: 'cascade' }),
    recipient: text('recipient'),
    eventType: text('event_type').notNull(),
    source: text('source').notNull(),
    providerEventId: text('provider_event_id'),
    diagnostic: text('diagnostic'),
    metadata: jsonb('metadata').$type<Record<string, unknown>>(),
    occurredAt: timestamp('occurred_at').defaultNow().notNull(),
  },
  (t) => [
    index('delivery_events_ws_idx').on(t.workspaceId, t.occurredAt),
    index('delivery_events_msg_idx').on(t.messageId, t.occurredAt),
    uniqueIndex('delivery_events_provider_uidx').on(t.source, t.providerEventId),
  ],
);

export const queueJobs = pgTable(
  'queue_jobs',
  {
    id: uuid('id').defaultRandom().primaryKey(),
    workspaceId: uuid('workspace_id').references(() => workspaces.id, { onDelete: 'cascade' }),
    jobType: text('job_type').notNull(),
    payloadRef: text('payload_ref').notNull(),
    payload: jsonb('payload').$type<Record<string, unknown>>().notNull(),
    status: text('status').notNull().default('pending'),
    attempts: integer('attempts').notNull().default(0),
    maxAttempts: integer('max_attempts').notNull().default(5),
    runAt: timestamp('run_at').defaultNow().notNull(),
    leaseUntil: timestamp('lease_until'),
    leasedBy: text('leased_by'),
    lastError: text('last_error'),
    createdAt: timestamp('created_at').defaultNow().notNull(),
    updatedAt: timestamp('updated_at').defaultNow().notNull(),
  },
  (t) => [
    index('queue_jobs_status_run_idx').on(t.status, t.runAt),
    index('queue_jobs_ws_idx').on(t.workspaceId, t.createdAt),
  ],
);

export const webhookEndpoints = pgTable(
  'webhook_endpoints',
  {
    id: uuid('id').defaultRandom().primaryKey(),
    workspaceId: uuid('workspace_id')
      .notNull()
      .references(() => workspaces.id, { onDelete: 'cascade' }),
    url: text('url').notNull(),
    description: text('description'),
    signingSecretEnc: text('signing_secret_enc').notNull(),
    secretPrefix: text('secret_prefix').notNull(),
    enabled: boolean('enabled').notNull().default(true),
    eventFilters: jsonb('event_filters').$type<string[]>().notNull(),
    createdAt: timestamp('created_at').defaultNow().notNull(),
  },
  (t) => [index('webhook_endpoints_ws_idx').on(t.workspaceId, t.createdAt)],
);

export const webhookAttempts = pgTable(
  'webhook_attempts',
  {
    id: uuid('id').defaultRandom().primaryKey(),
    workspaceId: uuid('workspace_id')
      .notNull()
      .references(() => workspaces.id, { onDelete: 'cascade' }),
    endpointId: uuid('endpoint_id')
      .notNull()
      .references(() => webhookEndpoints.id, { onDelete: 'cascade' }),
    eventId: uuid('event_id'),
    eventType: text('event_type').notNull(),
    attempt: integer('attempt').notNull().default(1),
    responseCode: integer('response_code'),
    latencyMs: integer('latency_ms'),
    status: text('status').notNull().default('pending'),
    errorMessage: text('error_message'),
    nextRetryAt: timestamp('next_retry_at'),
    payloadPreview: jsonb('payload_preview').$type<Record<string, unknown>>(),
    createdAt: timestamp('created_at').defaultNow().notNull(),
  },
  (t) => [index('webhook_attempts_ws_idx').on(t.workspaceId, t.createdAt)],
);

export const contacts = pgTable(
  'contacts',
  {
    id: uuid('id').defaultRandom().primaryKey(),
    workspaceId: uuid('workspace_id')
      .notNull()
      .references(() => workspaces.id, { onDelete: 'cascade' }),
    email: text('email').notNull(),
    firstName: text('first_name'),
    lastName: text('last_name'),
    attributes: jsonb('attributes').$type<Record<string, string>>().default({}),
    tags: jsonb('tags').$type<string[]>().default([]),
    consentStatus: text('consent_status').notNull().default('unknown'),
    consentSource: text('consent_source'),
    consentAt: timestamp('consent_at'),
    unsubscribedAt: timestamp('unsubscribed_at'),
    unsubscribeToken: text('unsubscribe_token').notNull().unique(),
    createdAt: timestamp('created_at').defaultNow().notNull(),
  },
  (t) => [
    uniqueIndex('contacts_ws_email_uidx').on(t.workspaceId, t.email),
    index('contacts_ws_idx').on(t.workspaceId, t.createdAt),
  ],
);

export const segments = pgTable(
  'segments',
  {
    id: uuid('id').defaultRandom().primaryKey(),
    workspaceId: uuid('workspace_id')
      .notNull()
      .references(() => workspaces.id, { onDelete: 'cascade' }),
    name: text('name').notNull(),
    description: text('description'),
    kind: text('kind').notNull().default('dynamic'),
    rules: jsonb('rules')
      .$type<{ consentStatus?: string; tag?: string; emailContains?: string }>()
      .notNull(),
    createdAt: timestamp('created_at').defaultNow().notNull(),
  },
  (t) => [index('segments_ws_idx').on(t.workspaceId, t.createdAt)],
);

export const campaigns = pgTable(
  'campaigns',
  {
    id: uuid('id').defaultRandom().primaryKey(),
    workspaceId: uuid('workspace_id')
      .notNull()
      .references(() => workspaces.id, { onDelete: 'cascade' }),
    createdBy: uuid('created_by').references(() => users.id, { onDelete: 'set null' }),
    name: text('name').notNull(),
    domainId: uuid('domain_id').references(() => domains.id, { onDelete: 'set null' }),
    templateId: uuid('template_id').references(() => templates.id, { onDelete: 'set null' }),
    segmentId: uuid('segment_id').references(() => segments.id, { onDelete: 'set null' }),
    environment: text('environment').notNull().default('test'),
    fromAddress: text('from_address').notNull(),
    subject: text('subject').notNull(),
    htmlBody: text('html_body').notNull(),
    textBody: text('text_body'),
    status: text('status').notNull().default('draft'),
    scheduledFor: timestamp('scheduled_for'),
    totalTargeted: integer('total_targeted').notNull().default(0),
    totalQueued: integer('total_queued').notNull().default(0),
    totalSkippedSuppressed: integer('total_skipped_suppressed').notNull().default(0),
    startedAt: timestamp('started_at'),
    completedAt: timestamp('completed_at'),
    createdAt: timestamp('created_at').defaultNow().notNull(),
  },
  (t) => [index('campaigns_ws_idx').on(t.workspaceId, t.createdAt)],
);

export interface AutomationStep {
  id: string;
  type: 'send_template' | 'send_email' | 'delay' | 'condition' | 'webhook';
  label: string;
  config: Record<string, string>;
}

export const automations = pgTable(
  'automations',
  {
    id: uuid('id').defaultRandom().primaryKey(),
    workspaceId: uuid('workspace_id')
      .notNull()
      .references(() => workspaces.id, { onDelete: 'cascade' }),
    createdBy: uuid('created_by').references(() => users.id, { onDelete: 'set null' }),
    name: text('name').notNull(),
    description: text('description'),
    triggerType: text('trigger_type').notNull(),
    triggerConfig: jsonb('trigger_config').$type<Record<string, string>>().notNull().default({}),
    steps: jsonb('steps').$type<AutomationStep[]>().notNull().default([]),
    status: text('status').notNull().default('paused'),
    totalRuns: integer('total_runs').notNull().default(0),
    lastRunAt: timestamp('last_run_at'),
    createdAt: timestamp('created_at').defaultNow().notNull(),
  },
  (t) => [index('automations_ws_idx').on(t.workspaceId, t.createdAt)],
);

export const automationRuns = pgTable(
  'automation_runs',
  {
    id: uuid('id').defaultRandom().primaryKey(),
    workspaceId: uuid('workspace_id')
      .notNull()
      .references(() => workspaces.id, { onDelete: 'cascade' }),
    automationId: uuid('automation_id')
      .notNull()
      .references(() => automations.id, { onDelete: 'cascade' }),
    triggerPayload: jsonb('trigger_payload').$type<Record<string, unknown>>(),
    status: text('status').notNull().default('running'),
    stepLogs: jsonb('step_logs')
      .$type<Array<{ stepId: string; type: string; status: string; detail: string; at: string }>>()
      .notNull()
      .default([]),
    startedAt: timestamp('started_at').defaultNow().notNull(),
    completedAt: timestamp('completed_at'),
  },
  (t) => [index('automation_runs_ws_idx').on(t.workspaceId, t.startedAt)],
);

export const inboundMessages = pgTable(
  'inbound_messages',
  {
    id: uuid('id').defaultRandom().primaryKey(),
    workspaceId: uuid('workspace_id')
      .notNull()
      .references(() => workspaces.id, { onDelete: 'cascade' }),
    domainId: uuid('domain_id').references(() => domains.id, { onDelete: 'set null' }),
    fromAddress: text('from_address').notNull(),
    toAddress: text('to_address').notNull(),
    subject: text('subject'),
    textBody: text('text_body'),
    htmlBody: text('html_body'),
    headers: jsonb('headers').$type<Record<string, string>>(),
    attachments: jsonb('attachments')
      .$type<Array<{ filename: string; contentType: string; sizeBytes: number }>>()
      .default([]),
    spamVerdict: text('spam_verdict').notNull().default('unverified'),
    sizeBytes: integer('size_bytes').notNull().default(0),
    threadId: text('thread_id'),
    isRead: boolean('is_read').notNull().default(false),
    receivedAt: timestamp('received_at').defaultNow().notNull(),
  },
  (t) => [index('inbound_messages_ws_idx').on(t.workspaceId, t.receivedAt)],
);

export const suppressions = pgTable(
  'suppressions',
  {
    id: uuid('id').defaultRandom().primaryKey(),
    workspaceId: uuid('workspace_id').references(() => workspaces.id, { onDelete: 'cascade' }),
    scope: text('scope').notNull().default('workspace'),
    email: text('email').notNull(),
    emailHash: text('email_hash').notNull(),
    reason: text('reason').notNull(),
    source: text('source').notNull(),
    createdAt: timestamp('created_at').defaultNow().notNull(),
  },
  (t) => [
    index('suppressions_ws_email_idx').on(t.workspaceId, t.emailHash),
    index('suppressions_global_idx').on(t.scope, t.emailHash),
  ],
);

export const otpCodes = pgTable(
  'otp_codes',
  {
    id: uuid('id').defaultRandom().primaryKey(),
    workspaceId: uuid('workspace_id')
      .notNull()
      .references(() => workspaces.id, { onDelete: 'cascade' }),
    recipient: text('recipient').notNull(),
    purpose: text('purpose').notNull().default('verification'),
    codeHash: text('code_hash').notNull(),
    attempts: integer('attempts').notNull().default(0),
    maxAttempts: integer('max_attempts').notNull().default(5),
    expiresAt: timestamp('expires_at').notNull(),
    consumedAt: timestamp('consumed_at'),
    messageId: uuid('message_id'),
    createdAt: timestamp('created_at').defaultNow().notNull(),
  },
  (t) => [index('otp_codes_ws_recip_idx').on(t.workspaceId, t.recipient, t.createdAt)],
);

export const usageRecords = pgTable(
  'usage_records',
  {
    id: uuid('id').defaultRandom().primaryKey(),
    workspaceId: uuid('workspace_id')
      .notNull()
      .references(() => workspaces.id, { onDelete: 'cascade' }),
    metric: text('metric').notNull(),
    quantity: integer('quantity').notNull().default(1),
    environment: text('environment').notNull().default('test'),
    period: text('period').notNull(),
    idempotencyKey: text('idempotency_key'),
    source: text('source').notNull(),
    createdAt: timestamp('created_at').defaultNow().notNull(),
  },
  (t) => [
    index('usage_records_ws_period_idx').on(t.workspaceId, t.period, t.metric),
    uniqueIndex('usage_records_ws_idem_uidx').on(t.workspaceId, t.idempotencyKey),
  ],
);

export const invoices = pgTable(
  'invoices',
  {
    id: uuid('id').defaultRandom().primaryKey(),
    workspaceId: uuid('workspace_id')
      .notNull()
      .references(() => workspaces.id, { onDelete: 'cascade' }),
    provider: text('provider').notNull(),
    providerInvoiceId: text('provider_invoice_id'),
    planId: text('plan_id').notNull(),
    amountMinor: integer('amount_minor').notNull(),
    taxMinor: integer('tax_minor').notNull().default(0),
    currency: text('currency').notNull().default('INR'),
    status: text('status').notNull().default('awaiting_provider'),
    periodStart: timestamp('period_start').notNull(),
    periodEnd: timestamp('period_end').notNull(),
    createdAt: timestamp('created_at').defaultNow().notNull(),
  },
  (t) => [index('invoices_ws_idx').on(t.workspaceId, t.createdAt)],
);

export const payments = pgTable(
  'payments',
  {
    id: uuid('id').defaultRandom().primaryKey(),
    workspaceId: uuid('workspace_id')
      .notNull()
      .references(() => workspaces.id, { onDelete: 'cascade' }),
    invoiceId: uuid('invoice_id').references(() => invoices.id, { onDelete: 'set null' }),
    provider: text('provider').notNull(),
    providerPaymentId: text('provider_payment_id'),
    amountMinor: integer('amount_minor').notNull(),
    currency: text('currency').notNull().default('INR'),
    status: text('status').notNull().default('awaiting_provider'),
    verifiedAt: timestamp('verified_at'),
    createdAt: timestamp('created_at').defaultNow().notNull(),
  },
  (t) => [index('payments_ws_idx').on(t.workspaceId, t.createdAt)],
);

export const auditLogs = pgTable(
  'audit_logs',
  {
    id: uuid('id').defaultRandom().primaryKey(),
    workspaceId: uuid('workspace_id').references(() => workspaces.id, { onDelete: 'set null' }),
    actorUserId: uuid('actor_user_id').references(() => users.id, { onDelete: 'set null' }),
    actorEmail: text('actor_email'),
    actorType: text('actor_type').notNull().default('user'),
    action: text('action').notNull(),
    resource: text('resource').notNull(),
    resourceId: text('resource_id'),
    reason: text('reason'),
    metadata: jsonb('metadata').$type<Record<string, unknown>>(),
    ipHash: text('ip_hash'),
    createdAt: timestamp('created_at').defaultNow().notNull(),
  },
  (t) => [index('audit_logs_ws_idx').on(t.workspaceId, t.createdAt)],
);

export const backupSnapshots = pgTable('backup_snapshots', {
  id: uuid('id').defaultRandom().primaryKey(),
  createdBy: uuid('created_by').references(() => users.id, { onDelete: 'set null' }),
  kind: text('kind').notNull().default('logical_snapshot'),
  status: text('status').notNull().default('completed'),
  encrypted: boolean('encrypted').notNull().default(true),
  keyMode: text('key_mode').notNull().default('ephemeral_session'),
  checksumSha256: text('checksum_sha256').notNull(),
  sizeBytes: integer('size_bytes').notNull(),
  tableCounts: jsonb('table_counts').$type<Record<string, number>>().notNull(),
  rpoNote: text('rpo_note'),
  rtoMs: integer('rto_ms'),
  storageFile: text('storage_file'),
  verifiedAt: timestamp('verified_at'),
  createdAt: timestamp('created_at').defaultNow().notNull(),
});

export const statusIncidents = pgTable('status_incidents', {
  id: uuid('id').defaultRandom().primaryKey(),
  title: text('title').notNull(),
  component: text('component').notNull(),
  severity: text('severity').notNull().default('degraded'),
  status: text('status').notNull().default('investigating'),
  message: text('message').notNull(),
  createdBy: uuid('created_by').references(() => users.id, { onDelete: 'set null' }),
  resolvedAt: timestamp('resolved_at'),
  createdAt: timestamp('created_at').defaultNow().notNull(),
});

export const supportTickets = pgTable(
  'support_tickets',
  {
    id: uuid('id').defaultRandom().primaryKey(),
    workspaceId: uuid('workspace_id')
      .notNull()
      .references(() => workspaces.id, { onDelete: 'cascade' }),
    userId: uuid('user_id').references(() => users.id, { onDelete: 'set null' }),
    subject: text('subject').notNull(),
    category: text('category').notNull().default('general'),
    priority: text('priority').notNull().default('normal'),
    status: text('status').notNull().default('open'),
    body: text('body').notNull(),
    adminNote: text('admin_note'),
    createdAt: timestamp('created_at').defaultNow().notNull(),
    updatedAt: timestamp('updated_at').defaultNow().notNull(),
  },
  (t) => [index('support_tickets_ws_idx').on(t.workspaceId, t.createdAt)],
);

export const providerConfigs = pgTable('provider_configs', {
  id: uuid('id').defaultRandom().primaryKey(),
  providerKey: text('provider_key').notNull().unique(),
  displayName: text('display_name').notNull(),
  enabled: boolean('enabled').notNull().default(true),
  emergencyDisabled: boolean('emergency_disabled').notNull().default(false),
  priority: integer('priority').notNull().default(10),
  regions: jsonb('regions').$type<string[]>().notNull().default(['ap-south-1']),
  notes: text('notes'),
  updatedAt: timestamp('updated_at').defaultNow().notNull(),
});

export const contactInquiries = pgTable('contact_inquiries', {
  id: uuid('id').defaultRandom().primaryKey(),
  name: text('name').notNull(),
  email: text('email').notNull(),
  company: text('company'),
  topic: text('topic').notNull().default('general'),
  message: text('message').notNull(),
  status: text('status').notNull().default('new'),
  createdAt: timestamp('created_at').defaultNow().notNull(),
});

export const rateLimitBuckets = pgTable(
  'rate_limit_buckets',
  {
    key: text('key').primaryKey(),
    count: integer('count').notNull().default(1),
    resetAt: timestamp('reset_at').notNull(),
  },
  (t) => [index('rate_limit_buckets_reset_idx').on(t.resetAt)],
);

export const emailAccounts = pgTable(
  'email_accounts',
  {
    id: uuid('id').defaultRandom().primaryKey(),
    workspaceId: uuid('workspace_id')
      .notNull()
      .references(() => workspaces.id, { onDelete: 'cascade' }),
    userId: uuid('user_id').references(() => users.id, { onDelete: 'set null' }),
    domainId: uuid('domain_id').references(() => domains.id, { onDelete: 'set null' }),
    address: text('address').notNull(),
    displayName: text('display_name'),
    accountType: text('account_type').notNull().default('mailbox'), // mailbox | alias | system
    status: text('status').notNull().default('active'), // active | suspended | deleted
    quotaMb: integer('quota_mb').notNull().default(250),
    usedBytes: integer('used_bytes').notNull().default(0),
    createdAt: timestamp('created_at').defaultNow().notNull(),
    updatedAt: timestamp('updated_at').defaultNow().notNull(),
  },
  (t) => [
    uniqueIndex('email_accounts_ws_addr_uidx').on(t.workspaceId, t.address),
    index('email_accounts_ws_idx').on(t.workspaceId, t.status),
  ],
);

export const senderIdentities = pgTable(
  'sender_identities',
  {
    id: uuid('id').defaultRandom().primaryKey(),
    workspaceId: uuid('workspace_id')
      .notNull()
      .references(() => workspaces.id, { onDelete: 'cascade' }),
    domainId: uuid('domain_id').references(() => domains.id, { onDelete: 'set null' }),
    email: text('email').notNull(),
    displayName: text('display_name').notNull(),
    replyTo: text('reply_to'),
    isDefault: boolean('is_default').notNull().default(false),
    status: text('status').notNull().default('pending'), // pending | verified | disabled
    createdAt: timestamp('created_at').defaultNow().notNull(),
    updatedAt: timestamp('updated_at').defaultNow().notNull(),
  },
  (t) => [
    uniqueIndex('sender_identities_ws_email_uidx').on(t.workspaceId, t.email),
    index('sender_identities_ws_idx').on(t.workspaceId, t.status),
  ],
);

export const syncEvents = pgTable(
  'sync_events',
  {
    id: uuid('id').defaultRandom().primaryKey(),
    workspaceId: uuid('workspace_id').references(() => workspaces.id, { onDelete: 'set null' }),
    idempotencyKey: text('idempotency_key').notNull().unique(),
    targetStore: text('target_store').notNull(), // firestore_engine | supabase_postgres
    entityType: text('entity_type').notNull(),
    entityId: text('entity_id').notNull(),
    operation: text('operation').notNull().default('upsert'), // upsert | delete
    payload: jsonb('payload').$type<Record<string, unknown>>().notNull().default({}),
    status: text('status').notNull().default('pending'), // pending | synced | retry_scheduled | dead_letter
    attempts: integer('attempts').notNull().default(0),
    maxAttempts: integer('max_attempts').notNull().default(5),
    lastError: text('last_error'),
    nextAttemptAt: timestamp('next_attempt_at').defaultNow().notNull(),
    syncedAt: timestamp('synced_at'),
    createdAt: timestamp('created_at').defaultNow().notNull(),
  },
  (t) => [index('sync_events_status_next_idx').on(t.status, t.nextAttemptAt)],
);

export const reconciliationRuns = pgTable(
  'reconciliation_runs',
  {
    id: uuid('id').defaultRandom().primaryKey(),
    triggeredBy: uuid('triggered_by').references(() => users.id, { onDelete: 'set null' }),
    mode: text('mode').notNull().default('live'), // dry_run | live
    status: text('status').notNull().default('completed'), // completed | partial | failed | awaiting_credentials
    eventsProcessed: integer('events_processed').notNull().default(0),
    eventsSynced: integer('events_synced').notNull().default(0),
    eventsFailed: integer('events_failed').notNull().default(0),
    driftCount: integer('drift_count').notNull().default(0),
    summary: jsonb('summary').$type<Record<string, unknown>>().notNull().default({}),
    durationMs: integer('duration_ms').notNull().default(0),
    createdAt: timestamp('created_at').defaultNow().notNull(),
  },
  (t) => [index('reconciliation_runs_created_idx').on(t.createdAt)],
);
