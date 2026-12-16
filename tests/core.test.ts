import crypto from 'node:crypto';
import test from 'node:test';
import assert from 'node:assert/strict';
import {
  computeTotpCode,
  decryptBuffer,
  decryptString,
  encryptBuffer,
  encryptString,
  extractDomainFromEmail,
  extractEmailAddress,
  extractTemplateVariables,
  generateApiKey,
  generateNumericOtp,
  generateRecoveryCodes,
  generateTotpSecret,
  hashSecretScrypt,
  hmacSha256Hex,
  isPrivateIp,
  isUuid,
  isValidEmailSyntax,
  parseCsv,
  renderTemplateString,
  sanitizeCsvCell,
  sha256Hex,
  timingSafeEqualHex,
  validatePublicDomain,
  validatePublicWebhookUrl,
  verifySecretScrypt,
  verifyTotpCode,
} from '../src/server/crypto.ts';
import { checkRateLimit } from '../src/server/rate-limit.ts';
import {
  resendProvider,
  sandboxProvider,
  selectDeliveryProvider,
  smtpProvider,
} from '../src/server/email-providers.ts';
import { buildPoolConfig, getDatabaseProviderInfo } from '../src/db/config.ts';
import { isOriginAllowed, parseAllowedOrigins } from '../src/server/cors.ts';
import { isValidMessageStatusTransition } from '../src/server/email-engine.ts';
import {
  ALLOWED_OAUTH_PROVIDERS,
  evaluatePasswordStrength,
  isBasicEmailFormat,
  mapAuthError,
  mapFirebaseAuthError,
  validateAuthForm,
} from '../src/shared/auth-validation.ts';
import {
  ADDITIONAL_SERVICES,
  ALL_SERVICES,
  CORE_SERVICES,
  INTEGRATIONS,
} from '../src/shared/catalog.ts';
import { GLOBAL_DATA_ROUTES, INDIA_SUBDIVISIONS, TRAFFIC_RANGES } from '../src/shared/geo-data.ts';
import { getPreviewStats, getPreviewTraffic } from '../src/shared/preview-data.ts';
import { parseCookieHeader } from '../src/middleware/auth.ts';
import { DATA_OWNERSHIP_REGISTRY, getActiveDataArchitecture } from '../src/server/data-ownership.ts';
import { HostingerApiManager } from '../src/server/integrations-hostinger.ts';
import { IntegrationsManager } from '../src/server/integrations-manager.ts';
import { InboundEngine } from '../src/server/inbound-engine.ts';

test('AES-256-GCM string and buffer round-trip and tamper detection', () => {
  const secret = 'varkyro-signing-secret-12345';
  const enc = encryptString(secret);
  assert.notEqual(enc, secret);
  assert.ok(enc.startsWith('v1:'));
  assert.equal(decryptString(enc), secret);

  const tampered = enc.slice(0, -4) + 'AAAA';
  assert.throws(() => decryptString(tampered));

  const buf = Buffer.from(JSON.stringify({ ok: true, count: 42 }), 'utf8');
  const encBuf = encryptBuffer(buf);
  assert.equal(encBuf.subarray(0, 4).toString('ascii'), 'VRK1');
  assert.deepEqual(decryptBuffer(encBuf), buf);
});

test('API keys, scrypt secrets, HMAC, and constant-time hex comparison', () => {
  const testKey = generateApiKey('test');
  const liveKey = generateApiKey('live');
  assert.ok(testKey.fullKey.startsWith('vrk_test_'));
  assert.ok(liveKey.fullKey.startsWith('vrk_live_'));
  assert.equal(testKey.hashedSecret, sha256Hex(testKey.fullKey));
  assert.notEqual(testKey.fullKey, liveKey.fullKey);

  const hashed = hashSecretScrypt('s3cr3t-pass');
  assert.equal(verifySecretScrypt('s3cr3t-pass', hashed), true);
  assert.equal(verifySecretScrypt('wrong-pass', hashed), false);

  const sig = hmacSha256Hex('whsec_abc', '{"event":"delivered"}');
  assert.equal(timingSafeEqualHex(sig, sig), true);
  assert.equal(timingSafeEqualHex(sig, '0'.repeat(sig.length)), false);
  assert.equal(timingSafeEqualHex(sig, 'short'), false);
});

