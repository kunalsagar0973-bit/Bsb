# VARKYRO Repository & Module Map

This document indexes the major directories and source files in **VARKYRO v1.4.0** so human engineers and automated tools can locate modules quickly.

## Root Files

| File | Responsibility |
| --- | --- |
| `server.ts` | Express 4 HTTP server entry point. Mounts security headers, strict CORS, sensitive-path `404` blocklist, health probes (`/healthz`, `/readyz`), public/v1/app/admin routers, Vite dev middleware (in development) or static `dist/` serving (in production), optional in-process worker poller, and graceful `SIGTERM`/`SIGINT` shutdown. |
| `index.html` | HTML entry point with full favicon suite, `site.webmanifest`, canonical/Open Graph/Twitter metadata pointing to `https://varkyro.com`, `theme-color` (`#050505`), and Schema.org JSON-LD (`Organization`, `WebSite`, `SoftwareApplication`). |
| `vite.config.ts` | Vite 8 + React + Tailwind CSS v4 build configuration. Strips any internal planning-attachment folder from `dist/` after bundle completion (`closeBundle`). |
| `tsconfig.json` | Strict TypeScript compiler configuration. |
| `package.json` | Package manifest (`varkyro`, `1.4.0`, MIT license, `homepage: https://varkyro.com`, Node `>=20.0.0`, runtime & dev scripts). |
| `.env.example` | Complete environment-variable template containing zero live secrets. |
| `railway.json` | Railway Nixpacks deployment configuration (`npm run build`, `npm run start:prod`, `/healthz`). |
| `render.yaml` | Render Blueprint deployment configuration (Node 22, `/healthz`, `PUBLIC_SITE_URL=https://varkyro.com`). |
| `firestore.rules` | Optional external Firestore security rules: deny-all client access (server Admin SDK only). |
| `firestore.indexes.json` | Composite indexes for optional external Firestore email-engine mirror collections. |
| `LICENSE` | MIT License for VARKYRO original source code plus third-party attribution notice. |
| `THIRD_PARTY_NOTICES.md` | Dependency license audit table (direct runtime/dev dependencies, transitive `lightningcss` MPL-2.0, fonts, trademark disclaimer). |
| `SECURITY.md` | Vulnerability reporting process, security controls matrix, and operator checklist. |
| `README.md` | Primary repository overview, portal overview preview (GIF/MP4), quickstart, API sample, and docs index. |
| `DEPLOYMENT.md` | Railway, Render, PostgreSQL/Supabase, auth, DNS, webhook, and backup deployment guide. |
| `CHANGELOG.md` | Chronological release notes (`v1.0.0` through `v1.4.0`). |
| `IMPLEMENTATION_STATUS.md` | Truthful status ledger: implemented, tested, awaiting credentials/approvals, and roadmap. |
| `PRODUCTION_READINESS_REPORT.md` | Production verification summary and operational readiness checklist. |
| `FINAL_AUDIT_REPORT.md` | Final v1.4.0 branding, domain, SEO, asset, documentation, backend, and release-archive audit. |

## `public/` — Static Public & Crawl Assets

- `favicon.ico`, `favicon.svg`, `favicon-16x16.png`, `favicon-32x32.png` — Browser favicons featuring the single diagonal slash `/` mark.
- `apple-touch-icon.png` (180×180), `android-chrome-192x192.png`, `android-chrome-512x512.png`, `safari-pinned-tab.svg`, `site.webmanifest` — Platform and web-app icons & manifest.
- `og-image.png` (1200×630) — Open Graph and Twitter social preview card.
- `robots.txt` — Search-engine crawl directives with `Sitemap: https://varkyro.com/sitemap.xml` and private route exclusions.
- `sitemap.xml` — 87 public URLs (13 static pages, 24 service pages, 50 integration pages) under `https://varkyro.com`.
- `llms.txt` — Structured, plain-text AI-readable summary of the platform, public pages, documentation, API endpoints, and non-indexable routes.

## `docs/` — Technical Documentation & Media

- `docs/ARCHITECTURE.md` — System topology, request-to-delivery lifecycle, 14-category single-writable-owner data matrix, and graceful shutdown flow.
- `docs/API.md` — Complete HTTP endpoint reference across public routes, `/v1/*`, `/api/*`, `/api/admin/*`, webhooks, and health probes.
- `docs/DATABASE_SCHEMA.md` — All 37 PostgreSQL tables, 29-table encrypted backup coverage, Supabase RLS migration, and optional Firestore mirror allowlist.
- `docs/DEVELOPER_SETUP.md` — Local setup, environment configuration, schema push, auth setup, tests, and troubleshooting.
- `docs/FEATURES.md` — Truthful inventory of all 24 services, 50 integrations, 16 customer dashboard tabs, and 12 admin panel tabs.
- `docs/MODULES.md` — This file.
- `docs/media/varkyro-portal-overview.gif` — Inline-playable animated overview preview (960×540) for GitHub README rendering.
- `docs/media/varkyro-portal-overview.mp4` — Downloadable/watchable animated overview video (1280×720, H.264 `yuv420p`, `faststart`).

