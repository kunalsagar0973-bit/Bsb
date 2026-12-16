export type ServiceStatus = 'Implemented' | 'Beta' | 'Awaiting External Setup' | 'Planned';

export interface ServiceDefinition {
  slug: string;
  index: number;
  group: 'core' | 'additional';
  name: string;
  shortDescription: string;
  status: ServiceStatus;
  dashboardTab?: string;
  apiEndpoints: string[];
  whoItIsFor: string;
  howItWorks: string[];
  inputsOutputs: { input: string; output: string; limits: string };
  setupRequirements: string[];
  pricingImpact: string;
  errorsAndRetries: string;
  securityNotes: string;
}

export const CORE_SERVICES: ServiceDefinition[] = [
  {
    slug: 'email-api',
    index: 1,
    group: 'core',
    name: 'Email API',
    shortDescription: 'Authenticated REST send endpoint with validation, idempotency keys, quota checks, and full event logs.',
    status: 'Implemented',
    dashboardTab: 'emails',
    apiEndpoints: ['POST /v1/emails', 'GET /v1/emails', 'GET /v1/emails/:id', 'POST /v1/emails/:id/cancel'],
    whoItIsFor: 'Backend engineers sending OTPs, receipts, password resets, and operational alerts.',
    howItWorks: [
      'Authenticate scoped workspace API key and resolve test or live environment.',
      'Validate payload schema, sender domain verification (live), recipient suppression, and monthly quota.',
      'Check idempotency key and persist message + recipient rows + durable queue job inside one PostgreSQL transaction.',
      'Sending worker claims job with a lease, routes through the configured provider adapter, and records distinct delivery events.',
    ],
    inputsOutputs: {
      input: 'JSON payload: from, to (string or array), cc, bcc, subject, html/text or templateId + variables, replyTo, scheduledFor, tags.',
      output: 'Message UUID, initial state (accepted_by_api or queued), request ID, and recipient count.',
      limits: 'Up to 50 recipients per single request; 256 KB body size limit; scoped per-workspace rate limits.',
    },
    setupRequirements: ['Workspace API key with emails:send scope.', 'Verified sending domain and configured SMTP or Resend adapter for live delivery.'],
    pricingImpact: 'Counts 1 email send per accepted recipient submission in the append-only usage ledger. Internal retries are never billed twice.',
    errorsAndRetries: 'Validation and 4xx policy rejections fail immediately without retry. Transient 429/5xx/network provider failures retry with exponential backoff and jitter up to 5 attempts before dead-letter.',
    securityNotes: 'API keys are SHA-256 hashed at rest and revealed only once on creation. Tenant isolation is enforced on every query.',
  },
  {
    slug: 'smtp-relay',
    index: 2,
    group: 'core',
    name: 'SMTP Relay',
    shortDescription: 'Scoped SMTP credentials, TLS guidance, rotation, rate limits, and upstream relay testing.',
    status: 'Awaiting External Setup',
    dashboardTab: 'smtp',
    apiEndpoints: ['GET /api/smtp-credentials', 'POST /api/smtp-credentials', 'POST /api/smtp-credentials/:id/revoke', 'POST /api/smtp-credentials/test'],
    whoItIsFor: 'Applications, CRMs, and legacy services that integrate over standard SMTP rather than HTTP.',
    howItWorks: [
      'Generate isolated per-workspace SMTP credentials stored with scrypt password hashes.',
      'Configure your client with host, port 587 (STARTTLS) or 465 (TLS), and issued credentials.',
      'Outbound delivery uses the configured upstream SMTP/TLS provider adapter; incoming SMTP port listening requires a dedicated TCP ingress outside standard HTTP hosting.',
    ],
    inputsOutputs: {
      input: 'Credential label, environment (test/live), and per-minute rate cap.',
      output: 'Unique SMTP username and one-time revealed password plus host/port/TLS configuration.',
      limits: 'Configurable per-minute rate limit; live sending requires upstream SMTP_HOST/SMTP_USER/SMTP_PASS.',
    },
    setupRequirements: ['Configure SMTP_HOST, SMTP_PORT, SMTP_USER, and SMTP_PASS on the server for live upstream relay.', 'Dedicated TCP ingress for direct inbound SMTP client connections.'],
    pricingImpact: 'Uses the same per-recipient monthly send quota as the REST Email API.',
    errorsAndRetries: 'Upstream connection tests return real SMTP handshake diagnostics or explicit unconfigured errors.',
    securityNotes: 'Passwords are never stored in plaintext. Credentials can be rotated or revoked instantaneously.',
  },
  {
    slug: 'marketing-broadcasts',
    index: 3,
    group: 'core',
    name: 'Marketing & Broadcasts',
    shortDescription: 'Consent-verified audience selection, campaign creation, scheduling, pause/cancel, and suppression enforcement.',
    status: 'Implemented',
    dashboardTab: 'campaigns',
    apiEndpoints: ['GET /api/campaigns', 'POST /api/campaigns', 'POST /api/campaigns/:id/send', 'POST /api/campaigns/:id/pause', 'POST /api/campaigns/:id/cancel'],
    whoItIsFor: 'Product and growth teams sending product updates, newsletters, and announcements to opted-in subscribers.',
    howItWorks: [
      'Author subject, HTML, and plain-text content or load a published template.',
      'Target all subscribed contacts or a dynamic audience segment.',
      'At launch, the campaign worker excludes unsubscribed, unknown-consent, bounced, complained, and suppressed addresses automatically.',
      'Each eligible recipient is enqueued individually with an RFC 8058 unsubscribe link and List-Unsubscribe header.',
    ],
    inputsOutputs: {
      input: 'Campaign metadata, segment ID, from address, subject, HTML/text body, optional schedule timestamp.',
      output: 'Campaign record with targeted, queued, and skipped-suppressed counts.',
      limits: 'Respects remaining workspace monthly quota; pauses safely if quota is exhausted.',
    },
    setupRequirements: ['At least one contact with consentStatus = subscribed.', 'Verified domain for live sends.'],
    pricingImpact: 'Billed only for eligible, non-suppressed recipients actually queued.',
    errorsAndRetries: 'Individual recipient failures do not abort the rest of the broadcast; each message tracks its own retry lifecycle.',
    securityNotes: 'Strict opt-in enforcement. Contacts without explicit subscribed consent are automatically excluded.',
  },
  {
    slug: 'inbound-email',
    index: 4,
    group: 'core',
    name: 'Inbound Email',
    shortDescription: 'MX record guidance, authenticated inbound webhook parse pipeline, attachment metadata, and routing.',
    status: 'Beta',
    dashboardTab: 'inbound',
    apiEndpoints: ['POST /v1/inbound/receive', 'GET /api/inbound'],
    whoItIsFor: 'Support desks, reply-by-email workflows, and document ingestion pipelines.',
    howItWorks: [
      'Publish the generated MX record for your verified receiving domain.',
      'External receiving MTA or provider forwards parsed payloads to POST /v1/inbound/receive signed with HMAC-SHA256.',
      'VARKYRO verifies signature, enforces size and content limits, persists metadata and thread grouping, and triggers matching automations and customer webhooks.',
    ],
    inputsOutputs: {
      input: 'Signed JSON inbound payload: from, to, subject, text, html, headers, attachments metadata.',
      output: 'Stored inbound message UUID, matched domain ID, and emitted inbound_received event.',
      limits: 'Maximum 5 MB JSON payload; raw binary attachment storage requires private S3-compatible object storage.',
    },
    setupRequirements: ['Domain added with inbound or both purpose and MX record pointed to your receiving MTA.', 'INBOUND_WEBHOOK_SECRET configured on the server.'],
    pricingImpact: 'Tracked separately under the inbound_email usage metric.',
    errorsAndRetries: 'Invalid signatures or unknown recipient domains are rejected with explicit HTTP 401/404 status codes.',
    securityNotes: 'Untrusted inbound HTML is sanitized with DOMPurify and rendered inside a sandboxed iframe with scripts disabled.',
  },
  {
    slug: 'email-inboxes',
    index: 5,
    group: 'core',
    name: 'Email Inboxes',
    shortDescription: 'Searchable workspace inbox for received inbound messages, read/unread state, headers, and safe HTML viewing.',
    status: 'Implemented',
    dashboardTab: 'inbound',
    apiEndpoints: ['GET /api/inbound', 'PATCH /api/inbound/:id', 'DELETE /api/inbound/:id'],
    whoItIsFor: 'Operations and engineering teams inspecting incoming replies without leaving VARKYRO.',
    howItWorks: [
      'Lists inbound messages scoped strictly to the active workspace, ordered newest first.',
      'Supports full-text search across sender, recipient, and subject.',
      'Displays raw headers, attachment metadata, spam verdict, plain text, and sandboxed HTML preview.',
    ],
    inputsOutputs: {
      input: 'Search query, read filter, or message ID.',
      output: 'Paginated inbound message rows and safe detail view.',
      limits: 'Retention follows workspace retentionDays policy (default 30 days).',
    },
    setupRequirements: ['Inbound Email pipeline receiving payloads (or workspace test ingestion endpoint in test mode).'],
    pricingImpact: 'Included with Inbound Email metering.',
    errorsAndRetries: 'Standard database error handling with sanitized responses.',
    securityNotes: 'Attachments are never exposed via public predictable URLs. HTML cannot execute scripts or make network requests.',
  },
  {
    slug: 'automations',
    index: 6,
    group: 'core',
    name: 'Automations',
    shortDescription: 'Event-triggered multi-step workflows with conditions, delays, pause/resume, and execution history.',
    status: 'Implemented',
    dashboardTab: 'automations',
    apiEndpoints: ['GET /api/automations', 'POST /api/automations', 'PATCH /api/automations/:id', 'POST /api/automations/:id/run'],
    whoItIsFor: 'Developers and lifecycle teams automating onboarding sequences, bounce reactions, and inbound triage.',
    howItWorks: [
      'Define a trigger (contact_created, inbound_received, message_bounced, event_received, or manual).',
      'Chain ordered steps: send_template, send_email, condition, delay, or webhook notification.',
      'When triggered, the automation engine evaluates conditions and logs every step outcome into automation_runs.',
    ],
    inputsOutputs: {
      input: 'Workflow name, trigger type, ordered step definitions, and active/paused status.',
      output: 'Execution run records with per-step status, detail, and timestamps.',
      limits: 'Up to 20 steps per workflow; delay steps schedule a durable queue job rather than blocking memory.',
    },
    setupRequirements: ['Toggle workflow status to active to react automatically, or trigger manually to verify logic.'],
    pricingImpact: 'Tracked separately under automation_run metric; emails sent by steps count toward email quota.',
    errorsAndRetries: 'Step failures mark the run failed with explicit error details and leave prior completed steps recorded.',
    securityNotes: 'Workflow conditions use strict equality/contains evaluators — never eval or dynamic code execution.',
  },
  {
    slug: 'templates',
    index: 7,
    group: 'core',
    name: 'Templates',
    shortDescription: 'Reusable HTML and text templates with {{variable}} extraction, live sandboxed preview, and versioning.',
    status: 'Implemented',
    dashboardTab: 'templates',
    apiEndpoints: ['GET /api/templates', 'POST /api/templates', 'PATCH /api/templates/:id', 'DELETE /api/templates/:id'],
    whoItIsFor: 'Teams standardizing transactional and broadcast email layouts across services.',
    howItWorks: [
      'Write subject, HTML, and optional plain-text bodies with mustache-style {{variable_name}} placeholders.',
      'VARKYRO extracts variable keys automatically and validates/escapes substituted values at render time.',
      'Each edit increments the template version counter; publish when ready for API and campaign use.',
    ],
    inputsOutputs: {
      input: 'Template name, slug, subject, HTML body, text body, draft/published status.',
      output: 'Versioned template record with extracted variable list.',
      limits: 'Max 256 KB per template body; unique slug per workspace.',
    },
    setupRequirements: ['None — ready immediately inside the dashboard.'],
    pricingImpact: 'Included on all plans at no extra charge.',
    errorsAndRetries: 'Duplicate slugs return HTTP 409; missing template IDs on send return HTTP 404.',
    securityNotes: 'Template variables are HTML-escaped when rendered into HTML bodies to prevent injection.',
  },
  {
    slug: 'domains-deliverability',
    index: 8,
    group: 'core',
    name: 'Domains & Deliverability',
    shortDescription: 'Per-workspace domain onboarding, RSA-2048 DKIM key generation, real DNS resolution, and SPF/DMARC/MX checks.',
    status: 'Implemented',
    dashboardTab: 'domains',
    apiEndpoints: ['POST /v1/domains', 'GET /v1/domains/:id/dns', 'POST /v1/domains/:id/verify', 'DELETE /api/domains/:id'],
    whoItIsFor: 'Domain owners authenticating outbound mail and configuring inbound MX routing.',
    howItWorks: [
      'Register a sending or inbound domain to generate a unique TXT ownership token, RSA-2048 DKIM selector/keypair, SPF record, DMARC policy, and MX target.',
      'Publish the generated records at your DNS provider.',
      'Click Verify to execute real authoritative/public DNS lookups (Node resolver + DNS-over-HTTPS fallback).',
      'Every check persists expected value, observed value, resolver, latency, and timestamp. A domain becomes Verified only when required checks genuinely pass.',
    ],
    inputsOutputs: {
      input: 'Valid public domain hostname, purpose (sending/inbound/both), and region.',
      output: 'Exact DNS record table plus historical dns_checks rows with pass/fail/warning verdicts.',
      limits: 'Rejects IP addresses, localhost, internal TLDs, and private ranges.',
    },
    setupRequirements: ['DNS host access to publish TXT/MX records.'],
    pricingImpact: 'Included in base workspace; extra domain packs listed on the Pricing page.',
    errorsAndRetries: 'NXDOMAIN and timeouts are recorded as fail/warning with actionable instructions — never auto-passed.',
    securityNotes: 'DKIM private keys are encrypted at rest with AES-256-GCM. DNS lookups guard against internal network probing.',
  },
  {
    slug: 'developer-platform',
    index: 9,
    group: 'core',
    name: 'Developer Platform',
    shortDescription: 'Scoped API keys, test/live environment isolation, event logs, webhook signing, and OpenAPI schema.',
    status: 'Implemented',
    dashboardTab: 'api-keys',
    apiEndpoints: ['POST /v1/api-keys', 'GET /v1/usage', 'GET /v1/events', 'GET /v1/openapi.json'],
    whoItIsFor: 'Engineers integrating VARKYRO into CI/CD, microservices, and backend platforms.',
    howItWorks: [
      'Create test (`vrk_test_...`) or live (`vrk_live_...`) API keys with least-privilege scopes.',
      'Inspect live REST documentation, copy cURL/Node/Python examples matching real routes, and stream delivery events.',
      'Download the generated OpenAPI JSON specification served directly from the running backend.',
    ],
    inputsOutputs: {
      input: 'Key name, environment, and scope array (emails:send, emails:read, domains:manage, webhooks:manage, otp:manage, events:read).',
      output: 'One-time full secret key on creation; prefix-only metadata thereafter.',
      limits: 'Unpublished external SDK packages are honestly labeled Planned; REST & cURL work directly today.',
    },
    setupRequirements: ['Workspace member with Developer, Admin, or Owner role.'],
    pricingImpact: 'API calls are recorded in the usage ledger; no hidden per-key fees.',
    errorsAndRetries: 'Consistent JSON error envelope with error code, message, and X-Request-Id header.',
    securityNotes: 'Only SHA-256 hashes of API keys are stored in PostgreSQL. Revocation takes effect immediately.',
  },
];