test('OTP, TOTP RFC 6238, and recovery codes', () => {
  const otp = generateNumericOtp(6);
  assert.match(otp, /^\d{6}$/);

  const secret = generateTotpSecret();
  const currentStep = Math.floor(Date.now() / 30_000);
  const code = computeTotpCode(secret, currentStep);
  assert.match(code, /^\d{6}$/);
  assert.equal(verifyTotpCode(secret, code), true);
  assert.equal(verifyTotpCode(secret, '000000') && code !== '000000', false);

  const recovery = generateRecoveryCodes(8);
  assert.equal(recovery.plain.length, 8);
  assert.equal(recovery.hashed.length, 8);
  assert.equal(recovery.hashed[0], sha256Hex(recovery.plain[0]!));
});

test('SSRF guards block private IPs, loopback, metadata hosts, and embedded credentials', () => {
  assert.equal(isPrivateIp('127.0.0.1'), true);
  assert.equal(isPrivateIp('10.0.0.5'), true);
  assert.equal(isPrivateIp('169.254.169.254'), true);
  assert.equal(isPrivateIp('172.16.0.1'), true);
  assert.equal(isPrivateIp('192.168.1.1'), true);
  assert.equal(isPrivateIp('::1'), true);
  assert.equal(isPrivateIp('::ffff:127.0.0.1'), true);
  assert.equal(isPrivateIp('8.8.8.8'), false);
  assert.equal(isPrivateIp('1.1.1.1'), false);

  assert.equal(validatePublicDomain('mail.varkyro.com'), 'mail.varkyro.com');
  assert.equal(validatePublicDomain('localhost'), null);
  assert.equal(validatePublicDomain('metadata.google.internal'), null);
  assert.equal(validatePublicDomain('db.internal'), null);
  assert.equal(validatePublicDomain('127.0.0.1'), null);

  assert.equal(validatePublicWebhookUrl('https://hooks.varkyro.com/events').ok, true);
  assert.equal(validatePublicWebhookUrl('http://localhost:3000/hook').ok, false);
  assert.equal(validatePublicWebhookUrl('http://169.254.169.254/latest/meta-data').ok, false);
  assert.equal(validatePublicWebhookUrl('https://user:pass@hooks.varkyro.com/x').ok, false);
  assert.equal(validatePublicWebhookUrl('ftp://hooks.varkyro.com/x').ok, false);
});

test('Email syntax, domain extraction, and UUID validation', () => {
  assert.equal(isValidEmailSyntax('ops@varkyro.com'), true);
  assert.equal(isValidEmailSyntax('VARKYRO <ops@varkyro.com>'), true);
  assert.equal(isValidEmailSyntax('not-an-email'), false);
  assert.equal(extractEmailAddress('Team <Ops@VARKYRO.com>'), 'ops@varkyro.com');
  assert.equal(extractDomainFromEmail('Team <ops@varkyro.com>'), 'varkyro.com');

  assert.equal(isUuid('550e8400-e29b-41d4-a716-446655440000'), true);
  assert.equal(isUuid('not-a-uuid'), false);
  assert.equal(isUuid(''), false);
});

test('Template variable extraction, HTML escaping, and formula-safe CSV parsing', () => {
  const vars = extractTemplateVariables('Hi {{name}}', '<p>Code: {{ otp_code }} for {{name}}</p>');
  assert.deepEqual(vars.sort(), ['name', 'otp_code']);

  const rendered = renderTemplateString(
    '<p>Hello {{name}}</p>',
    { name: '<script>alert(1)</script>' },
    true,
  );
  assert.equal(rendered, '<p>Hello &lt;script&gt;alert(1)&lt;/script&gt;</p>');

  assert.equal(sanitizeCsvCell('=CMD()'), "'=CMD()");
  assert.equal(sanitizeCsvCell('+1234'), "'+1234");
  assert.equal(sanitizeCsvCell('normal, value'), '"normal, value"');

  const parsed = parseCsv('email,first name,status\r\n"a@b.com","Kunal, S",subscribed\r\n');
  assert.equal(parsed.length, 1);
  assert.equal(parsed[0]?.email, 'a@b.com');
  assert.equal(parsed[0]?.first_name, 'Kunal, S');
  assert.equal(parsed[0]?.status, 'subscribed');
});

test('Sliding-window rate limiter enforces limit and decrements remaining count', () => {
  const key = `test-rl-${Date.now()}-${Math.random()}`;
  const r1 = checkRateLimit(key, 2, 10_000);
  const r2 = checkRateLimit(key, 2, 10_000);
  const r3 = checkRateLimit(key, 2, 10_000);
  assert.equal(r1.allowed, true);
  assert.equal(r1.remaining, 1);
  assert.equal(r2.allowed, true);
  assert.equal(r2.remaining, 0);
  assert.equal(r3.allowed, false);
  assert.equal(r3.remaining, 0);
  assert.ok(r3.retryAfterSeconds >= 1);
});