## `scripts/` & `supabase/` & `tests/`

- `scripts/worker.ts` — Standalone PostgreSQL queue worker entrypoint (`npm run worker`) for horizontal/split-process deployment.
- `supabase/migrations/0001_varkyro_customer_schema.sql` — Deployment-ready Supabase PostgreSQL customer/account schema with Row-Level Security (RLS) enabled.
- `tests/core.test.ts` — Automated unit test suite executed via Node's built-in test runner (`tsx --test tests/*.test.ts`).

## `src/db/` — Database Layer

- `src/db/config.ts` — Side-effect-free PostgreSQL pool configuration resolving `SUPABASE_DB_URL`, `POSTGRES_URL`, discrete `SQL_*`, or `PG*` with automatic TLS detection and optional `SQL_SSL_CA`.
- `src/db/index.ts` — Shared `pg.Pool` and Drizzle ORM instance.
- `src/db/schema.ts` — Canonical 37-table Drizzle PostgreSQL schema with foreign keys, unique constraints, and tenant-scoped indexes.
- `src/db/drizzle.config.ts` — Drizzle Kit CLI configuration (`db:push`, `db:generate`).

## `src/lib/` & `src/middleware/` — Auth Clients & Request Guards

- `src/lib/supabase.ts` — Browser Supabase Auth client (initialized lazily when `VITE_SUPABASE_*` or runtime `/api/public/auth-config` values are present).
- `src/lib/supabase-admin.ts` — Server-only Supabase Admin client cached by URL + key signature.
- `src/lib/firebase.ts` — Portable browser Firebase Auth client supporting `VITE_FIREBASE_*` environment variables and optional local `firebase-applet-config.json` via `import.meta.glob` (exports `auth: Auth | null`, `isFirebaseClientConfigured()`, `requireFirebaseAuth()`).
- `src/lib/firebase-admin.ts` — Server-only lazy Firebase Admin Auth/Firestore initializer (never crashes at import time when `AUTH_PROVIDER=supabase`).
- `src/lib/auth-client.ts` — Unified browser authentication facade routing calls to Supabase Auth or Firebase Auth fallback, including unconfigured-mode safety and `authFetch` bearer injection.
- `src/middleware/auth.ts` — Express authentication middleware (`requireAuth`, `requireAdmin`, workspace RBAC helpers, durable per-IP rate limiting, verified-email linking).

## `src/server/` — Backend Engines & Routers

- `src/server/email-engine.ts` — Transactional outbox `submitEmail`, idempotency-key race recovery (`23505`), monotonic `isValidMessageStatusTransition`, `FOR UPDATE SKIP LOCKED` worker loop (`runWorkerTick`, `startWorker`, `stopWorker`, `waitForWorkerIdle`), live-provider failover, event ingestion, suppression enforcement, and outbound signed customer webhooks.
- `src/server/email-providers.ts` — Provider adapter implementations (`ResendEmailProvider` with Svix ±300s timestamp & constant-time byte-length verification, `SmtpEmailProvider`, `SandboxEmailProvider`) and provider selector.
- `src/server/dns.ts` — Real DNS verification engine (`node:dns/promises` + Cloudflare DoH) checking TXT ownership, DKIM, SPF, DMARC, MX, and CNAME records.
- `src/server/backup-engine.ts` — AES-256-GCM encrypted `.vrkbak` snapshot creator (`schemaVersion: "1.1"`, 29 durable tables) and restore-drill verifier (`verified` vs `verified_ephemeral`).
- `src/server/crypto.ts` — AES-256-GCM string/buffer encryption, scrypt secret hashing, API key generation, SHA-256/HMAC helpers, RFC 6238 TOTP & recovery codes, SSRF/IP/domain/webhook URL validation, HTML-safe template rendering, and formula-safe CSV parsing/sanitization.
- `src/server/rate-limit.ts` — Durable PostgreSQL sliding/fixed-window rate limiter (`rate_limit_buckets`) with in-memory fallback helper.
- `src/server/cors.ts` — Strict origin allowlist middleware derived from `APP_URL`, `PUBLIC_SITE_URL`, and `ALLOWED_ORIGINS` (rejects wildcards `*`).
- `src/server/data-ownership.ts` — 14-category single-writable-owner registry and runtime architecture inspector (preventing split-brain dual writes).
- `src/server/firestore-engine-store.ts` — Server-only named Firestore Admin SDK store helper for optional email-engine mirroring.
- `src/server/sync-reconciler.ts` — Idempotent `sync_events` outbox dispatcher, deletion tombstones (strictly gated on `isFirestoreEngineConfigured()`), and `reconciliation_runs` recorder.
- `src/server/audit.ts` — Structured `audit_logs` writer.
- `src/server/openapi.ts` — OpenAPI 3.1 specification builder served at `GET /v1/openapi.json`.
- `src/server/routes-public.ts` — Public API endpoints (stats, status, traffic, auth-config, contact, unsubscribe, webhooks for Resend/Razorpay, inbound receive) plus dynamic `robots.txt`, `sitemap.xml`, and `llms.txt` handlers.
- `src/server/routes-v1.ts` — Versioned, API-key-authenticated `/v1/*` REST API (emails, batch, cancel, domains, API keys, webhooks, templates, OTP verify, email verify, usage, events).
- `src/server/routes-app.ts` — Session-authenticated `/api/*` customer console routes (profile, workspaces, team, MFA, domains, sender identities, messages, SMTP credentials, templates, contacts, segments, campaigns, automations, inbound, webhooks, suppressions, billing, support, analytics).
- `src/server/routes-admin.ts` — Platform-administrator `/api/admin/*` routes (overview, workspaces, domains, queue ops, providers, abuse desk, billing, support, incidents, backups/DR, architecture/reconcile/retention, global audit log).