export const ADDITIONAL_SERVICES: ServiceDefinition[] = [
  {
    slug: 'varkyro-otp',
    index: 1,
    group: 'additional',
    name: 'VARKYRO OTP',
    shortDescription: 'Transactional one-time passcode generation, hashed storage, expiry, attempt limits, and verification API.',
    status: 'Implemented',
    dashboardTab: 'emails',
    apiEndpoints: ['POST /v1/otp/send', 'POST /v1/otp/verify'],
    whoItIsFor: 'Apps requiring email-based verification codes without hand-rolling token security.',
    howItWorks: [
      'Generates a cryptographically random 6-digit numeric OTP using node:crypto.',
      'Stores only the SHA-256 hash, 10-minute expiry, and 5-attempt cap in PostgreSQL (enforces 45-second resend cooldown).',
      'Enqueues a transactional email through the standard VARKYRO send pipeline and returns the message ID.',
    ],
    inputsOutputs: { input: 'recipient, from, purpose, optional ttlSeconds.', output: 'otpId, expiresAt, messageId (code is never returned in live mode).', limits: '45s resend cooldown; max 5 verification attempts per code.' },
    setupRequirements: ['Configured live email provider for external inbox delivery.'],
    pricingImpact: 'Counts 1 otp_send metric and 1 email_send when delivered.',
    errorsAndRetries: 'Expired, exhausted, or mismatched codes return clean HTTP 400 without leaking valid tokens.',
    securityNotes: 'Constant-time SHA-256 hash comparison. Does not bypass VARKYRO or customer identity systems.',
  },
  {
    slug: 'email-verification',
    index: 2,
    group: 'additional',
    name: 'Email Verification',
    shortDescription: 'Non-invasive syntax, disposable-domain, role-account, and live DNS MX record risk checks.',
    status: 'Implemented',
    dashboardTab: 'contacts',
    apiEndpoints: ['POST /v1/verify-email'],
    whoItIsFor: 'Teams reducing bounce risk before importing contacts or sending campaigns.',
    howItWorks: [
      'Validates RFC-style email syntax and rejects malformed addresses.',
      'Checks against known disposable/temporary domain lists and role-based prefixes (admin@, noreply@).',
      'Performs a real public DNS MX lookup to confirm the domain advertises mail exchangers.',
    ],
    inputsOutputs: { input: '{ email: string }', output: 'syntaxValid, hasMx, mxHosts, isDisposable, isRoleAccount, riskLevel (low/medium/high), honestyNote.', limits: 'Does not probe private networks or claim mailbox-level existence without provider verification.' },
    setupRequirements: ['None — uses real server-side DNS resolution.'],
    pricingImpact: 'Logged under email_verify usage metric.',
    errorsAndRetries: 'DNS lookup timeouts return unknown MX state rather than falsely asserting valid or invalid.',
    securityNotes: 'Never claims 100% deliverability certainty. Strict non-invasive passive DNS checks only.',
  },
  {
    slug: 'bulk-email',
    index: 3,
    group: 'additional',
    name: 'Bulk Email',
    shortDescription: 'High-volume consent-enforced sending with automatic batching, suppression checks, and quota guards.',
    status: 'Implemented',
    dashboardTab: 'campaigns',
    apiEndpoints: ['POST /api/campaigns/:id/send'],
    whoItIsFor: 'Verified senders delivering large opted-in announcements safely.',
    howItWorks: ['Processes eligible subscribed contacts in bounded batches through the durable queue worker.', 'Automatically skips suppressed or unsubscribed contacts and halts cleanly on quota exhaustion.'],
    inputsOutputs: { input: 'Campaign ID and segment filter.', output: 'Targeted, queued, and skipped counts.', limits: 'Subject to workspace quota and Acceptable Use Policy.' },
    setupRequirements: ['Verified domain, explicit subscriber consent, and configured delivery provider for live sends.'],
    pricingImpact: 'Billed per queued recipient against monthly plan quota.',
    errorsAndRetries: 'Retries are isolated per recipient message.',
    securityNotes: 'Anti-spam policy enforced. Unsolicited bulk sending is prohibited.',
  },
  {
    slug: 'batch-sending',
    index: 4,
    group: 'additional',
    name: 'Batch Sending',
    shortDescription: 'Single REST request to submit multiple distinct emails with per-item validation and idempotent tracking.',
    status: 'Implemented',
    dashboardTab: 'emails',
    apiEndpoints: ['POST /v1/emails/batch'],
    whoItIsFor: 'Backends dispatching bursts of individualized transactional notifications.',
    howItWorks: ['Accepts up to 50 email objects in one HTTP call.', 'Validates and persists each item independently, returning partial-success outcomes with per-item IDs or errors.'],
    inputsOutputs: { input: '{ messages: EmailPayload[] } (max 50).', output: 'Array of per-item accepted/rejected results.', limits: 'Max 50 items per batch call.' },
    setupRequirements: ['API key with emails:send scope.'],
    pricingImpact: 'Only accepted recipients increment the usage ledger.',
    errorsAndRetries: 'Invalid items do not block valid sibling items in the batch.',
    securityNotes: 'Each item can carry its own idempotencyKey for safe client retries.',
  },
  {
    slug: 'email-scheduler',
    index: 5,
    group: 'additional',
    name: 'Email Scheduler',
    shortDescription: 'Schedule messages and campaigns for future ISO-8601 timestamps with cancellation before send.',
    status: 'Implemented',
    dashboardTab: 'emails',
    apiEndpoints: ['POST /v1/emails (with scheduledFor)', 'POST /v1/emails/:id/cancel'],
    whoItIsFor: 'Applications sending reminders, timed digests, and timezone-aware notifications.',
    howItWorks: ['Stores scheduledFor in UTC on the message and sets runAt on the durable queue job.', 'Workers skip the job until runAt <= NOW(). Cancel anytime before a worker claims the lease.'],
    inputsOutputs: { input: 'ISO-8601 scheduledFor timestamp (up to 30 days ahead).', output: 'Queued message with scheduled timestamp and cancellable state.', limits: 'Cancellation is only guaranteed before worker lease acquisition.' },
    setupRequirements: ['None — built directly into the Email API and durable queue.'],
    pricingImpact: 'Cancelled scheduled messages do not incur additional delivery attempts.',
    errorsAndRetries: 'Past timestamps execute immediately on the next worker poll.',
    securityNotes: 'Timestamps are validated and normalized to UTC on the server.',
  },
  {
    slug: 'contacts-manager',
    index: 6,
    group: 'additional',
    name: 'Contacts Manager',
    shortDescription: 'Deduplicated workspace contact directory with consent metadata, CSV import/export, and deletion.',
    status: 'Implemented',
    dashboardTab: 'contacts',
    apiEndpoints: ['GET /api/contacts', 'POST /api/contacts', 'POST /api/contacts/import', 'GET /api/contacts/export', 'DELETE /api/contacts/:id'],
    whoItIsFor: 'Teams managing subscriber records with auditable consent timestamps and sources.',
    howItWorks: ['Stores unique (workspace_id, email) records with consentStatus, consentSource, consentAt, tags, and unique unsubscribe tokens.', 'Supports RFC-4180 CSV import with deduplication and formula-safe CSV export.'],
    inputsOutputs: { input: 'Contact fields or CSV payload.', output: 'Created/updated contact records and import summary.', limits: 'Up to 1,000 rows per single CSV import request.' },
    setupRequirements: ['None — ready inside the dashboard.'],
    pricingImpact: 'Included in workspace.',
    errorsAndRetries: 'Invalid email rows are skipped and reported with row-level counts.',
    securityNotes: 'CSV exports neutralize leading =, +, -, @ characters to prevent spreadsheet formula injection.',
  },
  {
    slug: 'audience-segments',
    index: 7,
    group: 'additional',
    name: 'Audience Segments',
    shortDescription: 'Dynamic rule-based filters over contacts with live membership counts and consent enforcement.',
    status: 'Implemented',
    dashboardTab: 'contacts',
    apiEndpoints: ['GET /api/segments', 'POST /api/segments', 'DELETE /api/segments/:id'],
    whoItIsFor: 'Marketers and product teams targeting tagged or consent-verified cohorts.',
    howItWorks: ['Evaluates structured filter rules (consentStatus, tag, emailContains) dynamically against PostgreSQL contacts.', 'Displays real-time matched counts without stale caches.'],
    inputsOutputs: { input: 'Segment name, description, and safe rule object.', output: 'Segment record with computed memberCount.', limits: 'Parameterized rule evaluation only; no raw SQL predicates.' },
    setupRequirements: ['Contacts stored in the workspace.'],
    pricingImpact: 'Included in workspace.',
    errorsAndRetries: 'Empty segments return count 0 cleanly.',
    securityNotes: 'Tenant-scoped queries with strict consent filtering during campaign execution.',
  },
  {
    slug: 'campaign-studio',
    index: 8,
    group: 'additional',
    name: 'Campaign Studio',
    shortDescription: 'Integrated campaign composer with template loading, live sandboxed preview, scheduling, and reports.',
    status: 'Implemented',
    dashboardTab: 'campaigns',
    apiEndpoints: ['GET /api/campaigns', 'POST /api/campaigns', 'PATCH /api/campaigns/:id'],
    whoItIsFor: 'Teams composing and verifying broadcast emails before dispatch.',
    howItWorks: ['Draft campaigns side-by-side with a real-time sandboxed HTML preview.', 'Attach a segment, inspect eligible count, schedule or send immediately, and monitor targeted vs queued vs skipped metrics.'],
    inputsOutputs: { input: 'Campaign form and HTML/text body.', output: 'Live preview and persisted campaign report.', limits: 'Same as Marketing & Broadcasts.' },
    setupRequirements: ['Verified domain for live dispatch.'],
    pricingImpact: 'Included with Marketing & Broadcasts.',
    errorsAndRetries: 'Drafts are validated before state transition to scheduled/sending.',
    securityNotes: 'Automatically appends an unsubscribe endpoint URL for compliance.',
  },
  {
    slug: 'journey-builder',
    index: 9,
    group: 'additional',
    name: 'Journey Builder',
    shortDescription: 'Structured visual step editor for event-triggered automations with branches, delays, and run inspection.',
    status: 'Implemented',
    dashboardTab: 'automations',
    apiEndpoints: ['GET /api/automations', 'POST /api/automations', 'PATCH /api/automations/:id'],
    whoItIsFor: 'Teams designing ordered email journeys without writing boilerplate queue orchestration.',
    howItWorks: ['Displays trigger node connected sequentially to ordered action/condition/delay cards.', 'Add, reorder, remove, and configure steps with immediate persistence in PostgreSQL.'],
    inputsOutputs: { input: 'Ordered AutomationStep JSON array.', output: 'Persisted workflow graph and inspectable execution trace.', limits: 'Linear and single-branch conditional flows in this release.' },
    setupRequirements: ['None — available under Automations.'],
    pricingImpact: 'Metered via automation_run usage records.',
    errorsAndRetries: 'Every step execution records status and diagnostic text.',
    securityNotes: 'No arbitrary script execution.',
  },
  {
    slug: 'advanced-webhooks',
    index: 10,
    group: 'additional',
    name: 'Advanced Webhooks',
    shortDescription: 'Endpoint management, HMAC-SHA256 signing secrets, attempt logs, exponential retries, and manual replay.',
    status: 'Implemented',
    dashboardTab: 'webhooks',
    apiEndpoints: ['POST /v1/webhooks', 'GET /api/webhooks', 'POST /api/webhooks/:id/test', 'POST /api/webhook-attempts/:id/replay'],
    whoItIsFor: 'Developers synchronizing delivery, bounce, complaint, and inbound events into their own backend.',
    howItWorks: [
      'Register an HTTPS endpoint and select subscribed event types.',
      'VARKYRO generates an encrypted signing secret (`whsec_...`) revealed once.',
      'Every delivery signs `timestamp.rawBody` with HMAC-SHA256 in the `X-Varkyro-Signature` header along with `X-Varkyro-Event-Id` for deduplication.',
      'Failed deliveries retry via durable queue with exponential backoff up to dead-letter, and can be manually replayed.',
    ],
    inputsOutputs: { input: 'Public HTTPS URL, description, event filter list.', output: 'Endpoint record, attempt logs with HTTP status & latency.', limits: 'Blocks localhost, loopback, and private/link-local IP ranges (SSRF protection).' },
    setupRequirements: ['Publicly reachable HTTPS listener on your server.'],
    pricingImpact: 'Included in workspace.',
    errorsAndRetries: '10-second HTTP timeout per attempt; up to 5 retry attempts with backoff.',
    securityNotes: 'Signing secrets encrypted at rest with AES-256-GCM. DNS & IP validation prevents internal SSRF.',
  },
  {
    slug: 'email-analytics',
    index: 11,
    group: 'additional',
    name: 'Email Analytics',
    shortDescription: 'Real aggregated counts across distinct delivery states, time ranges, and per-domain funnels.',
    status: 'Implemented',
    dashboardTab: 'analytics',
    apiEndpoints: ['GET /api/analytics'],
    whoItIsFor: 'Engineering and deliverability leads monitoring real send volume and bounce rates.',
    howItWorks: ['Queries PostgreSQL delivery_events and messages aggregates directly — never fabricated numbers.', 'Displays zero cleanly when no data exists yet, separated strictly across accepted, queued, provider_accepted, delivered, deferred, bounced, complained, and failed.'],
    inputsOutputs: { input: 'Date range (7d, 30d, 90d) and optional domain/environment filter.', output: 'Time-series buckets, funnel counts, and domain breakdown.', limits: 'Covers data within configured retention window.' },
    setupRequirements: ['None — reflects real workspace activity immediately.'],
    pricingImpact: 'Core analytics included; extended retention listed as an optional add-on.',
    errorsAndRetries: 'Returns empty zeroed series when no messages exist.',
    securityNotes: 'Strictly tenant-isolated by workspace_id.',
  },
  {
    slug: 'suppression-center',
    index: 12,
    group: 'additional',
    name: 'Suppression Center',
    shortDescription: 'Workspace and global suppression lists with reason codes, sources, timestamps, and controlled removal.',
    status: 'Implemented',
    dashboardTab: 'suppressions',
    apiEndpoints: ['GET /api/suppressions', 'POST /api/suppressions', 'DELETE /api/suppressions/:id'],
    whoItIsFor: 'Teams protecting sender reputation by blocking bounced, complained, and unsubscribed addresses.',
    howItWorks: ['Checked automatically before every send and campaign enqueue.', 'Populated automatically from hard_bounce, complaint, and unsubscribe events or manual operator additions.'],
    inputsOutputs: { input: 'Email address, reason (hard_bounce/complaint/unsubscribe/manual/policy), source.', output: 'Suppression row indexed by SHA-256 email hash.', limits: 'Global suppressions can only be managed by platform admins.' },
    setupRequirements: ['None — active automatically on all sends.'],
    pricingImpact: 'Included at no charge; suppressed recipients are never billed.',
    errorsAndRetries: 'Duplicate entries are handled idempotently.',
    securityNotes: 'Removal actions are recorded in the workspace audit log.',
  },
  {
    slug: 'reputation-monitor',
    index: 13,
    group: 'additional',
    name: 'Reputation Monitor',
    shortDescription: 'Domain authentication health, real bounce/complaint rate ratios, and threshold-based warning alerts.',
    status: 'Implemented',
    dashboardTab: 'analytics',
    apiEndpoints: ['GET /api/analytics'],
    whoItIsFor: 'Senders monitoring domain health against bounce and complaint thresholds.',
    howItWorks: ['Computes real bounce rate (>= 5% high risk) and complaint rate (>= 0.1% warning) from recorded workspace events alongside SPF/DKIM/DMARC verification states.', 'Displays Insufficient Data when send volume is zero — never fabricates a score.'],
    inputsOutputs: { input: 'Workspace messages and domains.', output: 'Per-domain auth completeness, real bounce/complaint ratios, and threshold warnings.', limits: 'External mailbox-provider reputation feeds (e.g. Gmail Postmaster) are not yet connected.' },
    setupRequirements: ['At least one sending domain and recorded delivery events.'],
    pricingImpact: 'Included.',
    errorsAndRetries: 'Always shows exact sample size alongside ratios.',
    securityNotes: 'Platform admins can throttle or suspend domains on sustained abuse thresholds.',
  },
  {
    slug: 'multi-region-routing',
    index: 14,
    group: 'additional',
    name: 'Multi-Region Routing',
    shortDescription: 'Region-tagged domains, workspaces, and provider adapter priority configuration with failover controls.',
    status: 'Beta',
    dashboardTab: 'domains',
    apiEndpoints: ['GET /api/admin/providers', 'PATCH /api/admin/providers/:id'],
    whoItIsFor: 'Global teams organizing sending domains across regions and multiple delivery providers.',
    howItWorks: ['Each workspace and domain stores a region tag (ap-south-1, ap-southeast-1, us-east-1, eu-central-1).', 'Provider adapter router picks the highest-priority enabled, configured provider matching the region (or falls back only when explicitly configured and safe).'],
    inputsOutputs: { input: 'Provider priority, enabled flag, emergency disable toggle, and region array.', output: 'Deterministic adapter selection with recorded providerName on every message.', limits: 'True multi-region routing requires deploying and configuring live credentials for multiple providers.' },
    setupRequirements: ['Multiple live delivery provider credentials configured on the server.'],
    pricingImpact: 'Depends on active upstream provider costs.',
    errorsAndRetries: 'If an adapter is emergency-disabled by an admin, jobs are routed or fail safely without duplicate sends.',
    securityNotes: 'Only platform admins can alter provider routing and emergency kill switches.',
  },
  {
    slug: 'team-access-control',
    index: 15,
    group: 'additional',
    name: 'Team & Access Control',
    shortDescription: 'Workspace invitations, six-tier RBAC (Owner, Admin, Developer, Marketer, Billing, Viewer), and audit trail.',
    status: 'Implemented',
    dashboardTab: 'team',
    apiEndpoints: ['GET /api/team', 'POST /api/team/invite', 'PATCH /api/team/:id', 'DELETE /api/team/:id', 'GET /api/audit-logs'],
    whoItIsFor: 'Organizations enforcing least-privilege access across engineering, marketing, and finance staff.',
    howItWorks: ['Assign one of six roles defined in the VARKYRO blueprint on every workspace membership.', 'Server middleware enforces role permissions on every protected route and writes mutations to audit_logs.'],
    inputsOutputs: { input: 'Member email and role.', output: 'Membership row and automatic workspace access once the invited user signs in.', limits: 'At least one Owner must remain in every workspace.' },
    setupRequirements: ['Invited members sign in using the same email address via Google OAuth or configured auth provider.'],
    pricingImpact: 'Core collaboration included; extra team member packs listed in Pricing.',
    errorsAndRetries: 'Unauthorized mutations return HTTP 403.',
    securityNotes: 'Every invite, role change, and removal is permanently logged with actor and timestamp.',
  },
];

