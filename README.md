<p align="center">
  <a href="https://varkyro.com">
    <img src="./public/og-image.png" alt="VARKYRO — Email Infrastructure. Built for the World." width="100%" />
  </a>
</p>

<h1 align="center">/ VARKYRO</h1>

<p align="center">
  <strong>Email Infrastructure. Built for the World.</strong><br />
  Developer-first platform for transactional email, SMTP relay, real DNS verification, durable PostgreSQL queues, signed webhooks, inbound routing, and truthful delivery analytics.
</p>

<p align="center">
  <a href="https://varkyro.com"><strong>Website (varkyro.com)</strong></a> ·
  <a href="./docs/API.md"><strong>API Reference</strong></a> ·
  <a href="./docs/ARCHITECTURE.md"><strong>Architecture</strong></a> ·
  <a href="./docs/DEVELOPER_SETUP.md"><strong>Developer Setup</strong></a> ·
  <a href="./DEPLOYMENT.md"><strong>Deployment Guide</strong></a> ·
  <a href="./public/llms.txt"><strong>llms.txt</strong></a>
</p>

<p align="center">
  <img src="https://img.shields.io/badge/version-1.4.0-0ea5e9?style=flat-square" alt="Version 1.4.0" />
  <img src="https://img.shields.io/badge/node-%3E%3D20.0.0-22c55e?style=flat-square" alt="Node >= 20" />
  <img src="https://img.shields.io/badge/license-MIT-a855f7?style=flat-square" alt="MIT License" />
  <img src="https://img.shields.io/badge/PostgreSQL-37%20tables-3b82f6?style=flat-square" alt="PostgreSQL 37 tables" />
  <img src="https://img.shields.io/badge/OpenAPI-3.1.0-14b8a6?style=flat-square" alt="OpenAPI 3.1.0" />
</p>

---

## Portal Overview & Video

> **Media Notice:** No pre-recorded portal screen-capture video file was present in the source repository. Below is an **animated architecture & interface overview preview** generated from the repository specification (zero fabricated delivery counters or live metrics). For full high-definition playback, download [`docs/media/varkyro-portal-overview.mp4`](./docs/media/varkyro-portal-overview.mp4).

<p align="center">
  <a href="./docs/media/varkyro-portal-overview.mp4">
    <img src="./docs/media/varkyro-portal-overview.gif" alt="VARKYRO Platform Overview — click to open MP4" width="100%" />
  </a>
</p>

<details>
<summary><strong>How to embed a live screen recording directly in GitHub</strong></summary>

GitHub Markdown does not play relative `.mp4` repository files inline. To replace the overview GIF above with your own interactive screen-capture video player:

1. Record a walkthrough of your live VARKYRO deployment as `.mp4` (H.264 / `yuv420p`) or `.mov`.
2. Open `README.md` in the **GitHub web editor** and drag-and-drop the `.mp4` file into this section. GitHub uploads it and inserts a hosted `https://github.com/user-attachments/assets/...` URL that renders an inline HTML5 video player.
3. Optionally commit a copy to `docs/media/varkyro-portal-demo.mp4` as a repository backup link.

</details>

---

## Why VARKYRO

VARKYRO separates **API acceptance** from **recipient mailbox delivery** and enforces strict honesty across every status screen, provider card, and metric:

- **Truthful Delivery Lifecycle:** `202 Accepted` records durable queue persistence — never inbox delivery. Messages track 10 distinct states (`accepted_by_api`, `queued`, `processing`, `deferred`, `provider_accepted`, `delivered`, `bounced`, `complained`, `failed`, `cancelled`) with monotonic transition guards so late webhooks never regress status.
- **Zero Fake Services:** Unconfigured delivery providers (Resend / SMTP), payment gateways (Razorpay / Paddle), and external datastores (Supabase / Firestore) explicitly display `Awaiting Credentials` / `Awaiting Configuration` rather than active. `test` mode captures sends in the local sandbox without claiming external delivery.
- **Single Authoritative Writable Store:** PostgreSQL is the single active source of truth (no conflicting dual writes). Optional Firebase Firestore operational mirroring runs strictly server-side via an idempotent transactional outbox (`sync_events`) gated behind explicit credentials.
- **Brand Identity:** Exact wordmark `VARKYRO` with a single diagonal white slash `/` mark (never a full V glyph).

