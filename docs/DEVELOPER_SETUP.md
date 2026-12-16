# VARKYRO Developer Setup Guide

This guide explains how to run, configure, test, and troubleshoot **VARKYRO v1.4.0** locally.

## 1. Prerequisites

- **Node.js**: `>= 20.0.0` (verified on `v22.24.0`).
- **Package manager**: `npm` (bundled with Node.js) or `bun` (the repository includes `bun.lock`).
- **PostgreSQL 14+**: Local PostgreSQL instance, Docker container, Supabase PostgreSQL, Neon, or Railway/Render Postgres.
- **Authentication provider** (for signing into `/dashboard` and `/admin`): A free Supabase project (recommended) or Firebase Auth project. Public pages, `/healthz`, `/readyz`, and `/v1/openapi.json` work without auth credentials.

## 2. Install Dependencies

```bash
git clone https://github.com/<your-org>/varkyro.git
cd varkyro
npm install --include=dev
# or: bun install
```

## 3. Configure Environment Variables

Copy `.env.example` to `.env` (never commit `.env` to version control):

```bash
cp .env.example .env
```

Set at minimum:

```env
PORT=3000
NODE_ENV=development
APP_URL=http://localhost:3000
PUBLIC_SITE_URL=https://varkyro.com

# Choose ONE PostgreSQL connection method (do NOT use DATABASE_URL):
POSTGRES_URL=postgresql://postgres:postgres@127.0.0.1:5432/varkyro
# or SUPABASE_DB_URL=postgresql://...
# or SQL_HOST / SQL_PORT / SQL_USER / SQL_PASSWORD / SQL_DB_NAME

# Persistent 32-byte encryption key for DKIM keys, webhook secrets, MFA secrets, and .vrkbak snapshots:
# Generate with: node -e "console.log(require('crypto').randomBytes(32).toString('hex'))"
BACKUP_ENCRYPTION_KEY=replace_with_64_hex_chars

# Comma-separated verified emails allowed to access /admin
ADMIN_EMAILS=you@varkyro.com
```

### Authentication Setup

#### Option A: Supabase Auth (Recommended)
1. Set in `.env`:
   ```env
   AUTH_PROVIDER=supabase
   VITE_SUPABASE_URL=https://<project-ref>.supabase.co
   VITE_SUPABASE_ANON_KEY=<anon-key>
   SUPABASE_URL=https://<project-ref>.supabase.co
   SUPABASE_ANON_KEY=<anon-key>
   SUPABASE_SERVICE_ROLE_KEY=<service-role-key>
   ```
2. In **Supabase Dashboard → Authentication → URL Configuration**, add:
   - Site URL: `http://localhost:3000` (local) or `https://varkyro.com` (production)
   - Redirect URLs:
     - `http://localhost:3000/auth/callback`
     - `http://localhost:3000/auth/reset-password`
3. Enable **Email** and optionally **Google** / **GitHub** under **Authentication → Providers**.

#### Option B: Firebase Auth Fallback
Set the `VITE_FIREBASE_*` build-time variables from `.env.example` plus server-side Firebase Admin credentials (`FIREBASE_SERVICE_ACCOUNT_JSON` or `FIREBASE_PROJECT_ID` / `FIREBASE_CLIENT_EMAIL` / `FIREBASE_PRIVATE_KEY`), and add `localhost` (and your production domain) under Firebase **Authentication → Settings → Authorized domains**.

## 4. Push the Database Schema

Push all 37 Drizzle-managed tables to PostgreSQL:

```bash
npm run db:push
```

If using Supabase PostgreSQL, also apply `supabase/migrations/0001_varkyro_customer_schema.sql` in the Supabase SQL Editor (or `psql`) to enable Row-Level Security (RLS) on customer/account tables.

## 5. Run Locally

```bash
npm run dev
```

This runs `tsx server.ts` on `http://localhost:3000` with Vite middleware attached in development mode.

- Public website: `http://localhost:3000/`
- OpenAPI 3.1 spec: `http://localhost:3000/v1/openapi.json`
- Liveness probe: `http://localhost:3000/healthz`
- Readiness probe: `http://localhost:3000/readyz`
- Customer console: `http://localhost:3000/dashboard`
- Platform admin panel: `http://localhost:3000/admin`

### Running a Standalone Queue Worker

To test the queue worker in a separate process (matching multi-replica production topology):

```bash
# Terminal 1 (web only)
ENABLE_WORKER=false npm run start:prod

# Terminal 2 (worker only)
npm run worker
```

## 6. Available Scripts

| Script | Command | Purpose |
| --- | --- | --- |
| `dev` | `tsx server.ts` | Start local dev server with Vite middleware on port 3000. |
| `build` | `vite build` | Build production frontend assets into `dist/`. |
| `start` | `tsx server.ts` | Production start command. |
| `start:prod` | `NODE_ENV=production tsx server.ts` | Recommended production start command (used by Railway & Render). |
| `worker` | `tsx scripts/worker.ts` | Run standalone PostgreSQL queue worker. |
| `lint` | `tsc --noEmit` | Run strict TypeScript typechecking. |
| `test` | `tsx --test tests/*.test.ts` | Run unit tests via `node:test`. |
| `db:push` | `drizzle-kit push --config=src/db/drizzle.config.ts` | Push the 37-table schema to PostgreSQL. |
| `db:generate` | `drizzle-kit generate --config=src/db/drizzle.config.ts` | Generate SQL migration files from `src/db/schema.ts`. |

## 7. Testing Sandbox Email Sending Without Live Providers

You do **not** need Resend or SMTP credentials to develop or test the sending pipeline:
1. Sign in to `/dashboard`, open **API Keys**, and create a **`test`**-environment key (`vrk_test_...`).
2. Call `POST /v1/emails` with `Authorization: Bearer vrk_test_...` and an `Idempotency-Key`.
3. The sandbox adapter accepts the message locally (recorded as `provider_accepted` with `providerName: "sandbox"`), never contacting external mail servers. `live`-environment sends fail cleanly when no live provider (`RESEND_API_KEY` or `SMTP_*`) is configured.

## 8. Troubleshooting

- **`/readyz` returns `503`**: Verify your PostgreSQL credentials (`POSTGRES_URL`, `SUPABASE_DB_URL`, or `SQL_*`) and TLS settings (`SQL_SSL=true` for managed hosts, `SQL_SSL=false` for local unencrypted Postgres).
- **Backup restore drill reports `verified_ephemeral`**: `BACKUP_ENCRYPTION_KEY` is unset, so the server generated a temporary in-memory key. Set a persistent 64-character hex key in `.env` before storing `.vrkbak` snapshots or encrypted DKIM/webhook secrets.
- **CORS rejects browser request**: Ensure the calling origin is listed in `APP_URL`, `PUBLIC_SITE_URL`, or `ALLOWED_ORIGINS` (wildcards `*` are intentionally rejected).
- **OAuth fails with unauthorized domain / redirect mismatch**: Confirm your exact origin and `/auth/callback` / `/auth/reset-password` paths are registered in Supabase or Firebase.
