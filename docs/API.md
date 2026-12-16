# VARKYRO API Reference

Official website: [https://varkyro.com](https://varkyro.com)  
Base URL: `https://varkyro.com`  
OpenAPI 3.1 Specification: `GET https://varkyro.com/v1/openapi.json`  
Total routes: **141** router routes (14 public + 15 `/v1/*` + 85 `/api/*` + 27 `/api/admin/*`), plus `/healthz` and `/readyz` health probes (**143** HTTP endpoints total).

## Authentication & Common Headers

| Route Group | Authentication | Notes |
| --- | --- | --- |
| Public & SEO | None | Rate-limited via PostgreSQL where applicable. |
| Provider/Payment Webhooks | Cryptographic signature header | Verified on raw JSON body in constant time. |
| `/v1/*` | `Authorization: Bearer vrk_test_...` or `vrk_live_...` (or `X-Api-Key`) | Scoped per workspace; SHA-256 hashed at rest. |
| `/api/*` | `Authorization: Bearer <supabase-or-firebase-jwt>` | Optional `X-Workspace-Id: <uuid>` (or `?workspaceId=`). |
| `/api/admin/*` | Same as `/api/*` + `isPlatformAdmin === true` | Server-verified via `ADMIN_EMAILS` / `users.is_platform_admin`. |

Every HTTP response includes `X-Request-Id` for correlation. Rate-limited responses return HTTP `429` with `Retry-After`.

---

## 1. Operational Probes (`server.ts`)

| Method | Path | Description |
| --- | --- | --- |
| `GET` | `/healthz` | Liveness probe (no DB hit). Returns `200` when healthy, `503` during graceful shutdown. |
| `GET` | `/readyz` | Readiness probe (`SELECT 1` with 2.5s timeout). Returns `200` with database provider label and latency, or `503`. |

---

## 2. Public, SEO & Webhook Routes (`src/server/routes-public.ts`)

| Method | Path | Auth / Rate Limit | Description |
| --- | --- | --- | --- |
| `GET` | `/api/public/stats` | Public | Live PostgreSQL aggregate counts (users, workspaces, verified domains, messages by state). |
| `GET` | `/api/public/traffic` | Public (60/min) | Live traffic totals & corridor breakdown (`?range=1h\|24h\|7d\|30d\|all`). |
| `GET` | `/api/public/auth-config` | Public (120/min) | Active auth backend (`supabase` or `firebase`) and OAuth allowlist (`["google","github"]`). |
| `GET` | `/api/public/status` | Public | Incident-aware component status separating VARKYRO core health from external provider/gateway setup. |
| `POST` | `/api/public/contact` | Public (10/10min) | Submit a contact inquiry (persisted to `contact_inquiries`). |
| `GET` | `/api/public/unsubscribe/:token` | Public (30/min) | Unsubscribe a contact and insert into workspace `suppressions`. |
| `POST` | `/api/public/unsubscribe/:token` | Public (30/min) | RFC 8058 one-click unsubscribe. |
| `GET` | `/v1/openapi.json` | Public | OpenAPI 3.1.0 JSON schema anchored at `PUBLIC_SITE_URL` (`https://varkyro.com`). |
| `POST` | `/v1/webhooks/provider/resend` | Svix (`±300s`) | Ingest signed Resend delivery lifecycle webhooks (`email.sent`, `delivered`, `delivery_delayed`, `bounced`, `complained`, `failed`). |
| `POST` | `/v1/inbound/receive` | `X-Varkyro-Inbound-Signature` (HMAC-SHA256) | Ingest parsed inbound email payload for a verified receiving domain. |
| `POST` | `/v1/webhooks/payment/razorpay` | `X-Razorpay-Signature` (HMAC-SHA256) | Reconcile `payment.captured` (activates plan/quota) and `payment.failed` (marks invoice/payment failed without altering plan). |
| `GET` | `/robots.txt` | Public | Crawler rules allowing public pages and disallowing private/auth/API routes. |
| `GET` | `/sitemap.xml` | Public | XML sitemap listing all 87 public URLs (13 static + 24 services + 50 integrations). |
| `GET` | `/llms.txt` | Public | Structured AI-readable project overview (served from `public/llms.txt`). |

---

## 3. Versioned REST API — `/v1/*` (`src/server/routes-v1.ts`)

| Method | Path | Scope / Notes | Description |
| --- | --- | --- | --- |
| `POST` | `/v1/emails` | `emails:send` | Queue a single email (supports `Idempotency-Key`, templates, scheduling). Returns `202`. |
| `POST` | `/v1/emails/batch` | `emails:send` | Submit up to 50 emails in one request with per-item outcomes. |
| `GET` | `/v1/emails` | `emails:read` | List workspace messages. |
| `GET` | `/v1/emails/:id` | `emails:read` | Fetch message status, recipients, and event timeline. |
| `POST` | `/v1/emails/:id/cancel` | `emails:send` (60/min) | Cancel a queued/scheduled email (cancels `pending` and `retry_scheduled` jobs). |
| `POST` | `/v1/domains` | `domains:write` (30/min) | Register a domain and generate unique ownership/DKIM/SPF/DMARC/MX records. |
| `GET` | `/v1/domains/:id/dns` | `domains:read` (120/min) | Read required DNS records and historical verification checks. |
| `POST` | `/v1/domains/:id/verify` | `domains:write` (20/min) | Run real public DNS checks and sync linked non-disabled `sender_identities`. |
| `POST` | `/v1/api-keys` | `api_keys:write` (20/min) | Issue a scoped API key (plaintext revealed once). |
| `POST` | `/v1/webhooks` | `webhooks:write` (20/min) | Register an SSRF-validated HMAC-signed webhook endpoint. |
| `POST` | `/v1/otp/send` | `otp:send` | Generate and queue a hashed transactional 6-digit OTP email. |
| `POST` | `/v1/otp/verify` | `otp:verify` (30/min) | Verify a one-time passcode with attempt limiting. |
| `POST` | `/v1/verify-email` | `verify:read` (60/min) | Non-invasive syntax, disposable-domain, and MX risk check. |
| `GET` | `/v1/usage` | `usage:read` | Current billing-period usage ledger and workspace quota. |
| `GET` | `/v1/events` | `events:read` | Chronological delivery and webhook event history. |

---

## 4. Authenticated Customer Console API — `/api/*` (`src/server/routes-app.ts`)

All routes require a valid session token (`requireAuth`, 240/min per IP). Workspace-scoped routes enforce membership and role via `requireWorkspace`.

- **Profile, MFA & Workspaces:** `GET /me`, `PATCH /me`, `GET /me/sessions`, `POST /me/sessions/:id/revoke`, `POST /me/mfa/setup`, `POST /me/mfa/verify`, `POST /me/mfa/disable`, `GET /me/export`, `POST /me/delete`, `POST /workspaces`, `PATCH /workspaces/current`, `GET /overview`, `POST /worker/drain`.
- **Emails & OTP:** `GET /emails`, `GET /emails/:id`, `POST /emails/send`, `POST /emails/:id/cancel`, `POST /emails/:id/retry`, `POST /otp/send`, `POST /otp/verify`.
- **Domains & Sender Identities:** `GET /domains`, `POST /domains`, `GET /domains/:id`, `POST /domains/:id/verify`, `DELETE /domains/:id`, `GET /sender-identities`, `POST /sender-identities`, `DELETE /sender-identities/:id`.
- **Credentials:** `GET /api-keys`, `POST /api-keys`, `POST /api-keys/:id/revoke`, `POST /api-keys/:id/rotate`, `GET /smtp-credentials`, `POST /smtp-credentials`, `POST /smtp-credentials/:id/revoke`, `POST /smtp-credentials/test`.
- **Templates:** `GET /templates`, `POST /templates`, `PATCH /templates/:id`, `DELETE /templates/:id`.
- **Contacts, Segments & Verification:** `GET /contacts`, `POST /contacts`, `POST /contacts/import`, `GET /contacts/export`, `DELETE /contacts/:id`, `POST /verify-email`, `GET /segments`, `POST /segments`, `DELETE /segments/:id`.
- **Campaigns & Automations:** `GET /campaigns`, `POST /campaigns`, `POST /campaigns/:id/send`, `POST /campaigns/:id/pause`, `POST /campaigns/:id/cancel`, `DELETE /campaigns/:id`, `GET /automations`, `POST /automations`, `PATCH /automations/:id`, `POST /automations/:id/run`, `DELETE /automations/:id`.
- **Inbound, Suppressions & Webhooks:** `GET /inbound`, `POST /inbound/test-ingest`, `PATCH /inbound/:id`, `DELETE /inbound/:id`, `GET /suppressions`, `POST /suppressions`, `DELETE /suppressions/:id`, `GET /webhooks`, `POST /webhooks`, `PATCH /webhooks/:id`, `DELETE /webhooks/:id`, `POST /webhooks/:id/test`, `POST /webhook-attempts/:id/replay`.
- **Observability, Billing, Team & Support:** `GET /events`, `GET /analytics`, `GET /billing`, `PATCH /billing/settings`, `POST /billing/checkout`, `GET /team`, `POST /team/invite`, `PATCH /team/:id`, `DELETE /team/:id`, `GET /audit-logs`, `GET /support`, `POST /support`.

---

## 5. Platform Admin API — `/api/admin/*` (`src/server/routes-admin.ts`)

Requires `requireAuth` + `requireAdmin`.

- **Overview & Entities:** `GET /overview`, `GET /workspaces`, `PATCH /workspaces/:id`, `GET /domains`, `PATCH /domains/:id`, `GET /billing`, `GET /audit-logs`.
- **Queue & Providers:** `GET /queue`, `POST /queue/:id/replay`, `POST /queue/:id/cancel`, `POST /queue/drain`, `GET /providers`, `PATCH /providers/:id`.
- **Abuse, Support & Incidents:** `GET /abuse`, `POST /abuse/global-suppression`, `GET /support`, `PATCH /support/:id`, `PATCH /inquiries/:id`, `GET /incidents`, `POST /incidents`, `PATCH /incidents/:id`.
- **Backups & Architecture:** `GET /backups`, `POST /backups`, `POST /backups/:id/drill`, `GET /architecture`, `POST /architecture/reconcile`, `POST /retention/run`.