## `src/shared/` — Isomorphic Shared Modules

- `src/shared/catalog.ts` — Canonical definitions for 9 core services, 15 additional services, 50 integrations (with honest statuses), pricing plans across 7 currencies, and overages/add-ons.
- `src/shared/auth-validation.ts` — Password strength scoring, auth form validation, `ALLOWED_OAUTH_PROVIDERS` (`['google', 'github']`), and Supabase/Firebase/expired-link error mapping.
- `src/shared/geo-data.ts` — India's 36 subdivisions (28 states + 8 union territories) and global data-corridor definitions used by the 3D globe and traffic dashboard.

## `src/` — Frontend Application

- `src/main.tsx` — React 19 entry point.
- `src/index.css` — Tailwind CSS v4 import (`@import "tailwindcss";`), dark canvas tokens, `.rgb-card`, `.spotlight-card`, `.skeleton-shimmer`, marquee, and reduced-motion styles.
- `src/App.tsx` — Client-side router, dynamic `<title>` / meta / canonical / `robots` (`noindex, nofollow` on private routes), and auth/admin guards.
- `src/context/AppContext.tsx` — Global auth session, active workspace, profile loading, and SPA navigation state.
- `src/pages/HomePage.tsx` — 12-section public landing page.
- `src/pages/PublicPages.tsx` — Products, Service Detail, Integrations, Integration Detail, Developers, Docs, Pricing, Security, Status, About, Contact, Legal (Terms/Privacy/AUP), and Unsubscribe pages.
- `src/pages/LoginPage.tsx` — Sign in, Sign up, OAuth (Google/GitHub), PKCE callback, password reset, and expired-link recovery flows.
- `src/pages/DashboardPage.tsx` — Customer console shell (16 tabs, workspace switcher, email-verification banner).
- `src/pages/AdminPage.tsx` — Platform admin console shell (12 tabs).
- `src/components/BrandMark.tsx` — Single-slash `/` logo mark, `VARKYRO` lockup, and `StatusLabel` badge helper.
- `src/components/PublicLayout.tsx` — Sticky 3-zone header, mobile navigation drawer, skip-to-content link, and accessible footer.
- `src/components/NetworkGlobe.tsx` — Continuously rotating Three.js/WebGL 3D Earth (`world-atlas`, `topojson-client`, `d3-geo`), hover/zoom country inspection, India 36-subdivision support, animated arcs, and WebGL fallback.
- `src/components/GlobalTrafficDashboard.tsx` — Live PostgreSQL-backed traffic summary synced with globe corridor selection.
- `src/components/SpotlightCard.tsx` — Pointer-tracking interactive card container (7 accent palettes, keyboard/touch accessible, zero inline JSX `style={{}}`).
- `src/components/AnimatedCodeEditor.tsx` — Looping 6-language simulated `POST /v1/emails` showcase with synchronized mock `202 Accepted` response and explicit `"Simulated code demonstration"` label.
- `src/components/CodeWindow.tsx` — Safe JSX token-based syntax highlighter with line numbers and copy button.
- `src/components/IntegrationMark.tsx` — Neutral architectural monogram marks for the 50 integration cards.
- `src/components/dashboard/DashboardCoreTabs.tsx` — Overview, Email, Domains, API Keys, SMTP, Sender Identities/Templates console views.
- `src/components/dashboard/DashboardGrowthTabs.tsx` — Campaigns, Automations, Inbound, Contacts & Segments console views.
- `src/components/dashboard/DashboardOpsTabs.tsx` — Analytics, Logs/Webhooks, Suppressions, Billing, Team, Settings console views.
- `src/components/admin/ArchitectureTab.tsx` — Admin Architecture & Quotas view (auth/store status, 14-category ownership table, sync outbox reconciliation, table sizes, retention pruning).