---

## Key Features

| Area | Highlights |
| --- | --- |
| **Public Website** | Responsive dark UI (`#050505`), interactive pointer-tracking spotlight cards, interactive 3D WebGL global network globe (177 countries, all 36 India states & UTs, 8 corridors), live PostgreSQL-backed traffic dashboard, sequential 6-language simulated code editor (`Node.js`, `Python`, `PHP`, `Go`, `Java`, `Ruby`), 24 service detail pages, 50-integration compatibility directory, 7-currency pricing preview, status page, and legal pages. |
| **Email Engine & Queue** | Transactional outbox `submitEmail`, `Idempotency-Key` deduplication (including PostgreSQL `23505` race handling), `FOR UPDATE SKIP LOCKED` lease-based worker, exponential backoff + dead-letter queue, retryable live-provider failover, Resend HTTPS API + SMTP/TLS + local sandbox adapters, standalone worker mode (`npm run worker`). |
| **DNS & Deliverability** | Real public DNS lookups via `node:dns/promises` with Cloudflare DNS-over-HTTPS fallback covering **TXT ownership, DKIM, SPF, DMARC, MX, and CNAME**, syncing verified state to linked sender identities. |
| **Webhooks & Inbound** | Outbound HMAC-SHA256 signed customer webhooks (fail-closed if decryption fails, retries, dead-letter, manual replay). Inbound signed webhooks (`POST /v1/inbound/receive`), Svix-signed Resend webhooks (`±300s` replay window), and Razorpay payment webhooks (`payment.captured`, `payment.failed`). |
| **Auth, RBAC & Multi-Tenancy** | Supabase Auth (PKCE, Google & GitHub OAuth allowlist, email/password, password reset) with optional Firebase Auth fallback. Strict per-workspace tenant isolation across 6 RBAC roles (`Owner`, `Admin`, `Developer`, `Marketer`, `Billing`, `Viewer`), RFC 6238 TOTP MFA with hashed recovery codes, and session revocation. |
| **Customer Console (16 Tabs)** | Overview, Emails, Domains, Sender Identities, API Keys (scoped, SHA-256 hashed, atomic rotation), SMTP Credentials (scrypt-hashed), Templates, Contacts, Segments, Campaigns (pause/cancel mid-flight), Automations, Inbound Inbox (DOMPurify + sandboxed iframe), Suppressions, Webhooks, Analytics, Billing, Team, Audit Logs, and Settings. |
| **Admin Panel (12 Tabs)** | Overview, Workspaces, Domains, Queue Ops, Providers, Abuse Desk (global suppressions), Billing, Support, Status Incidents, Backups & DR (AES-256-GCM 29-table logical snapshots + restore drills), Architecture & Quotas (14-category ownership matrix, table size telemetry, retention pruning, outbox reconciliation), and Global Audit Log. |
| **Production Runtime** | `GET /healthz` and `GET /readyz` probes, strict CORS allowlist (never `*`), HSTS on HTTPS, immutable `/assets` caching + `no-cache` on `index.html`, graceful `SIGTERM`/`SIGINT` shutdown, Railway & Render deployment configs. |

See [`docs/FEATURES.md`](./docs/FEATURES.md) for the complete module-by-module inventory.

---

## Architecture Overview

