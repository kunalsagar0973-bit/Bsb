# VARKYRO Database Schema Documentation

Schema definition: `src/db/schema.ts` (Drizzle ORM, PostgreSQL dialect, `public` schema)  
Total tables: **37**  
Supabase RLS migration: `supabase/migrations/0001_varkyro_customer_schema.sql`  
Connection resolver: `src/db/config.ts` (`SUPABASE_DB_URL`, `POSTGRES_URL`, `SQL_*`, or `PG*`)

## 1. Customer & Account Tables (Target Owner: `supabase_postgres`)

| # | Table | Purpose | In `.vrkbak`? |
| --- | --- | --- | --- |
| 1 | `users` | Authenticated platform users (`uid` unique, `email`, `full_name`, `status`, `is_platform_admin`, MFA secret & hashed recovery codes). | Yes |
| 2 | `user_sessions` | Tracked web session records (`ip_hash`, `user_agent`, `revoked_at`). | Ephemeral |
| 3 | `workspaces` | Tenant containers (`owner_id`, `slug` unique, `plan_id`, `billing_currency`, `region`, `status`, `monthly_quota`, `overage_policy`, `retention_days`). | Yes |
| 4 | `workspace_members` | Multi-tenant RBAC join (`workspace_id`, `user_id`, `email`, `role` in 6 roles, `status`). | Yes |
| 5 | `email_accounts` | Registered mailbox/account metadata tied to a workspace. | Yes |
| 6 | `sender_identities` | Verified/pending sender `From` addresses synced with parent domain verification status. | Yes |
| 7 | `domains` | Sending/receiving domains (`domain`, `purpose`, `region`, `status`, `ownership_token`, `dkim_selector`, `dkim_public_key`, encrypted `dkim_private_key_enc`, expected SPF/DMARC/MX, per-record statuses, `verified_at`). | Yes |
| 8 | `dns_checks` | Historical real DNS lookup checks (`domain_id`, `workspace_id`, `record_type`, `host`, `expected_value`, `observed_value`, `resolver`, `result`, `duration_ms`). | Yes |
| 9 | `api_keys` | Scoped workspace keys (`prefix`, `hashed_secret` SHA-256, `environment`, `scopes`, `last_used_at`, `revoked_at`). | Yes |
| 10 | `smtp_credentials` | SMTP relay credentials (`username`, scrypt-hashed password, `environment`, `revoked_at`). | Yes |
| 11 | `usage_records` | Append-only metering ledger (`metric`, `quantity`, `environment`, `idempotency_key`, `period`). | Yes |
| 12 | `invoices` | Billing invoices (`plan_id`, `amount`, `currency`, `status`, `provider_invoice_id`). | Yes |
| 13 | `payments` | Payment verification records (`provider`, `provider_payment_id`, `status`, `verified_at`). | Yes |
| 14 | `audit_logs` | Append-only workspace & admin audit log (`actor`, `action`, `resource`, `reason`, redacted metadata). | Yes |
| 15 | `support_tickets` | Customer support tickets and admin replies/statuses. | Yes |
| 16 | `contact_inquiries` | Public contact form submissions (`POST /api/public/contact`). | Yes |
| 17 | `status_incidents` | Published incident records driving `GET /api/public/status`. | Yes |
| 18 | `backup_snapshots` | Catalog of encrypted `.vrkbak` archives (`key_mode`, `checksum_sha256`, `size_bytes`, `table_counts`, `status`, `rto_ms`). | Metadata |

## 2. Email Engine & Operational Tables (Target Owner: `firestore_engine` mirror; Active Runtime: PostgreSQL)

