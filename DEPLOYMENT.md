# VARKYRO Production Deployment Guide

This guide covers deploying **VARKYRO v1.4.0** to **Railway**, **Render**, or any Node.js `>=20.0.0` container host. VARKYRO runs as a single modular server (`server.ts`) that serves the compiled React/Vite frontend (`dist/`), the `/api/*` application routes, the `/v1/*` REST API, health probes (`/healthz`, `/readyz`), and an optional in-process PostgreSQL queue worker (which can also be split into a dedicated worker service via `npm run worker`).

> **Important:** This repository contains **zero live secrets**. Provide all credentials through your hosting platform's secret/environment-variable manager. Never commit `.env` files, private keys, or service-account JSON files.

---

## 1. Prerequisites

- **Node.js**: `>=20.0.0` (verified on Node `v22.24.0`; `render.yaml` pins `NODE_VERSION=22`).
- **PostgreSQL 14+**: Supabase PostgreSQL (recommended), Railway Postgres, Render Postgres, Neon, or RDS.
- **Authentication**: Supabase Auth (recommended for external hosting) or Firebase Auth (fallback).
- **Email Delivery (for live sending)**: Resend HTTPS API key and/or authenticated SMTP relay credentials. Without these, `live` sends fail honestly and only `test` mode (local sandbox) accepts messages.
- **Optional Email Engine Mirror**: External Firebase Firestore project accessed strictly server-side via Firebase Admin SDK.
- **Optional Payments**: Approved Razorpay account (India) and/or Paddle account (international).

---

## 2. Database Setup (PostgreSQL)

VARKYRO uses `src/db/config.ts` and avoids `DATABASE_URL` to keep managed PostgreSQL and discrete Cloud SQL configurations unambiguous. Configure **exactly one** of the following:

1. **Supabase PostgreSQL (recommended)**: `SUPABASE_DB_URL=postgresql://...` (TLS auto-enabled for `*.supabase.co` / `*.supabase.com`).
2. **Any Managed PostgreSQL**: `POSTGRES_URL=postgresql://...` (TLS auto-enabled for `*.neon.tech`, `*.render.com`, `*.rlwy.net`, `*.rds.amazonaws.com`, or `?sslmode=require`).
3. **Discrete Variables**: `SQL_HOST`, `SQL_PORT`, `SQL_USER`, `SQL_PASSWORD`, `SQL_DB_NAME` (plus optional `SQL_SSL=true|false`, `SQL_SSL_CA` for strict CA verification, `SQL_POOL_MAX`). Standard `PGHOST`/`PGPORT`/`PGUSER`/`PGPASSWORD`/`PGDATABASE`/`PGSSLMODE` are also supported as fallback.

### Push the 37-Table Schema

```bash
# Option A: Push full 37-table Drizzle schema directly
SUPABASE_DB_URL="postgresql://..." npm run db:push

# Option B: Generate SQL migrations with Drizzle
npm run db:generate
```

### Apply Supabase Customer RLS Migration

When hosting on Supabase PostgreSQL, also apply `supabase/migrations/0001_varkyro_customer_schema.sql` in the Supabase SQL Editor (or via `psql`) to create customer/account tables with Row-Level Security (RLS) enabled (including `domains.region`, `domains.verified_at`, and `dns_checks.workspace_id` with RLS).

### Migrating Existing Data from Cloud SQL to Supabase PostgreSQL

1. Put the existing environment into a brief maintenance/read-only window (stop new writes and wait for `queue_jobs` in `processing` to finish).
2. Export a verified encrypted snapshot from **Admin → Backups & DR** and take a data-only dump from Cloud SQL:
   ```bash
   pg_dump --host="$OLD_HOST" --username="$OLD_USER" --dbname="$OLD_DB" \
     --data-only --no-owner --no-privileges --disable-triggers \
     --format=custom --file=varkyro-data.dump
   ```
3. Push the schema to the new Supabase database (`npm run db:push`).
4. Restore data into Supabase:
   ```bash
   pg_restore --dbname="$SUPABASE_DB_URL" --data-only --no-owner --no-privileges \
     --disable-triggers varkyro-data.dump
   ```
5. Verify row counts across key tables (`users`, `workspaces`, `domains`, `messages`, `api_keys`, `audit_logs`), switch `SUPABASE_DB_URL` on the host, copy the exact `BACKUP_ENCRYPTION_KEY` so existing encrypted DKIM keys and webhook secrets remain decryptable, and verify `GET /readyz`.

---

## 3. Authentication Setup (Supabase Auth)

1. Create a Supabase project and set:
   - `AUTH_PROVIDER=supabase`
   - `VITE_SUPABASE_URL` & `VITE_SUPABASE_ANON_KEY` (public browser values; embedded at build time and served safely via `/api/public/auth-config`)
   - `SUPABASE_URL`, `SUPABASE_ANON_KEY`, `SUPABASE_SERVICE_ROLE_KEY` (**server-only** — never prefix with `VITE_`)
   - `ADMIN_EMAILS=you@varkyro.com` (comma-separated verified emails granted Platform Admin access)
