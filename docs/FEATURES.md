# VARKYRO Feature & Service Inventory

This document lists every service, integration, customer console module, and platform admin module in **VARKYRO v1.4.0** with its exact, truthful readiness status from `src/shared/catalog.ts`.

> **Truthfulness Policy:** No service or integration is marked live unless its runtime path is implemented. Live outbound email delivery, live inbound MX ingress, external authentication, optional Firestore mirroring, and payment gateways require operator-supplied credentials and provider approvals.

---

## 1. Core Services (9)

| # | Service | Route | Status | Console Tab |
| --- | --- | --- | --- | --- |
| 1 | Email API | `/products/email-api` | `Implemented` | `emails` |
| 2 | SMTP Relay | `/products/smtp-relay` | `Awaiting External Setup` | `smtp` |
| 3 | Marketing & Broadcasts | `/products/marketing-broadcasts` | `Implemented` | `campaigns` |
| 4 | Inbound Email | `/products/inbound-email` | `Beta` | `inbound` |
| 5 | Email Inboxes | `/products/email-inboxes` | `Implemented` | `inbound` |
| 6 | Automations | `/products/automations` | `Implemented` | `automations` |
| 7 | Templates | `/products/templates` | `Implemented` | `templates` |
| 8 | Domains & Deliverability | `/products/domains-deliverability` | `Implemented` | `domains` |
| 9 | Developer Platform | `/products/developer-platform` | `Implemented` | `api-keys` |

## 2. Additional VARKYRO Services (15)

| # | Service | Route | Status | Console Tab |
| --- | --- | --- | --- | --- |
| 1 | VARKYRO OTP | `/products/varkyro-otp` | `Implemented` | `emails` |
| 2 | Email Verification | `/products/email-verification` | `Implemented` | `contacts` |
| 3 | Bulk Email | `/products/bulk-email` | `Implemented` | `campaigns` |
| 4 | Batch Sending | `/products/batch-sending` | `Implemented` | `emails` |
| 5 | Email Scheduler | `/products/email-scheduler` | `Implemented` | `emails` |
| 6 | Contacts Manager | `/products/contacts-manager` | `Implemented` | `contacts` |
| 7 | Audience Segments | `/products/audience-segments` | `Implemented` | `contacts` |
| 8 | Campaign Studio | `/products/campaign-studio` | `Implemented` | `campaigns` |
| 9 | Journey Builder | `/products/journey-builder` | `Implemented` | `automations` |
| 10 | Advanced Webhooks | `/products/advanced-webhooks` | `Implemented` | `webhooks` |
| 11 | Email Analytics | `/products/email-analytics` | `Implemented` | `analytics` |
| 12 | Suppression Center | `/products/suppression-center` | `Implemented` | `suppressions` |
| 13 | Reputation Monitor | `/products/reputation-monitor` | `Implemented` | `analytics` |
| 14 | Multi-Region Routing | `/products/multi-region-routing` | `Beta` | `domains` |
| 15 | Team & Access Control | `/products/team-access-control` | `Implemented` | `team` |

---

## 3. Integrations Directory (50 Entries)

Integration cards describe compatibility and readiness only — **never** official partnerships or endorsements. OAuth sign-in is strictly limited to **Google** and **GitHub**.

**Status Breakdown:**
- `Verified Compatibility`: **8**
- `REST / Webhook Compatible`: **17**
- `Awaiting Credentials`: **5**
- `Planned`: **20**

| Category | Entries |
| --- | --- |
| Identity & DNS | Google (`Verified Compatibility`), Firebase Auth (`Verified Compatibility`) |
| Identity & Developer | GitHub (`Awaiting Credentials`) |
| Enterprise | Microsoft (`Planned`) |
| Commerce & Cloud | Amazon (`Planned`) |
| Delivery Provider | Resend (`Awaiting Credentials`), Standard SMTP / TLS (`Awaiting Credentials`) |
| Payments | Razorpay (`Awaiting Credentials`), Paddle (`Awaiting Credentials`), Stripe (`REST / Webhook Compatible`) |
| Database | PostgreSQL (`Verified Compatibility`), Supabase (`REST / Webhook Compatible`) |
| Language | Node.js / TypeScript (`Verified Compatibility`), Python, Go, PHP / Laravel, Ruby / Rails, Java / Spring, Rust, C# / .NET (`REST / Webhook Compatible`) |
| Framework | Express (`Verified Compatibility`), Next.js (`REST / Webhook Compatible`) |
| DNS | Cloudflare DNS (`Verified Compatibility`), AWS Route 53 (`Verified Compatibility`) |
| Hosting | Vercel (`REST / Webhook Compatible`) |
| Commerce | WooCommerce (`REST / Webhook Compatible`), Shopify, Flipkart, Meesho, Myntra (`Planned`) |
| CRM | Zoho CRM, HubSpot, Salesforce (`Planned`) |
| Operations | Discord (`REST / Webhook Compatible`), Slack, Linear (`Planned`) |
| Automation | Make, n8n (`REST / Webhook Compatible`), Zapier (`Planned`) |
| Developer Tools | Postman (`Verified Compatibility`) |
| Observability | Sentry (`REST / Webhook Compatible`), Datadog, Grafana (`Planned`) |
| Infrastructure | Docker (`REST / Webhook Compatible`), Kubernetes (`Planned`) |
| Messaging | Twilio (`Planned`) |
| Support | Intercom, Zendesk, Freshdesk (`Planned`) |
| Productivity | Notion (`Planned`) |