export const ALL_SERVICES: ServiceDefinition[] = [...CORE_SERVICES, ...ADDITIONAL_SERVICES];

export interface PlanDefinition {
  id: string;
  name: string;
  audience: string;
  monthlyQuota: number;
  maxDomains: number;
  maxTeamMembers: number;
  retentionDays: number;
  prices: Record<string, string>;
  inrMonthly: number;
  custom?: boolean;
  highlights: string[];
}

export const PLANS: PlanDefinition[] = [
  {
    id: 'free',
    name: 'Free',
    audience: 'For prototyping and sandbox verification',
    monthlyQuota: 1000,
    maxDomains: 1,
    maxTeamMembers: 2,
    retentionDays: 7,
    inrMonthly: 0,
    prices: { INR: '₹0', USD: '$0', GBP: '£0', AED: 'AED 0', SAR: 'SAR 0', JPY: '¥0', PKR: 'PKR 0' },
    highlights: ['1,000 included monthly sends', '1 sending domain', 'Test sandbox & REST API', '7-day log retention'],
  },
  {
    id: 'starter',
    name: 'Starter',
    audience: 'For early-stage products shipping to users',
    monthlyQuota: 10000,
    maxDomains: 3,
    maxTeamMembers: 5,
    retentionDays: 30,
    inrMonthly: 1499,
    prices: { INR: '₹1,499', USD: '$29', GBP: '£25', AED: 'AED 109', SAR: 'SAR 119', JPY: '¥4,500', PKR: 'PKR 9,999' },
    highlights: ['10,000 included monthly sends', '3 sending domains', 'Webhooks, templates & OTP API', '30-day log retention'],
  },
  {
    id: 'growth',
    name: 'Growth',
    audience: 'For scaling SaaS and transactional volume',
    monthlyQuota: 50000,
    maxDomains: 10,
    maxTeamMembers: 15,
    retentionDays: 60,
    inrMonthly: 3999,
    prices: { INR: '₹3,999', USD: '$79', GBP: '£65', AED: 'AED 299', SAR: 'SAR 319', JPY: '¥11,900', PKR: 'PKR 27,999' },
    highlights: ['50,000 included monthly sends', '10 sending domains', 'Campaigns, segments & automations', '60-day log retention'],
  },
  {
    id: 'pro',
    name: 'Pro',
    audience: 'For high-throughput engineering teams',
    monthlyQuota: 150000,
    maxDomains: 25,
    maxTeamMembers: 40,
    retentionDays: 90,
    inrMonthly: 8999,
    prices: { INR: '₹8,999', USD: '$179', GBP: '£149', AED: 'AED 679', SAR: 'SAR 699', JPY: '¥26,900', PKR: 'PKR 59,999' },
    highlights: ['150,000 included monthly sends', '25 sending domains', 'Inbound email & advanced webhooks', '90-day log retention'],
  },
  {
    id: 'business',
    name: 'Business',
    audience: 'For multi-team operations with strict controls',
    monthlyQuota: 500000,
    maxDomains: 50,
    maxTeamMembers: 100,
    retentionDays: 180,
    inrMonthly: 19999,
    prices: { INR: '₹19,999', USD: '$399', GBP: '£329', AED: 'AED 1,499', SAR: 'SAR 1,499', JPY: '¥59,900', PKR: 'PKR 129,999' },
    highlights: ['500,000 included monthly sends', '50 sending domains', 'Multi-region routing controls', '180-day log retention'],
  },
  {
    id: 'enterprise',
    name: 'Enterprise',
    audience: 'For regulated volume and custom contracts',
    monthlyQuota: 1500000,
    maxDomains: 250,
    maxTeamMembers: 500,
    retentionDays: 365,
    inrMonthly: 49999,
    custom: true,
    prices: { INR: '₹49,999+', USD: 'Custom', GBP: 'Custom', AED: 'Custom', SAR: 'Custom', JPY: 'Custom', PKR: 'Custom' },
    highlights: ['Starting quota 1.5M+ sends/mo', 'Contract-based SLAs & dedicated IP', 'Custom retention & restore drills', 'Dedicated onboarding & review'],
  },
];

