import { getDatabaseProviderInfo, type DatabaseEnv } from '../db/config.ts';

export type StoreKind = 'supabase_postgres' | 'firestore_engine' | 'cloudsql_postgres' | 'postgres';
export type TargetStoreKind = 'supabase_postgres' | 'firestore_engine';

export interface DataOwnershipRule {
  category: string;
  label: string;
  domain: 'customer_account' | 'email_engine';
  /** Exactly one authoritative writable store in the target dual-store architecture. */
  targetWritableOwner: TargetStoreKind;
  entities: string[];
  syncDirection: 'customer_to_engine' | 'engine_to_customer' | 'none';
  deletionPropagation: boolean;
  rationale: string;
}

/**
 * Single-Source-of-Truth ownership registry.
 * Every category maps to exactly ONE target writable owner to prevent dual-write split-brain.
 * When external Supabase or Firebase Engine credentials are not yet configured,
 * the active PostgreSQL database acts as the sole runtime writable store.
 */
export const DATA_OWNERSHIP_REGISTRY: DataOwnershipRule[] = [
  {
    category: 'users_and_profiles',
    label: 'Users, Profiles & Sessions',
    domain: 'customer_account',
    targetWritableOwner: 'supabase_postgres',
    entities: ['users', 'user_sessions'],
    syncDirection: 'customer_to_engine',
    deletionPropagation: true,
    rationale: 'Relational identity, RBAC ownership, and auth-linked profiles require ACID transactions and RLS.',
  },
  {
    category: 'workspaces_and_rbac',
    label: 'Workspaces & Team RBAC',
    domain: 'customer_account',
    targetWritableOwner: 'supabase_postgres',
    entities: ['workspaces', 'workspace_members'],
    syncDirection: 'customer_to_engine',
    deletionPropagation: true,
    rationale: 'Tenant isolation boundaries and role memberships require strict foreign-key integrity.',
  },
  {
    category: 'email_accounts_and_senders',
    label: 'Email Accounts & Sender Identities',
    domain: 'customer_account',
    targetWritableOwner: 'supabase_postgres',
    entities: ['email_accounts', 'sender_identities'],
    syncDirection: 'customer_to_engine',
    deletionPropagation: true,
    rationale: 'Mailbox/sender registration is tied to workspace ownership and domain verification status.',
  },
  {
    category: 'domains_and_dns',
    label: 'Domains & DNS Verification',
    domain: 'customer_account',
    targetWritableOwner: 'supabase_postgres',
    entities: ['domains', 'dns_checks'],
    syncDirection: 'customer_to_engine',
    deletionPropagation: true,
    rationale: 'DNS verification states gate live sending and require encrypted DKIM key references.',
  },
  {
    category: 'plans_billing_payments',
    label: 'Plans, Subscriptions, Invoices & Payments',
    domain: 'customer_account',
    targetWritableOwner: 'supabase_postgres',
    entities: ['plans', 'subscriptions', 'invoices', 'payments', 'usage_records'],
    syncDirection: 'none',
    deletionPropagation: false,
    rationale: 'Financial ledgers and idempotent billing records must live exclusively in ACID PostgreSQL.',
  },
  {
    category: 'api_keys_and_smtp_creds',
    label: 'API Keys & SMTP Credentials',
    domain: 'customer_account',
    targetWritableOwner: 'supabase_postgres',
    entities: ['api_keys', 'smtp_credentials'],
    syncDirection: 'customer_to_engine',
    deletionPropagation: true,
    rationale: 'Hashed credentials and atomic key rotation require strong relational consistency.',
  },
  {
    category: 'audit_and_compliance',
    label: 'Audit Logs, Support & Backups',
    domain: 'customer_account',
    targetWritableOwner: 'supabase_postgres',
    entities: ['audit_logs', 'support_tickets', 'backup_snapshots', 'contact_inquiries', 'status_incidents'],
    syncDirection: 'none',
    deletionPropagation: false,
    rationale: 'Append-only compliance records and restore-drill manifests belong in durable SQL.',
  },
  {
    category: 'outbound_messages',
    label: 'Outbound Messages & Recipients',
    domain: 'email_engine',
    targetWritableOwner: 'firestore_engine',
    entities: ['messages', 'message_recipients'],
    syncDirection: 'engine_to_customer',
    deletionPropagation: true,
    rationale: 'High-throughput transactional message payloads and per-recipient state transitions.',
  },
  {
    category: 'queue_jobs_and_outbox',
    label: 'Durable Queue, Retries & Sync Outbox',
    domain: 'email_engine',
    targetWritableOwner: 'firestore_engine',
    entities: ['queue_jobs', 'sync_events', 'reconciliation_runs'],
    syncDirection: 'none',
    deletionPropagation: false,
    rationale: 'Engine dispatch jobs, leases, backoff schedules, and dead-letter state.',
  },
  {
    category: 'delivery_events',
    label: 'Delivery Events & Provider Telemetry',
    domain: 'email_engine',
    targetWritableOwner: 'firestore_engine',
    entities: ['delivery_events'],
    syncDirection: 'engine_to_customer',
    deletionPropagation: false,
    rationale: 'High-volume provider webhook events (accepted, delivered, deferred, bounced, complained).',
  },
  {
    category: 'webhook_attempts',
    label: 'Webhook Endpoints & Delivery Attempts',
    domain: 'email_engine',
    targetWritableOwner: 'firestore_engine',
    entities: ['webhook_endpoints', 'webhook_attempts'],
    syncDirection: 'none',
    deletionPropagation: true,
    rationale: 'Fan-out HMAC webhook attempt logs and replay queues.',
  },
  {
    category: 'campaigns_and_automations',
    label: 'Templates, Campaigns, Contacts & Automations',
    domain: 'email_engine',
    targetWritableOwner: 'firestore_engine',
    entities: ['templates', 'contacts', 'segments', 'campaigns', 'automations', 'automation_runs'],
    syncDirection: 'none',
    deletionPropagation: true,
    rationale: 'Operational messaging pipelines and execution run logs.',
  },
  {
    category: 'inbound_messages',
    label: 'Inbound Mail & Attachment Metadata',
    domain: 'email_engine',
    targetWritableOwner: 'firestore_engine',
    entities: ['inbound_messages'],
    syncDirection: 'none',
    deletionPropagation: true,
    rationale: 'Parsed inbound messages ingested via signed webhooks (never exposed to browser SDK directly).',
  },
  {
    category: 'suppressions_and_abuse',
    label: 'Suppressions & Rate-Limit Buckets',
    domain: 'email_engine',
    targetWritableOwner: 'firestore_engine',
    entities: ['suppressions', 'rate_limit_buckets', 'otp_codes', 'provider_configs'],
    syncDirection: 'engine_to_customer',
    deletionPropagation: false,
    rationale: 'Fast send-time enforcement for bounce/complaint suppressions and abuse throttling.',
  },
];