---

## 4. Customer Dashboard (`/dashboard` — 16 Modules)

Protected by session authentication and workspace-scoped RBAC (`Owner`, `Admin`, `Developer`, `Marketer`, `Billing`, `Viewer`):

1. **Overview** — Workspace usage, plan quota, recent delivery states, onboarding checklist, and email-verification banner.
2. **Email / Messages** — Send/test-send form, searchable log, lifecycle status breakdown, and safe cancellation of pending/retry jobs.
3. **Domains** — Add sending domains, inspect generated TXT/DKIM/SPF/DMARC/MX/CNAME records, run live DNS verification, and manage sender identities.
4. **API Keys** — Scoped `test` / `live` keys, reveal-once secret creation, atomic rotation, and revocation.
5. **SMTP** — Workspace SMTP credential management, TLS guidance, rotation, and revocation.
6. **Templates** — Reusable HTML/text templates with variable extraction, HTML-safe rendering preview, and versioning.
7. **Campaigns** — Draft, audience/segment selection, scheduling, pause/cancel (with mid-flight status re-checks), and reporting.
8. **Automations** — Event-triggered workflow definitions, pause/resume, and execution run history.
9. **Inbound** — Inbound routes, received message inspection, and webhook forwarding configuration.
10. **Contacts & Segments** — Contact CRUD, consent metadata, formula-safe CSV import/export, and segmentation.
11. **Analytics** — Delivery funnel and workspace metrics derived from persisted PostgreSQL events.
12. **Logs & Webhooks** — Outbound webhook endpoint management, HMAC signing secret rotation, delivery attempt history, dead-letter inspection, and replay.
13. **Suppressions** — Bounce, complaint, and unsubscribe suppression center with controlled removal.
14. **Billing** — Proposed plan catalog, usage metering, invoices, and Razorpay checkout initiation (when configured).
15. **Team** — Member invitations, role assignment, and workspace audit trail.
16. **Settings** — Profile, RFC 6238 TOTP MFA with hashed recovery codes, session revocation, export, and account deactivation.

## 5. Platform Admin Panel (`/admin` — 12 Modules)

Restricted to verified accounts listed in `ADMIN_EMAILS`; administrative actions record structured `audit_logs` entries:

1. **Overview** — Global workspace, message, and queue aggregates.
2. **Workspaces** — Tenant listing, plan inspection, and status controls.
3. **Domains** — Cross-workspace domain verification inspection and suspension.
4. **Queue Ops** — Durable PostgreSQL queue inspection (`pending`, `processing`, `retry_scheduled`, `dead_letter`) and safe replay.
5. **Providers** — Resend, SMTP, and Sandbox adapter configuration status and health.
6. **Abuse Desk** — Bounce/complaint monitoring, global suppressions, and emergency domain/sending controls.
7. **Billing** — Subscription, payment, and invoice oversight.
8. **Support** — Support tickets and public contact inquiries.
9. **Incidents** — Create and resolve `status_incidents` surfaced live on `/status`.
10. **Backups & DR** — Create AES-256-GCM `.vrkbak` snapshots (`schemaVersion: "1.1"`, **29 durable tables**), download archives, and execute restore drills (`verified` vs `verified_ephemeral`).
11. **Architecture & Quotas** — Active auth backend, customer/engine store status, 14-category single-writable-owner matrix, `sync_events` outbox counts, manual reconciliation trigger, live PostgreSQL table sizes, and expired OTP/rate-limit retention pruning.
12. **Global Audit Log** — Searchable platform-wide administrative audit trail.

## 6. Live vs. Simulated vs. Awaiting Credentials

- **Live in Default Runtime (PostgreSQL)**: Public website, 3D Earth (`NetworkGlobe`), `GET /api/public/traffic` live aggregates, `GET /api/public/status` live DB latency + incidents, real DNS verification (`node:dns/promises` + Cloudflare DoH), transactional outbox & durable queue, sandbox test-mode sends (`vrk_test_*`), TOTP MFA, encrypted 29-table backups, and restore drills.
- **Explicitly Simulated**: Homepage 6-language `AnimatedCodeEditor` preview (labeled `"Simulated code demonstration"`), sandbox email captures (`providerName: "sandbox"`), and the `docs/media/varkyro-portal-overview.{gif,mp4}` animated overview preview.
- **Awaiting External Credentials / Approvals**: Supabase Auth & external Supabase Postgres cutover, optional Firebase Firestore mirror, live Resend/SMTP outbound delivery, external MX inbound relay, Razorpay/Paddle live billing, and persistent `BACKUP_ENCRYPTION_KEY` + off-site S3/R2/GCS replication.