export const CURRENCY_MARKETS = [
  { code: 'INR', label: 'India (INR)', gateway: 'Razorpay (proposed, KYC pending)' },
  { code: 'USD', label: 'United States (USD)', gateway: 'Paddle (proposed MoR, pending)' },
  { code: 'GBP', label: 'United Kingdom (GBP)', gateway: 'Paddle (proposed MoR, pending)' },
  { code: 'AED', label: 'UAE (AED)', gateway: 'Paddle (proposed MoR, pending)' },
  { code: 'SAR', label: 'Saudi Arabia (SAR)', gateway: 'Paddle (proposed MoR, pending)' },
  { code: 'JPY', label: 'Japan (JPY)', gateway: 'Paddle (proposed MoR, pending)' },
  { code: 'PKR', label: 'Pakistan (PKR)', gateway: 'Paddle (proposed MoR, pending)' },
];

export const OVERAGE_TIERS = [
  { extra: '1,000 extra sends', price: '₹99' },
  { extra: '10,000 extra sends', price: '₹899' },
  { extra: '50,000 extra sends', price: '₹3,999' },
  { extra: '100,000 extra sends', price: '₹7,499' },
  { extra: '500,000 extra sends', price: 'Custom quote' },
];

export const ADDONS = [
  { name: 'Dedicated IP', price: '₹4,999–₹9,999 / mo', note: 'Provider and IP cost dependent' },
  { name: 'Extra domain pack', price: '₹999 / mo', note: 'Additional verified sending domains' },
  { name: 'Extended log retention', price: '₹999 / mo', note: 'Longer queryable event history' },
  { name: 'Advanced analytics', price: '₹1,499 / mo', note: 'Extended cohorts and exports' },
  { name: 'Extra team member pack', price: '₹999 / mo', note: 'Additional workspace RBAC seats' },
  { name: 'Premium support', price: '₹2,999 / mo', note: 'Priority response review' },
  { name: 'Extra automation runs', price: 'Usage-based', note: 'Beyond included monthly workflow runs' },
];