test('Auth password strength, form validation, and Firebase error mapping', () => {
  assert.equal(evaluatePasswordStrength('').score, 0);
  assert.equal(evaluatePasswordStrength('short1').label, 'Weak');
  assert.equal(evaluatePasswordStrength('password').label, 'Weak');
  assert.equal(evaluatePasswordStrength('Password1').score, 3);
  assert.equal(evaluatePasswordStrength('Varkyro#2026!').label, 'Strong');

  assert.equal(isBasicEmailFormat('dev@varkyro.com'), true);
  assert.equal(isBasicEmailFormat('invalid-email'), false);
  assert.equal(isBasicEmailFormat('a@b'), false);

  const signupErrors = validateAuthForm('signup', {
    fullName: 'A',
    email: 'bad',
    password: 'onlyletters',
    confirmPassword: 'different',
    acceptedTerms: false,
  });
  assert.ok(signupErrors.fullName);
  assert.ok(signupErrors.email);
  assert.ok(signupErrors.password);
  assert.ok(signupErrors.confirmPassword);
  assert.ok(signupErrors.acceptedTerms);

  const validSignup = validateAuthForm('signup', {
    fullName: 'Kunal Sagar',
    email: 'kunal@example.com',
    password: 'Password123!',
    confirmPassword: 'Password123!',
    acceptedTerms: true,
  });
  assert.deepEqual(validSignup, {});

  const invalidCred = mapFirebaseAuthError({ code: 'auth/invalid-credential' });
  assert.equal(invalidCred.field, 'password');
  assert.equal(invalidCred.actionHint, 'reset');

  const inUse = mapFirebaseAuthError({ code: 'auth/email-already-in-use' });
  assert.equal(inUse.field, 'email');
  assert.equal(inUse.actionHint, 'signin');

  const unauthDomain = mapFirebaseAuthError({ code: 'auth/unauthorized-domain' });
  assert.equal(unauthDomain.actionHint, 'console');

  const popupBlocked = mapFirebaseAuthError({ code: 'auth/popup-blocked' });
  assert.match(popupBlocked.message, /popup/i);
});

test('Resend Svix webhook verifies fresh signatures and rejects stale/tampered requests', () => {
  const prev = process.env['RESEND_WEBHOOK_SECRET'];
  const rawSecret = crypto.randomBytes(24).toString('base64');
  process.env['RESEND_WEBHOOK_SECRET'] = `whsec_${rawSecret}`;
  try {
    const body = JSON.stringify({ type: 'email.delivered', data: { email_id: 'em_123' } });
    const svixId = 'msg_test_001';
    const sign = (ts: number, payload = body) => {
      const sig = crypto
        .createHmac('sha256', Buffer.from(rawSecret, 'base64'))
        .update(`${svixId}.${ts}.${payload}`)
        .digest('base64');
      return `v1,${sig}`;
    };

    const nowSec = Math.floor(Date.now() / 1000);
    assert.equal(
      resendProvider.verifyWebhook(
        { 'svix-id': svixId, 'svix-timestamp': String(nowSec), 'svix-signature': sign(nowSec) },
        body,
      ),
      true,
    );

    // Reject tampered body
    assert.equal(
      resendProvider.verifyWebhook(
        { 'svix-id': svixId, 'svix-timestamp': String(nowSec), 'svix-signature': sign(nowSec) },
        `${body} `,
      ),
      false,
    );

    // Reject stale timestamp (>300s old)
    const staleSec = nowSec - 600;
    assert.equal(
      resendProvider.verifyWebhook(
        { 'svix-id': svixId, 'svix-timestamp': String(staleSec), 'svix-signature': sign(staleSec) },
        body,
      ),
      false,
    );

    // Reject far-future timestamp (>300s ahead)
    const futureSec = nowSec + 600;
    assert.equal(
      resendProvider.verifyWebhook(
        { 'svix-id': svixId, 'svix-timestamp': String(futureSec), 'svix-signature': sign(futureSec) },
        body,
      ),
      false,
    );

    // Reject when secret is absent
    delete process.env['RESEND_WEBHOOK_SECRET'];
    assert.equal(
      resendProvider.verifyWebhook(
        { 'svix-id': svixId, 'svix-timestamp': String(nowSec), 'svix-signature': sign(nowSec) },
        body,
      ),
      false,
    );
  } finally {
    if (prev === undefined) delete process.env['RESEND_WEBHOOK_SECRET'];
    else process.env['RESEND_WEBHOOK_SECRET'] = prev;
  }
});