export interface EnvSnapshot extends DatabaseEnv {
  AUTH_PROVIDER?: string;
  VITE_SUPABASE_URL?: string;
  VITE_SUPABASE_ANON_KEY?: string;
  SUPABASE_URL?: string;
  SUPABASE_ANON_KEY?: string;
  SUPABASE_SERVICE_ROLE_KEY?: string;
  FIREBASE_SERVICE_ACCOUNT_JSON?: string;
  FIREBASE_PROJECT_ID?: string;
  FIREBASE_CLIENT_EMAIL?: string;
  FIREBASE_PRIVATE_KEY?: string;
  FIRESTORE_DATABASE_ID?: string;
  BACKUP_ENCRYPTION_KEY?: string;
}

export function getActiveDataArchitecture(env: EnvSnapshot = process.env as EnvSnapshot) {
  const dbInfo = getDatabaseProviderInfo(env);
  const activeSqlStore: StoreKind = dbInfo.provider;
  const supabaseDbConnected = activeSqlStore === 'supabase_postgres';

  const supabaseUrl = (env.SUPABASE_URL ?? '').trim();
  const supabaseAuthReady = Boolean(
    supabaseUrl && /^https?:\/\//i.test(supabaseUrl) && ((env.SUPABASE_SERVICE_ROLE_KEY ?? '').trim() || (env.SUPABASE_ANON_KEY ?? '').trim()),
  );
  const supabaseServiceRoleReady = Boolean(supabaseUrl && (env.SUPABASE_SERVICE_ROLE_KEY ?? '').trim());
  const supabaseClientConfigured = Boolean((env.VITE_SUPABASE_URL ?? '').trim() && (env.VITE_SUPABASE_ANON_KEY ?? '').trim());

  const hasSaJson = Boolean((env.FIREBASE_SERVICE_ACCOUNT_JSON ?? '').trim());
  const hasSaParts = Boolean(
    (env.FIREBASE_PROJECT_ID ?? '').trim() &&
      (env.FIREBASE_CLIENT_EMAIL ?? '').trim() &&
      (env.FIREBASE_PRIVATE_KEY ?? '').trim(),
  );
  const firestoreEngineReady = hasSaJson || hasSaParts;

  const forcedAuth = (env.AUTH_PROVIDER ?? '').trim().toLowerCase();
  const activeAuthProvider: 'supabase' | 'firebase' =
    supabaseAuthReady && forcedAuth !== 'firebase' ? 'supabase' : 'firebase';

  const ownership = DATA_OWNERSHIP_REGISTRY.map((rule) => {
    // Strictly one authoritative writable store at runtime (no conflicting dual writes).
    const activeWritableOwner: StoreKind = activeSqlStore;
    const isNativeOwner = activeWritableOwner === rule.targetWritableOwner;
    const targetConfigured =
      rule.targetWritableOwner === 'supabase_postgres'
        ? supabaseDbConnected || supabaseServiceRoleReady
        : firestoreEngineReady;
    const syncMode = isNativeOwner
      ? 'native_primary'
      : targetConfigured
      ? 'outbox_mirror_ready'
      : 'awaiting_credentials';
    return {
      ...rule,
      activeWritableOwner,
      targetConfigured,
      syncMode,
    };
  });

  const topology =
    supabaseDbConnected && firestoreEngineReady
      ? 'supabase_primary_with_firestore_outbox_mirror'
      : supabaseDbConnected
      ? 'supabase_postgres_single_store'
      : firestoreEngineReady && supabaseServiceRoleReady
      ? 'dual_store_configured'
      : `single_runtime_${activeSqlStore}_with_dual_store_ready`;

  return {
    topology,
    singleSourceOfTruthEnforced: true,
    activeDatabase: dbInfo,
    auth: {
      authoritativeTarget: 'supabase_auth',
      activeProvider: activeAuthProvider,
      supabaseServerReady: supabaseAuthReady,
      supabaseClientConfigured,
      oauthProviders: ['google', 'github'],
      status: supabaseAuthReady ? 'active' : 'fallback_firebase_auth',
      requiredEnvVars: ['VITE_SUPABASE_URL', 'VITE_SUPABASE_ANON_KEY', 'SUPABASE_URL', 'SUPABASE_SERVICE_ROLE_KEY'],
    },
    stores: {
      customerAccount: {
        target: 'supabase_postgres',
        activeRuntime: activeSqlStore,
        status: supabaseDbConnected
          ? 'active_primary'
          : supabaseServiceRoleReady
          ? 'configured_outbox_ready'
          : 'awaiting_credentials',
        migrationFile: 'supabase/migrations/0001_varkyro_customer_schema.sql',
        requiredEnvVars: ['SUPABASE_DB_URL (or SQL_HOST/SQL_PORT/SQL_USER/SQL_PASSWORD/SQL_DB_NAME/SQL_SSL)', 'SUPABASE_URL', 'SUPABASE_SERVICE_ROLE_KEY'],
      },
      emailEngine: {
        target: 'firestore_engine',
        activeRuntime: activeSqlStore,
        status: firestoreEngineReady ? 'configured_outbox_ready' : 'awaiting_credentials',
        databaseId: (env.FIRESTORE_DATABASE_ID ?? '').trim() || '(default)',
        rulesFile: 'firestore.rules',
        indexesFile: 'firestore.indexes.json',
        accessPolicy: 'server_admin_sdk_only_deny_all_client',
        requiredEnvVars: ['FIREBASE_SERVICE_ACCOUNT_JSON (or FIREBASE_PROJECT_ID + FIREBASE_CLIENT_EMAIL + FIREBASE_PRIVATE_KEY)'],
      },
    },
    backupSecurity: {
      persistentEncryptionKeySet: Boolean((env.BACKUP_ENCRYPTION_KEY ?? '').trim()),
      offsiteStorageConfigured: false,
      guidance:
        'Configure a persistent 32-byte BACKUP_ENCRYPTION_KEY in Secrets and copy exported AES-256-GCM .vrkbak snapshots to independent off-site object storage (e.g., S3/R2/GCS) on a regular schedule.',
    },
    quotaReference: [
      { provider: 'Supabase Free Tier', metric: 'PostgreSQL Database Size', freeLimit: '500 MB', note: 'Reference baseline — verify current limits in Supabase dashboard before production.' },
      { provider: 'Supabase Free Tier', metric: 'Monthly Active Users (Auth)', freeLimit: '50,000 MAU', note: 'Reference baseline; pause/upgrade requires explicit owner approval.' },
      { provider: 'Supabase Free Tier', metric: 'Database Egress', freeLimit: '5 GB / month', note: 'Monitor via Supabase billing telemetry.' },
      { provider: 'Firebase Spark (Firestore)', metric: 'Stored Data', freeLimit: '1 GiB', note: 'Reference baseline for external Email Engine Firestore project.' },
      { provider: 'Firebase Spark (Firestore)', metric: 'Document Reads / Writes / Deletes', freeLimit: '50K / 20K / 20K per day', note: 'Never silently upgrade to Blaze without explicit owner approval.' },
    ],
    ownership,
  };
}