export type IntegrationStatus =
  | 'Verified Compatibility'
  | 'REST / Webhook Compatible'
  | 'Awaiting Credentials'
  | 'Planned'
  | 'Unavailable';

export interface IntegrationItem {
  slug: string;
  name: string;
  category: string;
  status: IntegrationStatus;
  summary: string;
  workflow: string;
  credentialsRequired: string[];
  setupSteps: string[];
  permissions: string;
  troubleshooting: string;
}

const rawIntegrations: Array<[string, string, IntegrationItem['status'], string]> = [
  ['google', 'Google', 'Verified Compatibility', 'OAuth sign-in via Firebase Auth and Workspace DNS/MX compatibility.'],
  ['github', 'GitHub', 'Awaiting Credentials', 'Developer login via Firebase Auth (enable GitHub provider in console) and CI/CD alert webhooks.'],
  ['microsoft', 'Microsoft', 'Planned', 'Integration-only workflow compatibility for Outlook/Azure notifications (not a login button).'],
  ['amazon', 'Amazon', 'Planned', 'Integration-only commerce and AWS SES adapter pathway (not a login button).'],
  ['resend', 'Resend', 'Awaiting Credentials', 'Built-in HTTPS delivery adapter activated by setting RESEND_API_KEY on the server.'],
  ['smtp', 'Standard SMTP / TLS', 'Awaiting Credentials', 'Built-in Nodemailer SMTP adapter activated by setting SMTP_HOST, SMTP_USER, and SMTP_PASS.'],
  ['razorpay', 'Razorpay', 'Awaiting Credentials', 'Proposed India payment gateway with server-side signature verification and webhook reconciliation.'],
  ['paddle', 'Paddle', 'Awaiting Credentials', 'Proposed international Merchant of Record for multi-currency subscriptions and taxes.'],
  ['postgresql', 'PostgreSQL', 'Verified Compatibility', 'Canonical relational source of truth powering messages, durable queues, and usage ledgers.'],
  ['nodejs', 'Node.js / TypeScript', 'Verified Compatibility', 'Direct REST API integration using native fetch with idempotency keys.'],
  ['python', 'Python', 'REST / Webhook Compatible', 'Integrate via requests or httpx against VARKYRO REST /v1 endpoints.'],
  ['nextjs', 'Next.js', 'REST / Webhook Compatible', 'Server Actions and Route Handlers calling POST /v1/emails with scoped keys.'],
  ['express', 'Express', 'Verified Compatibility', 'Backend REST calls and HMAC-SHA256 webhook verification middleware.'],
  ['cloudflare', 'Cloudflare DNS', 'Verified Compatibility', 'Fast propagation for TXT ownership, SPF, DKIM, DMARC, and MX verification records.'],
  ['route53', 'AWS Route 53', 'Verified Compatibility', 'Authoritative DNS hosting compatible with real-time VARKYRO record verification.'],
  ['vercel', 'Vercel', 'REST / Webhook Compatible', 'Serverless route handlers sending transactional mail via VARKYRO REST API.'],
  ['supabase', 'Supabase', 'REST / Webhook Compatible', 'Database webhooks and Edge Functions triggering VARKYRO transactional sends.'],
  ['firebase', 'Firebase Auth', 'Verified Compatibility', 'Authoritative identity provider for Google OAuth sign-in and ID token verification.'],
  ['shopify', 'Shopify', 'Planned', 'Order confirmation and shipping update triggers via storefront webhooks.'],
  ['flipkart', 'Flipkart', 'Planned', 'Marketplace seller notification workflows (integration-only, planned).'],
  ['meesho', 'Meesho', 'Planned', 'Order and catalog status notifications for India sellers (planned).'],
  ['myntra', 'Myntra', 'Planned', 'Merchant fulfillment email automation (planned).'],
  ['woocommerce', 'WooCommerce', 'REST / Webhook Compatible', 'Connect WooCommerce webhooks or SMTP plugin once SMTP ingress is configured.'],
  ['stripe', 'Stripe', 'REST / Webhook Compatible', 'Forward payment receipts to VARKYRO from your own webhook handler.'],
  ['zoho', 'Zoho CRM', 'Planned', 'Sync opted-in CRM leads into VARKYRO Contacts and Segments.'],
  ['hubspot', 'HubSpot', 'Planned', 'Bidirectional consent and contact synchronization (planned).'],
  ['salesforce', 'Salesforce', 'Planned', 'Enterprise CRM webhook triggers and bounce suppression sync (planned).'],
  ['slack', 'Slack', 'Planned', 'Forward bounce spikes and dead-letter alerts to an engineering channel.'],
  ['discord', 'Discord', 'REST / Webhook Compatible', 'Send operational incident notices via webhook relay handlers.'],
  ['zapier', 'Zapier', 'Planned', 'No-code trigger and action connector against VARKYRO /v1 endpoints.'],
  ['make', 'Make', 'REST / Webhook Compatible', 'HTTP module integration with VARKYRO API keys and webhook receiver.'],
  ['n8n', 'n8n', 'REST / Webhook Compatible', 'Self-hosted workflow nodes posting to /v1/emails and verifying HMAC headers.'],
  ['postman', 'Postman', 'Verified Compatibility', 'Import /v1/openapi.json directly to inspect and test every endpoint.'],
  ['sentry', 'Sentry', 'REST / Webhook Compatible', 'Route critical alert webhooks into VARKYRO notification workflows.'],
  ['datadog', 'Datadog', 'Planned', 'Export queue depth and provider latency metrics (planned).'],
  ['grafana', 'Grafana', 'Planned', 'Observability dashboards backed by PostgreSQL operational views (planned).'],
  ['docker', 'Docker', 'REST / Webhook Compatible', 'Containerized Node.js deployment for API and worker processes.'],
  ['kubernetes', 'Kubernetes', 'Planned', 'Independent scaling of API and queue worker deployments (planned).'],
  ['go', 'Go', 'REST / Webhook Compatible', 'Standard net/http calls to /v1/emails with JSON payloads.'],
  ['php', 'PHP / Laravel', 'REST / Webhook Compatible', 'HTTP client integration against /v1/emails and /v1/emails/batch.'],
  ['ruby', 'Ruby / Rails', 'REST / Webhook Compatible', 'Net::HTTP or Faraday calls with scoped Bearer API keys.'],
  ['java', 'Java / Spring', 'REST / Webhook Compatible', 'WebClient or RestTemplate requests with idempotency headers.'],
  ['rust', 'Rust', 'REST / Webhook Compatible', 'reqwest async client posting JSON payloads to /v1/emails.'],
  ['dotnet', 'C# / .NET', 'REST / Webhook Compatible', 'HttpClient integration targeting /v1/emails and /v1/otp/send.'],
  ['twilio', 'Twilio', 'Planned', 'Multi-channel fallback workflows pairing SMS and VARKYRO email (planned).'],
  ['intercom', 'Intercom', 'Planned', 'Sync support replies through VARKYRO Inbound Email (planned).'],
  ['zendesk', 'Zendesk', 'Planned', 'Forward inbound MX mail to ticket pipelines (planned).'],
  ['freshdesk', 'Freshdesk', 'Planned', 'India-friendly helpdesk inbound/outbound routing (planned).'],
  ['linear', 'Linear', 'Planned', 'Turn bounce/abuse alerts into engineering issues (planned).'],
  ['notion', 'Notion', 'Planned', 'Publish operational digests and release notes to opted-in subscribers (planned).'],
];