| # | Table | Purpose | In `.vrkbak`? |
| --- | --- | --- | --- |
| 19 | `messages` | Outbound email records (`environment`, `from`, `subject`, `html_body`, `text_body`, `status` across 10 states, `provider_name`, `provider_message_id`, `idempotency_key` unique per workspace, `scheduled_for`, `campaign_id`). | Yes |
| 20 | `message_recipients` | Per-recipient state rows (`message_id`, `recipient`, `kind`, `state`, `diagnostic`). | Yes |
| 21 | `delivery_events` | Immutable event audit log (`message_id`, `event_type`, `source`, `provider_event_id` unique where present, `diagnostic`, `occurred_at`). | Yes |
| 22 | `queue_jobs` | Durable PostgreSQL job queue (`job_type`, `payload`, `status`, `attempts`, `max_attempts`, `run_at`, `lease_until`, `leased_by`, `last_error`). | Ephemeral |
| 23 | `webhook_endpoints` | Customer webhook subscriptions (`url`, encrypted signing secret, `secret_prefix`, `events`, `enabled`). | Yes |
| 24 | `webhook_attempts` | Outbound HMAC webhook delivery attempt logs, response codes, latency, and replay tracking. | Ephemeral |
| 25 | `templates` | Reusable email templates (`name`, `subject`, `html`, `text`, extracted `variables`, `version`, `status`). | Yes |
| 26 | `contacts` | Audience contacts (`email`, `consent_status`, `unsubscribe_token`, metadata/tags, `unsubscribed_at`). | Yes |
| 27 | `segments` | Saved audience segment filter rules. | Yes |
| 28 | `campaigns` | Broadcast campaigns (`status`, `template_id`/`subject`/`body`, `segment_id`, `scheduled_for`, counters). | Yes |
| 29 | `automations` | Event-triggered workflow definitions (`trigger`, `steps`, `status`). | Yes |
| 30 | `automation_runs` | Execution logs for each automation invocation. | Yes |
| 31 | `inbound_messages` | Parsed inbound emails received via `POST /v1/inbound/receive` or sandbox test ingest. | Yes |
| 32 | `suppressions` | Workspace and global suppression entries (`scope`, `email`, `email_hash` SHA-256, `reason`, `source`). | Yes |
| 33 | `otp_codes` | Short-lived hashed 6-digit OTP records with expiry and attempt limits (pruned by `/api/admin/retention/run`). | Ephemeral |
| 34 | `rate_limit_buckets` | Durable PostgreSQL rate-limiting counters (`bucket_key`, `count`, `window_end`; pruned by retention job). | Ephemeral |
| 35 | `provider_configs` | Admin-managed delivery provider enable/disable flags and routing notes (no raw secrets). | Yes |
| 36 | `sync_events` | Opt-in transactional outbox for mirroring entities & deletion tombstones to Firestore (0 rows written when Firestore is unconfigured). | Ephemeral |
| 37 | `reconciliation_runs` | History of outbox reconciliation batches (`status`, `events_processed`, `events_synced`, `events_failed`, `drift_count`). | Ephemeral |

> **Backup coverage:** `createEncryptedSnapshot` (`src/server/backup-engine.ts`, schema version `1.1`) captures all **29** durable tables above, computes SHA-256 checksum, and writes an AES-256-GCM encrypted `.vrkbak` archive. Ephemeral tables (`otp_codes`, `rate_limit_buckets`, `user_sessions`, `queue_jobs`, `webhook_attempts`, `sync_events`, `reconciliation_runs`, and `backup_snapshots` catalog) are intentionally excluded; use `pg_dump` for full point-in-time database migrations.

## 3. Supabase RLS Migration Alignment

`supabase/migrations/0001_varkyro_customer_schema.sql` creates customer/account tables with `enable row level security` and workspace-scoped policies, including `domains.region`, `domains.verified_at`, and `dns_checks.workspace_id` (with RLS enabled on `public.dns_checks`).

## 4. Optional Firestore Mirror Collections (`src/server/firestore-engine-store.ts`)

When `FIREBASE_SERVICE_ACCOUNT_JSON` (or discrete `FIREBASE_PROJECT_ID` + `FIREBASE_CLIENT_EMAIL` + `FIREBASE_PRIVATE_KEY`) is configured, `syncEntityToFirestore` permits writes strictly to this collection allowlist:

`messages`, `message_recipients`, `queue_jobs`, `delivery_events`, `webhook_endpoints`, `webhook_attempts`, `campaigns`, `domains_mirror`, `workspaces_mirror`, `sender_identities_mirror`, `suppressions`, `engine_audit`.

`firestore.rules` denies **all** client SDK access (`allow read, write: if false`).