test('Catalog invariants: 50 unique honest integrations and 24 unique services (9 core + 15 additional)', () => {
  assert.equal(INTEGRATIONS.length, 50);
  const slugs = new Set(INTEGRATIONS.map((i) => i.slug));
  assert.equal(slugs.size, 50);

  const allowedStatuses = new Set([
    'Verified Compatibility',
    'REST / Webhook Compatible',
    'Awaiting Credentials',
    'Planned',
    'Unavailable',
  ]);
  for (const item of INTEGRATIONS) {
    assert.ok(allowedStatuses.has(item.status), `Unexpected status "${item.status}" for ${item.slug}`);
    assert.ok(item.name.trim().length > 0);
    assert.ok(item.category.trim().length > 0);
  }

  assert.equal(CORE_SERVICES.length, 9);
  assert.equal(ADDITIONAL_SERVICES.length, 15);
  assert.equal(ALL_SERVICES.length, 24);
  assert.equal(new Set(ALL_SERVICES.map((s) => s.slug)).size, 24);
});

test('India subdivisions (28 states + 8 UTs) and required global data routes invariants', () => {
  assert.equal(INDIA_SUBDIVISIONS.length, 36);
  const states = INDIA_SUBDIVISIONS.filter((s) => s.type === 'state');
  const uts = INDIA_SUBDIVISIONS.filter((s) => s.type === 'ut');
  assert.equal(states.length, 28);
  assert.equal(uts.length, 8);
  assert.equal(new Set(INDIA_SUBDIVISIONS.map((s) => s.code)).size, 36);
  assert.equal(new Set(INDIA_SUBDIVISIONS.map((s) => s.name)).size, 36);

  const routeIds = new Set(GLOBAL_DATA_ROUTES.map((r) => r.id));
  for (const required of ['IN-US', 'IN-SA', 'IN-JP', 'IN-GB', 'IN-AE', 'IN-PK']) {
    assert.ok(routeIds.has(required), `Missing required global data route: ${required}`);
  }
  assert.ok(GLOBAL_DATA_ROUTES.length >= 6);
});

test('Dual-store data ownership enforces single writable owner per category', () => {
  assert.equal(DATA_OWNERSHIP_REGISTRY.length, 14);
  assert.equal(new Set(DATA_OWNERSHIP_REGISTRY.map((r) => r.category)).size, 14);

  const allowedOwners = new Set(['supabase_postgres', 'firestore_engine']);
  for (const rule of DATA_OWNERSHIP_REGISTRY) {
    assert.ok(allowedOwners.has(rule.targetWritableOwner), `Invalid owner for ${rule.category}`);
    assert.ok(rule.entities.length > 0);
  }

  const defaultArch = getActiveDataArchitecture({});
  assert.equal(defaultArch.auth.activeProvider, 'firebase');
  assert.equal(defaultArch.stores.customerAccount.activeRuntime, 'cloudsql_postgres');
  assert.equal(defaultArch.stores.customerAccount.status, 'awaiting_credentials');
  assert.equal(defaultArch.stores.emailEngine.activeRuntime, 'cloudsql_postgres');
  assert.equal(defaultArch.stores.emailEngine.status, 'awaiting_credentials');
  for (const item of defaultArch.ownership) {
    assert.equal(item.activeWritableOwner, 'cloudsql_postgres');
  }

  const supabaseArch = getActiveDataArchitecture({
    SUPABASE_URL: 'https://example.supabase.co',
    SUPABASE_SERVICE_ROLE_KEY: 'service-role-placeholder',
  });
  assert.equal(supabaseArch.auth.activeProvider, 'supabase');
  assert.equal(supabaseArch.auth.status, 'active');
  assert.equal(supabaseArch.stores.customerAccount.status, 'configured_outbox_ready');
  assert.equal(supabaseArch.stores.emailEngine.status, 'awaiting_credentials');
});