const categoryMap: Record<string, string> = {
  google: 'Identity & DNS', github: 'Identity & Developer', microsoft: 'Enterprise', amazon: 'Commerce & Cloud',
  resend: 'Delivery Provider', smtp: 'Delivery Provider', razorpay: 'Payments', paddle: 'Payments',
  postgresql: 'Database', nodejs: 'Language', python: 'Language', nextjs: 'Framework', express: 'Framework',
  cloudflare: 'DNS', route53: 'DNS', vercel: 'Hosting', supabase: 'Database', firebase: 'Identity & DNS',
  shopify: 'Commerce', flipkart: 'Commerce', meesho: 'Commerce', myntra: 'Commerce', woocommerce: 'Commerce',
  stripe: 'Payments', zoho: 'CRM', hubspot: 'CRM', salesforce: 'CRM', slack: 'Operations', discord: 'Operations',
  zapier: 'Automation', make: 'Automation', n8n: 'Automation', postman: 'Developer Tools', sentry: 'Observability',
  datadog: 'Observability', grafana: 'Observability', docker: 'Infrastructure', kubernetes: 'Infrastructure',
  go: 'Language', php: 'Language', ruby: 'Language', java: 'Language', rust: 'Language', dotnet: 'Language',
  twilio: 'Messaging', intercom: 'Support', zendesk: 'Support', freshdesk: 'Support', linear: 'Operations', notion: 'Productivity',
};