```text
  Browser / SDK / SMTP Client
              │
              ▼
  Express 4 Server (server.ts) ──► /healthz, /readyz, /robots.txt, /sitemap.xml, /llms.txt
   ├── Static SPA (React 19 + Vite 8 + Tailwind CSS v4)
   ├── /v1/* REST API (Scoped SHA-256 API keys + durable PostgreSQL rate limits)
   ├── /api/* Console API (Supabase / Firebase bearer token + workspace RBAC)
   └── /api/admin/* Ops API (Platform admin + audited actions)
              │
              ▼  (Single Authoritative Writable Store)
  PostgreSQL 14+ (37 tables via Drizzle ORM — Supabase / Railway / Render / Cloud SQL)
   ├── Customer & Account Data (users, workspaces, domains, dns_checks, billing, audit_logs)
   ├── Durable Queue (queue_jobs with FOR UPDATE SKIP LOCKED leases)
   ├── Messaging & Events (messages, message_recipients, delivery_events, suppressions)
   └── Optional Sync Outbox (sync_events — active only when Firestore creds are set)
              │                                            │
              ▼                                            ▼ (optional, server-only)
  Worker (in-process or `npm run worker`)        Firebase Firestore Admin SDK
   ├── Resend HTTPS API (with Svix webhooks)     (deny-all client firestore.rules)
   ├── SMTP / TLS Relay (with DKIM signing)
   └── Local Sandbox (test mode only)
```

Full diagrams, the 14-category single-writable-owner registry, and data flows live in [`docs/ARCHITECTURE.md`](./docs/ARCHITECTURE.md).

---

## Quick Start

### Prerequisites

- **Node.js** `>= 20.0.0` (verified on `v22.24.0`)
- **PostgreSQL** `14+` (Supabase PostgreSQL, local Postgres, Railway, or Render)

### 1. Install Dependencies

```bash
npm install
# or
bun install
```

### 2. Configure Environment

```bash
cp .env.example .env
```

Set at minimum one PostgreSQL connection (`SUPABASE_DB_URL`, `POSTGRES_URL`, or `SQL_HOST`/`SQL_USER`/`SQL_PASSWORD`/`SQL_DB_NAME`), `APP_URL=https://varkyro.com` (or `http://localhost:3000` locally), `ADMIN_EMAILS`, and a strong 32-byte `BACKUP_ENCRYPTION_KEY`. See [`.env.example`](./.env.example) for all options.

### 3. Push the Database Schema

```bash
npm run db:push
```

If using Supabase PostgreSQL, also apply [`supabase/migrations/0001_varkyro_customer_schema.sql`](./supabase/migrations/0001_varkyro_customer_schema.sql) for Row-Level Security (RLS) policies on customer tables.

### 4. Run Locally

```bash
npm run dev
```

Open `http://localhost:3000`. Verify `GET /healthz` and `GET /readyz`.

### Available Scripts

| Script | Description |
| --- | --- |
| `npm run dev` | Start Express + Vite middleware dev server on `PORT` (default `3000`). |
| `npm run build` | Build production frontend into `dist/`. |
| `npm run start:prod` | Run production server (`NODE_ENV=production tsx server.ts`). |
| `npm run worker` | Run standalone queue worker (`scripts/worker.ts`); set `ENABLE_WORKER=false` on web. |
| `npm run db:push` | Push 37-table Drizzle schema to PostgreSQL. |
| `npm run db:generate` | Generate Drizzle SQL migration files. |
| `npm run lint` | Run TypeScript typecheck (`tsc --noEmit`). |
| `npm test` | Run automated unit test suite (`tsx --test tests/*.test.ts`). |

---

## API Example

Send an email through `POST /v1/emails` using a scoped workspace API key (`vrk_test_...` for sandbox capture, `vrk_live_...` for verified-domain live delivery):

```ts
const response = await fetch('https://varkyro.com/v1/emails', {
  method: 'POST',
  headers: {
    Authorization: `Bearer ${process.env.VARKYRO_API_KEY}`,
    'Content-Type': 'application/json',
    'Idempotency-Key': 'order-9042-receipt',
  },
  body: JSON.stringify({
    from: 'VARKYRO <noreply@yourdomain.com>',
    to: ['customer@example.com'],
    subject: 'Your order receipt #9042',
    html: '<p>Thank you for your order.</p>',
  }),
  signal: AbortSignal.timeout(10_000),
});

if (!response.ok) {
  throw new Error(`VARKYRO API error ${response.status}: ${await response.text()}`);
}

const payload = await response.json(); // HTTP 202 { id, status: "queued", ... }
console.log(payload);
```