test('Supabase and expired-link auth error mapping and OAuth provider allowlist', () => {
  assert.deepEqual([...ALLOWED_OAUTH_PROVIDERS], ['google', 'github']);
  assert.equal((ALLOWED_OAUTH_PROVIDERS as readonly string[]).includes('microsoft'), false);
  assert.equal((ALLOWED_OAUTH_PROVIDERS as readonly string[]).includes('amazon'), false);

  assert.equal(mapAuthError({ code: 'otp_expired' }).actionHint, 'reset');
  assert.equal(mapAuthError({ code: 'auth/expired-action-code' }).actionHint, 'reset');
  assert.equal(mapAuthError({ code: 'invalid_credentials' }).field, 'password');
  assert.equal(mapAuthError({ code: 'email_not_confirmed' }).field, 'email');
  assert.equal(mapAuthError({ message: 'Invalid login credentials' }).field, 'password');
  assert.equal(mapAuthError({ message: 'Email link is invalid or has expired' }).actionHint, 'reset');

  const confirmResetOk = validateAuthForm('confirm-reset', {
    fullName: '',
    email: '',
    password: 'NewPassword99!',
    confirmPassword: 'NewPassword99!',
    acceptedTerms: false,
  });
  assert.deepEqual(confirmResetOk, {});

  const confirmResetMismatch = validateAuthForm('confirm-reset', {
    fullName: '',
    email: '',
    password: 'NewPassword99!',
    confirmPassword: 'Different99!',
    acceptedTerms: false,
  });
  assert.ok(confirmResetMismatch.confirmPassword);
});

test('Portable PostgreSQL config resolves Supabase, Cloud SQL, PG*, SSL, and custom ports', () => {
  const supaEnv = {
    SUPABASE_DB_URL: 'postgresql://postgres:secret@db.abcdefgh.supabase.co:5432/postgres',
  };
  const supaPool = buildPoolConfig(supaEnv);
  assert.equal(supaPool.connectionString, supaEnv.SUPABASE_DB_URL);
  assert.deepEqual(supaPool.ssl, { rejectUnauthorized: false });
  const supaInfo = getDatabaseProviderInfo(supaEnv);
  assert.equal(supaInfo.provider, 'supabase_postgres');
  assert.equal(supaInfo.sslEnabled, true);
  assert.equal(supaInfo.mode, 'connection_string');

  const cloudSqlEnv = {
    SQL_HOST: '127.0.0.1',
    SQL_USER: 'app',
    SQL_PASSWORD: 'pw',
    SQL_DB_NAME: 'varkyro',
  };
  const cloudSqlPool = buildPoolConfig(cloudSqlEnv);
  assert.equal(cloudSqlPool.host, '127.0.0.1');
  assert.equal(cloudSqlPool.ssl, undefined);
  assert.equal(getDatabaseProviderInfo(cloudSqlEnv).provider, 'cloudsql_postgres');
  assert.equal(getDatabaseProviderInfo(cloudSqlEnv).sslEnabled, false);

  const customPortSsl = buildPoolConfig({ ...cloudSqlEnv, SQL_PORT: '6432', SQL_SSL: 'true' });
  assert.equal(customPortSsl.port, 6432);
  assert.deepEqual(customPortSsl.ssl, { rejectUnauthorized: false });

  const sslDisabledOverride = buildPoolConfig({ ...supaEnv, SQL_SSL: 'false' });
  assert.equal(sslDisabledOverride.ssl, undefined);

  const caPool = buildPoolConfig({
    ...supaEnv,
    SQL_SSL_CA: '-----BEGIN CERTIFICATE-----\\nABC\\n-----END CERTIFICATE-----',
  });
  assert.deepEqual(caPool.ssl, {
    rejectUnauthorized: true,
    ca: '-----BEGIN CERTIFICATE-----\nABC\n-----END CERTIFICATE-----',
  });

  const pgPool = buildPoolConfig({
    PGHOST: 'pg.internal.example',
    PGPORT: '5433',
    PGUSER: 'u',
    PGPASSWORD: 'p',
    PGDATABASE: 'd',
  });
  assert.equal(pgPool.host, 'pg.internal.example');
  assert.equal(pgPool.port, 5433);
  assert.equal(getDatabaseProviderInfo({ PGHOST: 'pg.internal.example' }).provider, 'postgres');
});

test('Data architecture reports active_primary and native_primary when connected to Supabase Postgres', () => {
  const arch = getActiveDataArchitecture({
    SUPABASE_DB_URL: 'postgresql://postgres:secret@db.demo.supabase.co:5432/postgres',
    SUPABASE_URL: 'https://demo.supabase.co',
    SUPABASE_SERVICE_ROLE_KEY: 'service-role-placeholder',
  });
  assert.equal(arch.stores.customerAccount.activeRuntime, 'supabase_postgres');
  assert.equal(arch.stores.customerAccount.status, 'active_primary');
  const customerRules = arch.ownership.filter((r) => r.targetWritableOwner === 'supabase_postgres');
  assert.ok(customerRules.length > 0);
  for (const rule of customerRules) {
    assert.equal(rule.activeWritableOwner, 'supabase_postgres');
    assert.equal(rule.syncMode, 'native_primary');
  }
});