export const INTEGRATIONS: IntegrationItem[] = rawIntegrations.map(([slug, name, status, summary]) => ({
  slug,
  name,
  category: categoryMap[slug] ?? 'Ecosystem',
  status,
  summary,
  workflow:
    status === 'Verified Compatibility'
      ? `Verified integration path with VARKYRO ${categoryMap[slug] ?? 'platform'} APIs.`
      : status === 'Awaiting Credentials'
      ? `Server-side code path is implemented and waits only for your ${name} environment credentials.`
      : status === 'REST / Webhook Compatible'
      ? `Works directly over standard HTTPS REST calls and HMAC-SHA256 webhooks without a bespoke connector.`
      : `Planned connector on the VARKYRO roadmap. No fake handler is enabled.`,
  credentialsRequired:
    slug === 'resend'
      ? ['RESEND_API_KEY (server env)', 'RESEND_WEBHOOK_SECRET (optional)']
      : slug === 'smtp'
      ? ['SMTP_HOST', 'SMTP_PORT', 'SMTP_USER', 'SMTP_PASS']
      : slug === 'razorpay'
      ? ['RAZORPAY_KEY_ID', 'RAZORPAY_KEY_SECRET', 'RAZORPAY_WEBHOOK_SECRET', 'Approved Razorpay KYC merchant account']
      : slug === 'paddle'
      ? ['PADDLE_API_KEY', 'PADDLE_WEBHOOK_SECRET', 'Approved Paddle MoR account']
      : slug === 'github'
      ? ['GitHub OAuth App enabled inside Firebase Authentication Console']
      : ['Scoped VARKYRO API key (vrk_test_... or vrk_live_...)'],
  setupSteps: [
    'Create or select a VARKYRO workspace and add your sending domain.',
    `Generate a scoped API key or configure the required ${name} server-side credentials.`,
    'Verify behavior in the Test environment before enabling live traffic.',
    'Inspect delivery events, webhook attempts, and audit logs inside the dashboard.',
  ],
  permissions: 'Requires least-privilege API key scopes (e.g. emails:send, events:read) or Owner/Admin role for server credentials.',
  troubleshooting: 'Check the X-Request-Id header on API responses, verify your workspace environment (test vs live), and inspect Logs / Webhooks for exact HTTP status codes and diagnostics.',
}));

