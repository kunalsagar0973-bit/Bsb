# VARKYRO Architecture Documentation

Official website: [https://varkyro.com](https://varkyro.com)  
Version: `1.4.0`

## 1. Architectural Style

VARKYRO is built as a **modular monolith** in TypeScript running on Node.js (`>=20.0.0`) with a React 19 single-page application compiled by Vite 8 and served by Express 4 (`server.ts`). Background email dispatch and optional outbox reconciliation run inside the same process by default in production (`ENABLE_WORKER=true`) and can be split into a dedicated worker process (`scripts/worker.ts` / `npm run worker`) without changing application code.

## 2. High-Level System Topology

```text
┌─────────────────────────────────────────────────────────────────────────┐
│                          Clients & External Hosts                       │
│  Browser (SPA)   ·   Customer SDKs (/v1/*)   ·   Resend/Razorpay/MTA    │
└───────────────────────────────┬─────────────────────────────────────────┘
                                │ HTTPS (TLS terminated at host/proxy)
                                ▼
┌─────────────────────────────────────────────────────────────────────────┐
│                     Express 4 Server (server.ts)                        │
│  • Request ID, security headers, HSTS (prod HTTPS), strict CORS         │
│  • /healthz (liveness, 503 on shutdown) & /readyz (DB SELECT 1, 2.5s)   │
│  • Raw body capture for HMAC / Svix webhook signature verification      │
│  • Static archive blocklist (.zip, .vrkbak, .env*, firebase config)     │
│  ├── publicRouter  (stats, traffic, status, auth-config, webhooks, SEO) │
│  ├── v1Router      (versioned REST API, SHA-256 scoped API keys)        │
│  ├── adminRouter   (platform ops, requireAuth + requireAdmin)           │
│  └── appRouter     (customer console, requireAuth + requireWorkspace)   │
└───────────────────────────────┬─────────────────────────────────────────┘
                                │ Drizzle ORM (parameterized SQL)
                                ▼
┌─────────────────────────────────────────────────────────────────────────┐
│              PostgreSQL 14+ (Single Writable Source of Truth)           │
│  Configured via src/db/config.ts:                                       │
│  SUPABASE_DB_URL | POSTGRES_URL | SQL_* | PG* (auto-TLS on managed)     │
│  37 tables across customer/account, messaging, queue, billing & ops     │
└───────────────┬─────────────────────────────────────┬───────────────────┘
                │ FOR UPDATE SKIP LOCKED              │ Opt-in outbox (sync_events)
                ▼                                     ▼ (only if creds set)
┌─────────────────────────────────┐   ┌───────────────────────────────────┐
│   Queue Worker (email-engine)   │   │ Firebase Firestore Admin SDK      │
│   • Send email jobs             │   │ (src/server/firestore-engine-     │
│   • Campaign fan-out jobs       │   │  store.ts — named app)            │
│   • Automation execution jobs   │   │ • Deny-all client firestore.rules │
│   • Webhook delivery jobs       │   │ • Idempotent upsert/delete mirror │
│   Adapters:                     │   └───────────────────────────────────┘
│   • ResendEmailProvider (HTTPS) │
│   • SmtpEmailProvider (TLS/DKIM)│
│   • SandboxEmailProvider (test) │
└─────────────────────────────────┘
```

## 3. Request-to-Delivery Lifecycle

1. **API Ingestion (`POST /v1/emails` or `POST /api/emails/send`)**
   - Authenticates caller (scoped API key or verified Supabase/Firebase session + workspace membership).
   - Enforces durable PostgreSQL rate limits (`rate_limit_buckets`).
   - Validates payload with Zod, checks recipient syntax and workspace monthly quota, and (in `live` mode) verifies the sender domain is `verified`.
   - Checks `Idempotency-Key`; if a concurrent race hits PostgreSQL unique constraint `23505`, catches it and returns the existing message with `idempotentReplay: true`.
2. **Transactional Outbox Commit (`submitEmail` in `src/server/email-engine.ts`)**
   - Inside a single PostgreSQL transaction, inserts `messages`, `message_recipients`, `usage_records`, an `accepted_by_api`/`queued` `delivery_events` audit entry, and the durable `queue_jobs` row.
   - Returns HTTP `202 Accepted` with `status: "queued"`. (Never claims recipient delivery.)
3. **Worker Claim & Dispatch (`runWorkerTick`)**
   - Claims due `queue_jobs` (`pending` or `retry_scheduled`) using `FOR UPDATE SKIP LOCKED` and stamps `leasedBy = WORKER_ID` + lease expiry.
   - Re-checks suppression list (`suppressions`) and cancels/skips suppressed recipients.
   - Selects provider via `selectDeliveryProvider`: `test` → `sandbox`, `live` → first enabled & configured provider (`resend`, then `smtp`).
   - On `retryable_error` in `live` mode, attempts safe failover if a distinct secondary live provider is configured; otherwise schedules exponential backoff retry until `maxAttempts`, then moves to `dead_letter`.
   - On `accepted`, sets status to `provider_accepted` and stores `providerMessageId`.
   - All job status updates guard on `eq(queueJobs.leasedBy, WORKER_ID)` so an expired lease cannot overwrite another worker.
4. **Delivery Event Ingestion & Monotonic Guard (`recordDeliveryEvent`)**
   - Signed Resend webhooks (`POST /v1/webhooks/provider/resend`) verify the Svix signature (`crypto.timingSafeEqual` with byte-length check) and `±300s` replay window on the raw request body.
   - Deduplicates by `providerEventId`.
   - Applies `isValidMessageStatusTransition(current, next)`:
     - Terminal states: `cancelled`, `failed`, `complained` (never regress or change).
     - `delivered` may only advance to `bounced` or `complained`.
     - `bounced` may only advance to `complained`.
     - `processing` and `deferred` share rank 2 and may transition between each other.
     - Out-of-order events still write an audit row to `delivery_events` without regressing `messages.status` or `message_recipients.state`.
   - Bounce/complaint events automatically add the recipient's normalized email + SHA-256 hash to `suppressions`.
   - Fans out signed HMAC-SHA256 webhook jobs to matching enabled `webhook_endpoints`.

## 4. Single-Source-of-Truth Data Ownership

Defined in `src/server/data-ownership.ts` (`DATA_OWNERSHIP_REGISTRY`). Every one of the **14 data categories** has strictly **one** target writable owner and strictly **one** active runtime writable owner — there are **no conflicting dual writes**:

| # | Category | Target Owner | Entities | Sync Direction |
| --- | --- | --- | --- | --- |
| 1 | `users_and_profiles` | `supabase_postgres` | `users`, `user_sessions` | `customer_to_engine` |
| 2 | `workspaces_and_rbac` | `supabase_postgres` | `workspaces`, `workspace_members` | `customer_to_engine` |
| 3 | `email_accounts_and_senders` | `supabase_postgres` | `email_accounts`, `sender_identities` | `customer_to_engine` |
| 4 | `domains_and_dns` | `supabase_postgres` | `domains`, `dns_checks` | `customer_to_engine` |
| 5 | `plans_billing_payments` | `supabase_postgres` | `plans`, `subscriptions`, `invoices`, `payments`, `usage_records` | `none` |
| 6 | `api_keys_and_smtp_creds` | `supabase_postgres` | `api_keys`, `smtp_credentials` | `customer_to_engine` |
| 7 | `audit_and_compliance` | `supabase_postgres` | `audit_logs`, `support_tickets`, `backup_snapshots`, `contact_inquiries`, `status_incidents` | `none` |
| 8 | `outbound_messages` | `firestore_engine` | `messages`, `message_recipients` | `engine_to_customer` |
| 9 | `queue_jobs_and_outbox` | `firestore_engine` | `queue_jobs`, `sync_events`, `reconciliation_runs` | `none` |
| 10 | `delivery_events` | `firestore_engine` | `delivery_events` | `engine_to_customer` |
| 11 | `webhook_attempts` | `firestore_engine` | `webhook_endpoints`, `webhook_attempts` | `none` |
| 12 | `campaigns_and_automations` | `firestore_engine` | `templates`, `contacts`, `segments`, `campaigns`, `automations`, `automation_runs` | `none` |
| 13 | `inbound_messages` | `firestore_engine` | `inbound_messages` | `none` |
| 14 | `suppressions_and_abuse` | `firestore_engine` | `suppressions`, `rate_limit_buckets`, `otp_codes`, `provider_configs` | `engine_to_customer` |

- **When Firestore credentials are unset:** The active PostgreSQL database is the sole writable store; `isFirestoreEngineConfigured()` returns `false`, and **zero** `sync_events` rows are written (including deletion tombstones).
- **When connected directly to Supabase PostgreSQL (`SUPABASE_DB_URL`):** Customer categories report `activeRuntime: "supabase_postgres"`, `status: "active_primary"`, and `syncMode: "native_primary"`.
- **When Firestore credentials are set:** Engine events and deletion tombstones enqueue idempotent rows into `sync_events`, reconciled asynchronously via `runSyncReconciliation` (every 4th worker poll tick in `server.ts`, or manually via `POST /api/admin/architecture/reconcile`).

## 5. Graceful Shutdown & Lifecycle

On `SIGTERM` or `SIGINT`, `server.ts` (and `scripts/worker.ts`):
1. Sets `shuttingDown = true` (causing `/healthz` and `/readyz` to return HTTP `503`).
2. Clears scheduled polling timers and calls `stopWorker()`.
3. Closes the HTTP server (`server.close`) so load balancers drain traffic.
4. Awaits `waitForWorkerIdle(7000)` for in-flight queue jobs to finish cleanly.
5. Calls `pool.end()` to release PostgreSQL connections and exits with code `0` (with a 10-second hard exit failsafe).