test('Message status transitions enforce monotonic delivery progression and terminal states', () => {
  assert.equal(isValidMessageStatusTransition('queued', 'provider_accepted'), true);
  assert.equal(isValidMessageStatusTransition('provider_accepted', 'delivered'), true);
  assert.equal(isValidMessageStatusTransition('delivered', 'queued'), false);
  assert.equal(isValidMessageStatusTransition('delivered', 'provider_accepted'), false);
  assert.equal(isValidMessageStatusTransition('delivered', 'bounced'), true);
  assert.equal(isValidMessageStatusTransition('delivered', 'complained'), true);
  assert.equal(isValidMessageStatusTransition('bounced', 'complained'), true);
  assert.equal(isValidMessageStatusTransition('bounced', 'delivered'), false);
  assert.equal(isValidMessageStatusTransition('cancelled', 'queued'), false);
  assert.equal(isValidMessageStatusTransition('failed', 'delivered'), false);
  assert.equal(isValidMessageStatusTransition('processing', 'deferred'), true);
  assert.equal(isValidMessageStatusTransition('deferred', 'processing'), true);
});

test('Strict CORS allowlist permits configured origins and rejects wildcards or unknown origins', () => {
  const env = {
    APP_URL: 'https://app.varkyro.com',
    PUBLIC_SITE_URL: 'https://varkyro.com/',
    ALLOWED_ORIGINS: 'https://docs.varkyro.com, *, ftp://bad.example, https://Admin.Varkyro.com/',
  };
  const parsed = parseAllowedOrigins(env);
  assert.equal(parsed.has('https://app.varkyro.com'), true);
  assert.equal(parsed.has('https://varkyro.com'), true);
  assert.equal(parsed.has('https://docs.varkyro.com'), true);
  assert.equal(parsed.has('https://admin.varkyro.com'), true);
  assert.equal(parsed.has('*'), false);

  assert.equal(isOriginAllowed('https://APP.VARKYRO.COM', env), true);
  assert.equal(isOriginAllowed('https://varkyro.com', env), true);
  assert.equal(isOriginAllowed('https://docs.varkyro.com', env), true);
  assert.equal(isOriginAllowed('https://evil.example', env), false);
  assert.equal(isOriginAllowed('*', env), false);
  assert.equal(isOriginAllowed(undefined, env), false);
});

test('Email provider adapters: sandbox capture, selection, unconfigured SMTP, and Resend parsing', async () => {
  const prevSmtp = process.env['SMTP_HOST'];
  const prevResend = process.env['RESEND_API_KEY'];
  delete process.env['SMTP_HOST'];
  delete process.env['RESEND_API_KEY'];
  try {
    const sbxRes = await sandboxProvider.send({
      messageId: '00000000-0000-4000-8000-000000000001',
      from: 'ops@varkyro.com',
      to: ['dev@example.com'],
      subject: 'Sandbox check',
      text: 'Hello',
    });
    assert.equal(sbxRes.outcome, 'accepted');
    assert.equal(sbxRes.providerName, 'sandbox');
    assert.ok(sbxRes.providerMessageId?.startsWith('sbx_'));

    assert.equal(selectDeliveryProvider('test', new Set())?.key, 'sandbox');
    assert.equal(selectDeliveryProvider('test', new Set(['sandbox'])), null);
    assert.equal(selectDeliveryProvider('live', new Set()), null);

    assert.equal(smtpProvider.getHealth().configured, false);
    assert.equal(smtpProvider.getHealth().status, 'unconfigured');

    process.env['RESEND_API_KEY'] = 're_test_placeholder';
    process.env['SMTP_HOST'] = 'smtp.example.com';
    assert.equal(selectDeliveryProvider('live', new Set())?.key, 'resend');
    assert.equal(selectDeliveryProvider('live', new Set(['resend']))?.key, 'smtp');
    assert.equal(selectDeliveryProvider('live', new Set(['resend', 'smtp'])), null);

    const delivered = resendProvider.parseWebhook({
      type: 'email.delivered',
      created_at: '2026-12-16T00:00:00Z',
      data: { email_id: 'em_01', to: ['a@example.com'] },
    });
    assert.equal(delivered.length, 1);
    assert.equal(delivered[0]?.eventType, 'delivered');
    assert.equal(delivered[0]?.providerMessageId, 'em_01');
    assert.equal(delivered[0]?.recipient, 'a@example.com');

    const bounced = resendProvider.parseWebhook({
      type: 'email.bounced',
      created_at: '2026-12-16T00:01:00Z',
      data: { email_id: 'em_02', to: ['b@example.com'], bounce: { message: 'User unknown' } },
    });
    assert.equal(bounced.length, 1);
    assert.equal(bounced[0]?.eventType, 'bounced');
    assert.equal(bounced[0]?.diagnostic, 'User unknown');

    assert.deepEqual(resendProvider.parseWebhook(null), []);
    assert.deepEqual(resendProvider.parseWebhook({ type: 'unknown.event', data: {} }), []);
  } finally {
    if (prevSmtp === undefined) delete process.env['SMTP_HOST'];
    else process.env['SMTP_HOST'] = prevSmtp;
    if (prevResend === undefined) delete process.env['RESEND_API_KEY'];
    else process.env['RESEND_API_KEY'] = prevResend;
  }
});