2. In **Supabase Dashboard → Authentication → URL Configuration**:
   - **Site URL**: `https://varkyro.com`
   - **Redirect URLs**:
     - `https://varkyro.com/auth/callback`
     - `https://varkyro.com/auth/reset-password`
3. In **Authentication → Providers**:
   - Enable **Email** (email/password + confirmation/reset emails).
   - Enable **Google** and/or **GitHub** with your OAuth client credentials. (Microsoft and Amazon are intentionally excluded from VARKYRO's login allowlist.)

> **Optional Firebase Auth Fallback:** When `AUTH_PROVIDER=supabase` is set, VARKYRO does **not** initialize Firebase Admin Auth or require any Firebase client config. If you instead opt into Firebase Auth on a portable host (without a local `firebase-applet-config.json`), set `VITE_FIREBASE_API_KEY`, `VITE_FIREBASE_AUTH_DOMAIN`, `VITE_FIREBASE_PROJECT_ID`, `VITE_FIREBASE_STORAGE_BUCKET`, `VITE_FIREBASE_MESSAGING_SENDER_ID`, and `VITE_FIREBASE_APP_ID` at build time, plus server-side Firebase Admin credentials.

---

## 4. Optional Firebase Firestore Email Engine Mirror

PostgreSQL remains the sole authoritative writable store until you configure Firestore. When enabled, VARKYRO writes **no conflicting dual writes**: it records idempotent outbox events in `sync_events` (`isFirestoreEngineConfigured()` gate) and reconciles them via the worker or **Admin → Architecture**.

1. In your Firebase project, deploy `firestore.rules` (deny-all client access; server Admin SDK only) and `firestore.indexes.json`:
   ```bash
   firebase deploy --only firestore:rules,firestore:indexes
   ```
2. Provide **one** server-only credential format:
   - `FIREBASE_SERVICE_ACCOUNT_JSON` (full single-line JSON string), **or**
   - `FIREBASE_PROJECT_ID`, `FIREBASE_CLIENT_EMAIL`, `FIREBASE_PRIVATE_KEY` (with `\n` escaped).
   - Optional: `FIRESTORE_DATABASE_ID` (defaults to `(default)`).

---

## 5. Deploying on Railway

`railway.json` is preconfigured with Nixpacks:
- **Build command**: `npm run build`
- **Start command**: `npm run start:prod` (`NODE_ENV=production tsx server.ts`)
- **Healthcheck**: `GET /healthz` (timeout 60s)

Steps:
1. Push this repository (or extracted `varkyro-release.zip`) to GitHub and click **New Project → Deploy from GitHub Repo** in Railway.
2. Add environment variables from Section 7 (Railway automatically injects `PORT`).
3. Make sure `VITE_SUPABASE_URL` and `VITE_SUPABASE_ANON_KEY` are present before the first build if using Supabase Auth.
4. Attach your custom domain under **Settings → Networking** (Railway provisions HTTPS automatically) and set `APP_URL=https://varkyro.com` and `PUBLIC_SITE_URL=https://varkyro.com`.
5. Confirm `GET /healthz` returns `200 {"status":"ok",...}` and `GET /readyz` returns `200 {"status":"ready",...}`.

### Optional Dedicated Worker Service (Railway)
For higher throughput or multi-replica web scaling:
1. Set `ENABLE_WORKER=false` on the web service.
2. Add a second service from the same repo with **Start Command** `npm run worker` and **no** public HTTP domain.
3. Share the same database, `BACKUP_ENCRYPTION_KEY`, and email-provider environment variables. Both services share the PostgreSQL `queue_jobs` table safely via `FOR UPDATE SKIP LOCKED` leases and shut down gracefully on `SIGTERM`/`SIGINT`.

---

## 6. Deploying on Render

`render.yaml` defines the `varkyro-web` blueprint:
- **Runtime**: Node 22 (`singapore` region by default — change as needed)
- **Build command**: `npm install --include=dev && npm run build` *(uses `npm install` because the repo ships with `bun.lock` rather than `package-lock.json`; switch to `npm ci` if you commit a `package-lock.json`)*
- **Start command**: `npm run start:prod`
- **Health check**: `GET /healthz`

Steps:
1. In Render, choose **New → Blueprint** and connect the repository containing `render.yaml`.
2. Fill in all `sync: false` secrets (at minimum: `APP_URL`, `ADMIN_EMAILS`, `SUPABASE_DB_URL` or `POSTGRES_URL`, Supabase Auth keys, and `BACKUP_ENCRYPTION_KEY`).
3. Deploy and verify `/healthz` and `/readyz`.
4. To split the worker later, set `ENABLE_WORKER=false` on `varkyro-web` and create a Render **Background Worker** with `npm run worker`.

---

## 7. Required & Optional Environment Variables

See `.env.example` for the complete template. Key production settings:

| Variable | Required? | Purpose |
| --- | --- | --- |
| `NODE_ENV` | Yes (`production`) | Enables compiled static serving (`dist/`), HSTS on HTTPS, and production worker poller. |
| `PORT` | Auto-injected | Listening port (defaults to `3000`). |
| `APP_URL` | Yes | Public HTTPS runtime URL (used for CORS allowlist, links, and OAuth callbacks). |
| `PUBLIC_SITE_URL` | Optional | Canonical public site URL (defaults to `https://varkyro.com`) used for `robots.txt`, `sitemap.xml`, `llms.txt`, OpenAPI server URL, and CORS. |
| `ALLOWED_ORIGINS` | Optional | Comma-separated extra trusted browser origins for CORS (wildcards `*` are rejected). |
| `ADMIN_EMAILS` | Yes | Comma-separated verified emails with Platform Admin access. |
| `BACKUP_ENCRYPTION_KEY` | **Yes in prod** | Persistent 32-byte hex/passphrase key for AES-256-GCM encryption of DKIM private keys, webhook signing secrets, MFA secrets, and `.vrkbak` snapshots. Without it, a temporary key is generated per restart. |
| `SUPABASE_DB_URL` / `POSTGRES_URL` / `SQL_*` | Yes (one) | PostgreSQL connection (see Section 2). |
| `ENABLE_WORKER` | Optional (`true`) | Set `false` on web when running `npm run worker` separately. |
| `WORKER_POLL_MS` / `WORKER_BATCH_SIZE` | Optional | Poller interval and batch size tuning. |
| `RESEND_API_KEY`, `RESEND_WEBHOOK_SECRET` | For live Resend | Outbound HTTPS delivery + Svix-signed delivery webhook verification. |
| `SMTP_HOST`, `SMTP_PORT`, `SMTP_USER`, `SMTP_PASS`, `SMTP_SECURE`, `SMTP_HELO_DOMAIN` | For live SMTP | Outbound authenticated SMTP relay with TLS/STARTTLS. |
| `INBOUND_WEBHOOK_SECRET` | For inbound mail | HMAC verification for `POST /v1/inbound/receive`. |
| `RAZORPAY_KEY_ID`, `RAZORPAY_KEY_SECRET`, `RAZORPAY_WEBHOOK_SECRET` | Optional (India) | Server-side checkout creation and signed webhook reconciliation. |
| `PADDLE_API_KEY`, `PADDLE_WEBHOOK_SECRET` | Optional (Intl) | International billing adapter. |
| `VARKYRO_MAIL_DOMAIN` | Optional | Domain suffix shown in generated SPF/DKIM/MX guidance records. |

---

## 8. DNS, Webhooks & Custom Domain Checklist

1. **App Domain**: Point `varkyro.com` (and optionally `www.varkyro.com` redirecting to `varkyro.com`) via `CNAME` / `ALIAS` / `A` records to Railway/Render and verify HTTPS TLS certificate issuance. Set the same `https://varkyro.com` URL manually in your GitHub repository **About → Website** sidebar field.
2. **Sending Domains (per workspace)**: Add the domain in **Dashboard → Domains**, publish the generated **TXT ownership**, **DKIM**, **SPF**, and **DMARC** records at your DNS host, and click **Verify DNS** (runs real `node:dns/promises` + Cloudflare DoH lookups).
3. **Provider Delivery Webhooks**: Point Resend webhooks to `https://varkyro.com/v1/webhooks/provider/resend` with `RESEND_WEBHOOK_SECRET` configured.
4. **Inbound Mail**: Point customer **MX** records to an inbound-to-webhook relay forwarding to `https://varkyro.com/v1/inbound/receive` signed with `INBOUND_WEBHOOK_SECRET`.
5. **Payment Webhooks**: Point Razorpay webhooks (`payment.captured`, `payment.failed`) to `https://varkyro.com/v1/webhooks/payment/razorpay` with `RAZORPAY_WEBHOOK_SECRET`.

---

## 9. Security, Caching & Backup Operations

- **Static Asset Caching**: In production, `/assets/*` is served with `Cache-Control: public, max-age=31536000, immutable` and `index.html` with `Cache-Control: no-cache, no-store, must-revalidate`.
- **Archive & Secret Protection**: Requests for `*.zip`, `*.vrkbak`, `.env*`, `firebase-applet-config.json`, and internal uploaded-attachment paths (including URL-encoded variants) return `404` before static/SPA fallback.
- **CORS & HSTS**: Strict origin allowlist (`APP_URL` + `PUBLIC_SITE_URL` + `ALLOWED_ORIGINS`); unknown origins receive no `Access-Control-Allow-Origin` header. `Strict-Transport-Security` is emitted on secure production requests.
- **Graceful Shutdown**: On `SIGTERM`/`SIGINT`, `server.ts` flips `/healthz` to `503`, stops accepting new connections, pauses the worker, waits up to 7 seconds for in-flight jobs to finish, closes the PostgreSQL pool, and exits cleanly with code `0` (10-second hard failsafe).
- **Backups & Restore Drills**: Configure automated PostgreSQL snapshots/PITR on your database host **and** periodically run **Admin → Backups & DR** to download AES-256-GCM `.vrkbak` snapshots (`schemaVersion: "1.1"`, covering **29 durable tables**) to off-site encrypted object storage (S3/R2/GCS). Test restore drills against an isolated database monthly.