export const MESSAGE_STATES = [
  { key: 'accepted_by_api', label: 'Accepted by API', tone: 'neutral', meaning: 'API accepted the request and persisted it; not yet sent.' },
  { key: 'queued', label: 'Queued', tone: 'neutral', meaning: 'Waiting in the durable database queue for a worker.' },
  { key: 'processing', label: 'Processing', tone: 'neutral', meaning: 'Worker currently processing under a lease.' },
  { key: 'provider_accepted', label: 'Provider accepted', tone: 'warning', meaning: 'Upstream provider (or sandbox) accepted the send request; recipient delivery is not guaranteed.' },
  { key: 'delivered', label: 'Delivered', tone: 'success', meaning: 'Verified delivery event received from provider; not proof of inbox placement or read.' },
  { key: 'deferred', label: 'Deferred', tone: 'warning', meaning: 'Temporary recipient or provider condition; retry scheduled.' },
  { key: 'bounced', label: 'Bounced', tone: 'error', meaning: 'Recipient server rejected the message permanently or classified it as a bounce.' },
  { key: 'complained', label: 'Complained', tone: 'error', meaning: 'Recipient complaint signal received; address suppressed.' },
  { key: 'failed', label: 'Failed', tone: 'error', meaning: 'Terminal failure; see safe reason code and diagnostic.' },
  { key: 'cancelled', label: 'Cancelled', tone: 'neutral', meaning: 'Cancelled before irreversible send.' },
] as const;

export const RBAC_ROLES = ['Owner', 'Admin', 'Developer', 'Marketer', 'Billing', 'Viewer'] as const;
export type RbacRole = (typeof RBAC_ROLES)[number];

export const WEBHOOK_EVENT_TYPES = [
  'message.accepted_by_api',
  'message.queued',
  'message.provider_accepted',
  'message.delivered',
  'message.deferred',
  'message.bounced',
  'message.complained',
  'message.failed',
  'message.cancelled',
  'inbound.received',
] as const;

export const DEVELOPER_LANGUAGES = [
  { id: 'curl', name: 'cURL', status: 'Available (REST)' },
  { id: 'nodejs', name: 'Node.js', status: 'Available (REST fetch)' },
  { id: 'python', name: 'Python', status: 'Available (REST requests)' },
  { id: 'go', name: 'Go', status: 'REST example' },
  { id: 'php', name: 'PHP', status: 'REST example' },
  { id: 'ruby', name: 'Ruby', status: 'REST example' },
  { id: 'java', name: 'Java', status: 'REST example' },
  { id: 'rust', name: 'Rust', status: 'REST example' },
  { id: 'dotnet', name: 'C# / .NET', status: 'REST example' },
  { id: 'smtp', name: 'SMTP', status: 'Config guide' },
] as const;

export const REGIONS = [
  { id: 'ap-south-1', label: 'Mumbai (ap-south-1)' },
  { id: 'ap-southeast-1', label: 'Singapore (ap-southeast-1)' },
  { id: 'us-east-1', label: 'N. Virginia (us-east-1)' },
  { id: 'eu-central-1', label: 'Frankfurt (eu-central-1)' },
] as const;