test('DATABASE_URL fallback and precedence behind SUPABASE_DB_URL and POSTGRES_URL', () => {
  const dbUrlOnly = { DATABASE_URL: 'postgresql://app:pw@db.example.com:5432/varkyro' };
  const pool = buildPoolConfig(dbUrlOnly);
  assert.equal(pool.connectionString, dbUrlOnly.DATABASE_URL);
  const info = getDatabaseProviderInfo(dbUrlOnly);
  assert.equal(info.mode, 'connection_string');
  assert.equal(info.provider, 'postgres');

  const withPostgresUrl = {
    DATABASE_URL: 'postgresql://app:pw@fallback.example.com:5432/varkyro',
    POSTGRES_URL: 'postgresql://app:pw@primary.example.com:5432/varkyro',
  };
  assert.equal(buildPoolConfig(withPostgresUrl).connectionString, withPostgresUrl.POSTGRES_URL);

  const withSupabaseUrl = {
    ...withPostgresUrl,
    SUPABASE_DB_URL: 'postgresql://postgres:pw@db.demo.supabase.co:5432/postgres',
  };
  assert.equal(buildPoolConfig(withSupabaseUrl).connectionString, withSupabaseUrl.SUPABASE_DB_URL);
  assert.equal(getDatabaseProviderInfo(withSupabaseUrl).provider, 'supabase_postgres');

  assert.equal(getDatabaseProviderInfo({}).mode, 'unset');
});

test('Preview demo data helpers return clearly labeled preview_demo payloads across all ranges', () => {
  for (const r of TRAFFIC_RANGES) {
    const payload = getPreviewTraffic(r.id);
    assert.equal(payload.source, 'preview_demo');
    assert.equal(payload.range, r.id);
    assert.equal(payload.corridors.length, GLOBAL_DATA_ROUTES.length);
    let msgSum = 0;
    let successSum = 0;
    let failureSum = 0;
    for (const c of payload.corridors) {
      assert.equal(c.status, 'preview');
      assert.equal(c.success + c.failure, c.messages);
      msgSum += c.messages;
      successSum += c.success;
      failureSum += c.failure;
    }
    assert.equal(payload.totals.messages, msgSum);
    assert.equal(payload.totals.success, successSum);
    assert.equal(payload.totals.failure, failureSum);
    assert.equal(payload.totals.delivered + payload.totals.providerAccepted, successSum);
    assert.equal(payload.totals.bounced + payload.totals.failed + payload.totals.complained, failureSum);
  }

  const stats = getPreviewStats();
  assert.equal(stats.source, 'preview_demo');
  assert.ok(stats.totalMessages > 0);
  const stateSum = Object.values(stats.byState).reduce((acc, n) => acc + n, 0);
  assert.equal(stateSum, stats.totalMessages);
});

test('Auth error mapping for DB_UNAVAILABLE, ACCOUNT_DISABLED, validation_failed, and cookie parsing', () => {
  const dbDown = mapAuthError({ code: 'DB_UNAVAILABLE' });
  assert.match(dbDown.message, /database|unavailable/i);

  const disabled = mapAuthError({ code: 'ACCOUNT_DISABLED' });
  assert.match(disabled.message, /disabled|suspended/i);

  const validation = mapAuthError({ code: 'validation_failed', message: 'Password must include a number.' });
  assert.equal(validation.message, 'Password must include a number.');

  assert.deepEqual(parseCookieHeader(undefined), {});
  assert.deepEqual(parseCookieHeader(''), {});
  assert.deepEqual(parseCookieHeader('vrk_session=abc123; theme=dark; empty='), {
    vrk_session: 'abc123',
    theme: 'dark',
    empty: '',
  });
  assert.equal(parseCookieHeader('foo=a%20b; bar=1=2').foo, 'a b');
  assert.equal(parseCookieHeader('foo=a%20b; bar=1=2').bar, '1=2');
});