- Live OpenAPI 3.1 schema: `GET https://varkyro.com/v1/openapi.json`
- Complete 141-route reference (plus `/healthz` and `/readyz`): [`docs/API.md`](./docs/API.md)

---

## Deployment (Railway & Render)

VARKYRO ships with ready-to-use deployment manifests:

- **Railway:** [`railway.json`](./railway.json) (`npm run build` → `npm run start:prod`, health check `/healthz`)
- **Render:** [`render.yaml`](./render.yaml) (Node 22 web blueprint, health check `/healthz`, unset `sync: false` secrets)
- **Dedicated Worker:** Set `ENABLE_WORKER=false` on the web service and run `npm run worker` in a second background service.
- **Custom Domain:** Point `https://varkyro.com` (CNAME/ALIAS/A) to your host, verify HTTPS TLS, and set `APP_URL=https://varkyro.com` and `PUBLIC_SITE_URL=https://varkyro.com`.

Follow the full step-by-step guide in [`DEPLOYMENT.md`](./DEPLOYMENT.md).

> **GitHub Repository Settings Note:** Update the repository sidebar **About → Website** field in GitHub manually to `https://varkyro.com` (GitHub does not read that sidebar field from repository files).

---

## Documentation Index

| Document | Purpose |
| --- | --- |
| [`docs/ARCHITECTURE.md`](./docs/ARCHITECTURE.md) | System map, sending pipeline, dual-store ownership, worker lifecycle |
| [`docs/API.md`](./docs/API.md) | All 141 HTTP routes (public, `/v1/*`, `/api/*`, `/api/admin/*`, webhooks) + probes |
| [`docs/DATABASE_SCHEMA.md`](./docs/DATABASE_SCHEMA.md) | All 37 PostgreSQL tables, RLS migration, Firestore mirror collections |
| [`docs/MODULES.md`](./docs/MODULES.md) | Folder-by-folder & file-by-file module guide for developers and AI assistants |
| [`docs/FEATURES.md`](./docs/FEATURES.md) | Complete inventory of 24 services, 50 integrations, console & admin tabs |
| [`docs/DEVELOPER_SETUP.md`](./docs/DEVELOPER_SETUP.md) | Local development, scripts, auth callbacks, and troubleshooting |
| [`DEPLOYMENT.md`](./DEPLOYMENT.md) | Railway, Render, PostgreSQL migration, DNS, HTTPS, and backup drills |
| [`SECURITY.md`](./SECURITY.md) | Security controls, cryptography, and vulnerability reporting |
| [`public/llms.txt`](./public/llms.txt) | Concise AI-readable site & API overview (served at `/llms.txt`) |
| [`IMPLEMENTATION_STATUS.md`](./IMPLEMENTATION_STATUS.md) | Implemented vs. awaiting-credentials vs. roadmap ledger |
| [`PRODUCTION_READINESS_REPORT.md`](./PRODUCTION_READINESS_REPORT.md) | Production readiness checks and verification results |
| [`FINAL_AUDIT_REPORT.md`](./FINAL_AUDIT_REPORT.md) | v1.4.0 branding, SEO, documentation, and security audit report |
| [`CHANGELOG.md`](./CHANGELOG.md) | Version history (`v1.0.0` → `v1.4.0`) |

---

## Security & Privacy

VARKYRO uses parameterized Drizzle ORM queries, SHA-256 hashed API keys, scrypt-hashed SMTP credentials, AES-256-GCM encryption at rest (`BACKUP_ENCRYPTION_KEY`), constant-time webhook signature verification, SSRF guards on outbound URLs/DNS, DOMPurify + sandboxed iframe email rendering, durable rate limiting, strict CORS allowlisting, and deny-all client Firestore rules. See [`SECURITY.md`](./SECURITY.md) for details and responsible disclosure instructions.

---

## License

Original VARKYRO source code is licensed under the **[MIT License](./LICENSE)**.  
Third-party packages, fonts, and datasets remain the property of their respective copyright holders and retain their original licenses — see [`THIRD_PARTY_NOTICES.md`](./THIRD_PARTY_NOTICES.md).
