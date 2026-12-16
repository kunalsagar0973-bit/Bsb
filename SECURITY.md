# Security Policy — VARKYRO

Official website: [https://varkyro.com](https://varkyro.com)  
Security overview page: [https://varkyro.com/security](https://varkyro.com/security)

## Reporting a Vulnerability

If you discover a security vulnerability in VARKYRO, please report it responsibly **without** opening a public GitHub issue with exploit details:

- Use **GitHub Private Vulnerability Reporting** (if enabled on the repository), or
- Submit a private notice through [https://varkyro.com/contact](https://varkyro.com/contact) with the topic `security`.

Include steps to reproduce, affected endpoint/file, impact assessment, and any suggested fix.

## Implemented Security Controls

| Layer | Control | Implementation |
| --- | --- | --- |
| **Authentication** | Supabase Auth (PKCE, verified server-side via Admin SDK) with optional Firebase Auth fallback. OAuth strictly limited to Google & GitHub. | `src/middleware/auth.ts`, `src/lib/auth-client.ts`, `src/lib/supabase-admin.ts`, `src/lib/firebase-admin.ts` |
| **Account Linking** | Existing accounts are linked by email **only** when the identity provider confirms `emailVerified === true`. | `src/middleware/auth.ts` (`syncFirebaseUser`) |
| **MFA** | Optional RFC 6238 TOTP authenticator-app MFA with AES-256-GCM encrypted secret and SHA-256 hashed one-time recovery codes. | `src/server/crypto.ts`, `src/server/routes-app.ts` |
| **Tenant Isolation & RBAC** | Every workspace query is scoped by `workspaceId` after server-side membership and 6-role (`Owner`, `Admin`, `Developer`, `Marketer`, `Billing`, `Viewer`) validation. | `src/middleware/auth.ts` (`requireWorkspace`) |
| **API Keys** | Prefixed `vrk_test_` / `vrk_live_`, revealed once, stored strictly as SHA-256 hashes, scoped to a canonical allowlist, with atomic transactional rotation and revocation. | `src/server/crypto.ts`, `src/middleware/auth.ts`, `src/server/routes-app.ts` |
| **SMTP Credentials** | Passwords hashed with `crypto.scrypt` and unique random salts; verified in constant time. | `src/server/crypto.ts` |
| **Encryption at Rest** | AES-256-GCM (`v1:` envelope for strings, `VRK1` header for `.vrkbak` buffers) backed by `BACKUP_ENCRYPTION_KEY`. Protects DKIM private keys, webhook signing secrets, MFA secrets, and backup snapshots. | `src/server/crypto.ts`, `src/server/backup-engine.ts` |
| **Webhook Verification** | Constant-time signature checks (`crypto.timingSafeEqual` with UTF-8 byte-length comparison) on raw request bodies. Resend Svix webhooks also enforce a `±300s` replay window. Outbound customer webhooks are HMAC-SHA256 signed and fail closed if the stored secret cannot be decrypted. | `src/server/email-providers.ts`, `src/server/routes-public.ts`, `src/server/email-engine.ts` |
| **SSRF & Outbound URL Guards** | Customer webhook URLs and DNS lookup hosts reject private/loopback/link-local/metadata IP ranges (`127.0.0.0/8`, `10/8`, `169.254/16`, `172.16/12`, `192.168/16`, `::1`), `.internal`/`.localhost`, embedded credentials, and non-HTTP(S) protocols. | `src/server/crypto.ts` |
| **HTML & CSV Safety** | Untrusted HTML email previews are sanitized with `DOMPurify` (forbidding scripts, iframes, forms, event handlers) and rendered inside a `sandbox=""` iframe. CSV exports neutralize formula prefixes (`=`, `+`, `-`, `@`). | `src/components/BrandMark.tsx`, `src/server/crypto.ts` |
| **Durable Rate Limiting** | PostgreSQL-backed sliding-window/bucket counters (`rate_limit_buckets`) on authentication, `/v1/*` routes, public contact, unsubscribe, traffic, and auth-config endpoints. | `src/server/rate-limit.ts` |
| **CORS & HTTP Headers** | Strict allowlist from `APP_URL`, `PUBLIC_SITE_URL`, and `ALLOWED_ORIGINS` (wildcards `*` rejected, `Vary: Origin` always sent). `X-Content-Type-Options: nosniff`, `Referrer-Policy`, `Permissions-Policy`, `X-Request-Id`, and production `Strict-Transport-Security` (HSTS). | `src/server/cors.ts`, `server.ts` |
| **Static Archive Protection** | Requests for `*.zip`, `*.vrkbak`, `.env*`, `/firebase-applet-config.json`, and internal uploaded-attachment paths (including URL-encoded paths) return `404` before static/SPA fallback. | `server.ts` |
| **Firestore Security Rules** | Client SDK read/write access is completely denied (`allow read, write: if false`). Only the server-side Firebase Admin SDK writes to the optional Firestore mirror. | `firestore.rules` |
| **SQL Injection Prevention** | All database queries use Drizzle ORM parameterized builders or tagged `sql` templates. | `src/server/*`, `src/middleware/*` |
| **Secrets Hygiene** | All server secrets (`SUPABASE_SERVICE_ROLE_KEY`, `BACKUP_ENCRYPTION_KEY`, `FIREBASE_PRIVATE_KEY`, `RESEND_API_KEY`, `SMTP_PASS`, payment secrets) live strictly in server environment variables and are never prefixed with `VITE_`. | `.env.example`, `.gitignore` |

## Operator Production Checklist

- Always set a strong, persistent 32-byte `BACKUP_ENCRYPTION_KEY` in production (without it, encrypted snapshots and newly generated DKIM/webhook/MFA secrets will not survive restarts).
- Set `ADMIN_EMAILS` explicitly to verified administrator email addresses.
- Set `APP_URL=https://varkyro.com` (and `PUBLIC_SITE_URL=https://varkyro.com`) behind HTTPS TLS.
- Deploy `firestore.rules` and apply `supabase/migrations/0001_varkyro_customer_schema.sql` before enabling those external stores.