test('Hostinger API permission handling: token resolution, scope verification, and timeout handling', async () => {
  // Test token resolution
  assert.equal(HostingerApiManager.resolveToken(''), null);
  assert.equal(HostingerApiManager.resolveToken('short'), null);
  assert.equal(HostingerApiManager.resolveToken('valid_hostinger_personal_access_token_123'), 'valid_hostinger_personal_access_token_123');

  // Test missing token returns waiting_for_credentials
  const noTokenResult = await HostingerApiManager.verifyPermission(undefined, 'example.com');
  assert.equal(noTokenResult.status, 'waiting_for_credentials');
  assert.equal(noTokenResult.requiredSecret, 'HOSTINGER_API_TOKEN');
  assert.ok(noTokenResult.message.includes('HOSTINGER_API_TOKEN'));

  // Test invalid token returns denied
  const invalidResult = await HostingerApiManager.verifyPermission('invalid_test_token_abcdef', 'example.com');
  assert.ok(invalidResult.status === 'denied' || invalidResult.status === 'timeout');
  assert.ok(invalidResult.message.length > 0);
});

test('Inbound RFC 822 MIME parsing: header extraction, spam verdict calculation, and multipart attachments', () => {
  const sampleMime = [
    'From: Alice Sender <alice@example.org>',
    'To: Inbound Receiver <support@varkyro.com>',
    'Subject: Invoice #45829 Confirmation',
    'Message-ID: <msg-20261216@example.org>',
    'Authentication-Results: mx.varkyro.com; dkim=pass header.i=@example.org; spf=pass smtp.mailfrom=alice@example.org',
    'Content-Type: multipart/mixed; boundary="boundary-12345"',
    '',
    '--boundary-12345',
    'Content-Type: text/plain; charset=utf-8',
    '',
    'Hello, your payment was processed successfully.',
    '',
    '--boundary-12345',
    'Content-Type: application/pdf; filename="receipt.pdf"',
    '',
    '%PDF-1.4 sample content bytes',
    '--boundary-12345--',
  ].join('\r\n');

  const parsed = InboundEngine.parseMime(sampleMime);
  assert.equal(parsed.from, 'alice@example.org');
  assert.equal(parsed.to, 'support@varkyro.com');
  assert.equal(parsed.subject, 'Invoice #45829 Confirmation');
  assert.equal(parsed.spamVerdict, 'clean');
  assert.ok(parsed.textBody?.includes('processed successfully'));
  assert.equal(parsed.attachments.length, 1);
  assert.equal(parsed.attachments[0]!.filename, 'receipt.pdf');
  assert.equal(parsed.attachments[0]!.contentType, 'application/pdf');

  // Test spam detection on failing SPF/DKIM or spam headers
  const spamMime = [
    'From: scammer@badhost.net',
    'To: user@varkyro.com',
    'Subject: Claim Prize',
    'X-Spam-Status: Yes, score=8.5',
    '',
    'Click here to claim money',
  ].join('\r\n');

  const parsedSpam = InboundEngine.parseMime(spamMime);
  assert.equal(parsedSpam.spamVerdict, 'spam');
});

test('Multi-provider integration readiness and honest credential validation', async () => {
  // Test Cloudflare without token
  const cfStatus = await IntegrationsManager.testCloudflare(undefined);
  assert.equal(cfStatus.status, 'waiting_for_credentials');
  assert.deepEqual(cfStatus.requiredSecrets, ['CLOUDFLARE_API_TOKEN']);

  // Test Resend without API key
  const resendStatus = await IntegrationsManager.testResend(undefined);
  assert.equal(resendStatus.status, 'waiting_for_credentials');
  assert.deepEqual(resendStatus.requiredSecrets, ['RESEND_API_KEY']);

  // Test Hostinger without token
  const hostingerStatus = await IntegrationsManager.testHostinger(undefined);
  assert.equal(hostingerStatus.status, 'waiting_for_credentials');
  assert.deepEqual(hostingerStatus.requiredSecrets, ['HOSTINGER_API_TOKEN']);

  // Test catalog readiness resolution
  const resendCat = IntegrationsManager.getProviderReadiness('Resend');
  assert.equal(resendCat.provider, 'Resend');
  assert.ok(resendCat.requiredEnvVars.includes('RESEND_API_KEY'));

  const hostingerCat = IntegrationsManager.getProviderReadiness('Hostinger');
  assert.equal(hostingerCat.provider, 'Hostinger');
  assert.ok(hostingerCat.requiredEnvVars.includes('HOSTINGER_API_TOKEN'));
});


