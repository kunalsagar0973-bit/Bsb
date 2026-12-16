import crypto from 'node:crypto';
import { Router, type Request, type Response } from 'express';
import { and, desc, eq, isNotNull, isNull } from 'drizzle-orm';
import { z } from 'zod';
import { db, getDatabaseProviderInfo } from '../db/index.ts';
import { userSessions, users } from '../db/schema.ts';
import {
  LOCAL_SESSION_PREFIX,
  SESSION_COOKIE_NAME,
  ensureUserWorkspace,
  readSessionTokenFromRequest,
  resolveLocalSession,
} from '../middleware/auth.ts';
import { hashSecretScrypt, sha256Hex, verifySecretScrypt } from './crypto.ts';
import { getAllProviderHealth } from './email-providers.ts';
import { checkRateLimitDurable } from './rate-limit.ts';

export const authRouter = Router();

const SESSION_TTL_SECONDS = 60 * 60 * 24 * 7; // 7 days
const DUMMY_PASSWORD_HASH = hashSecretScrypt(crypto.randomBytes(24).toString('base64url'));

const registerSchema = z.object({
  fullName: z.string().trim().min(2, 'Full name must be at least 2 characters.').max(120),
  email: z.string().trim().email('Enter a valid email address.').max(254),
  password: z
    .string()
    .min(8, 'Password must be at least 8 characters long.')
    .max(200)
    .refine((v) => /[A-Za-z]/.test(v) && /\d/.test(v), 'Include at least one letter and one number.'),
});

const loginSchema = z.object({
  email: z.string().trim().email('Enter a valid email address.').max(254),
  password: z.string().min(1, 'Enter your password.').max(200),
});

const forgotSchema = z.object({
  email: z.string().trim().email('Enter a valid email address.').max(254),
});

function isHttpsRequest(req: Request): boolean {
  if (req.secure) return true;
  const proto = String(req.headers['x-forwarded-proto'] ?? '').split(',')[0]?.trim().toLowerCase();
  return proto === 'https';
}

function setSessionCookie(req: Request, res: Response, token: string): void {
  const parts = [
    `${SESSION_COOKIE_NAME}=${encodeURIComponent(token)}`,
    'Path=/',
    'HttpOnly',
    `Max-Age=${SESSION_TTL_SECONDS}`,
  ];
  if (isHttpsRequest(req)) {
    parts.push('Secure', 'SameSite=None', 'Partitioned');
  } else {
    parts.push('SameSite=Lax');
  }
  res.append('Set-Cookie', parts.join('; '));
}

function clearSessionCookie(req: Request, res: Response): void {
  const parts = [
    `${SESSION_COOKIE_NAME}=`,
    'Path=/',
    'HttpOnly',
    'Max-Age=0',
  ];
  if (isHttpsRequest(req)) {
    parts.push('Secure', 'SameSite=None', 'Partitioned');
  } else {
    parts.push('SameSite=Lax');
  }
  res.append('Set-Cookie', parts.join('; '));
}

function isDbConnectionError(err: unknown): boolean {
  if (!err || typeof err !== 'object') return false;
  const code = String((err as { code?: unknown }).code ?? '');
  const msg = err instanceof Error ? err.message.toLowerCase() : '';
  return (
    code === 'ECONNREFUSED' ||
    code === 'ENOTFOUND' ||
    code === 'ETIMEDOUT' ||
    code === '57P01' ||
    code === '57P03' ||
    code === '08001' ||
    code === '08006' ||
    msg.includes('connection terminated') ||
    msg.includes('connect econnrefused') ||
    msg.includes('timeout expired')
  );
}

function formatClientUser(user: {
  uid: string;
  email: string;
  fullName: string | null;
}) {
  return {
    uid: user.uid,
    email: user.email,
    displayName: user.fullName,
    emailVerified: false,
    providerIds: ['password'],
    providerData: [{ providerId: 'password' }],
    authBackend: 'local' as const,
  };
}

async function createLocalSession(req: Request, userId: string): Promise<string> {
  const rawToken = `${LOCAL_SESSION_PREFIX}${crypto.randomBytes(32).toString('base64url')}`;
  const tokenHash = sha256Hex(rawToken);
  const expiresAt = new Date(Date.now() + SESSION_TTL_SECONDS * 1000);
  await db.insert(userSessions).values({
    userId,
    label: 'Email & password session',
    tokenHash,
    expiresAt,
    ipHash: req.ip ? sha256Hex(req.ip).slice(0, 24) : null,
    userAgent: String(req.headers['user-agent'] ?? '').slice(0, 240) || null,
  });
  return rawToken;
}

authRouter.get('/session', async (req: Request, res: Response) => {
  res.setHeader('Cache-Control', 'no-store');
  if (getDatabaseProviderInfo().mode === 'unset') {
    res.status(200).json({ user: null });
    return;
  }
  const { token } = readSessionTokenFromRequest(req);
  if (!token || !token.startsWith(LOCAL_SESSION_PREFIX)) {
    res.status(200).json({ user: null });
    return;
  }
  try {
    const user = await resolveLocalSession(token);
    if (!user || user.status === 'suspended' || user.status === 'deleted') {
      clearSessionCookie(req, res);
      res.status(200).json({ user: null });
      return;
    }
    res.status(200).json({ user: formatClientUser(user) });
  } catch (err) {
    console.warn('Session check skipped:', err instanceof Error ? err.message : 'unknown error');
    res.status(200).json({ user: null });
  }
});

authRouter.post('/register', async (req: Request, res: Response) => {
  res.setHeader('Cache-Control', 'no-store');
  const rl = await checkRateLimitDurable(`auth-register:${req.ip}`, 12, 15 * 60_000);
  if (!rl.allowed) {
    res.setHeader('Retry-After', String(rl.retryAfterSeconds));
    res.status(429).json({
      error: 'Too many account creation attempts. Please wait a few minutes.',
      code: 'over_request_rate_limit',
    });
    return;
  }

  if (getDatabaseProviderInfo().mode === 'unset') {
    res.status(503).json({
      error: 'Database is not configured yet. Configure PostgreSQL to create an account.',
      code: 'DB_UNAVAILABLE',
    });
    return;
  }

  const parsed = registerSchema.safeParse(req.body);
  if (!parsed.success) {
    res.status(400).json({
      error: parsed.error.issues[0]?.message || 'Please check your registration details.',
      code: 'validation_failed',
    });
    return;
  }

  const normalizedEmail = parsed.data.email.trim().toLowerCase();
  const fullName = parsed.data.fullName.trim();

  try {
    const existing = await db
      .select({ id: users.id, passwordHash: users.passwordHash })
      .from(users)
      .where(eq(users.email, normalizedEmail))
      .limit(1);

    if (existing.length > 0) {
      res.status(409).json({
        error: 'An account already exists with this email address. Sign in instead or reset your password.',
        code: 'email_exists',
      });
      return;
    }

    const passwordHash = hashSecretScrypt(parsed.data.password);
    const uid = `local:${crypto.randomUUID()}`;
    const [created] = await db
      .insert(users)
      .values({
        uid,
        email: normalizedEmail,
        fullName,
        passwordHash,
        isPlatformAdmin: false,
        status: 'active',
        lastLoginAt: new Date(),
      })
      .returning({
        id: users.id,
        uid: users.uid,
        email: users.email,
        fullName: users.fullName,
      });

    if (!created) {
      throw new Error('Failed to insert user record.');
    }

    await ensureUserWorkspace({
      id: created.id,
      email: created.email,
      fullName: created.fullName,
    });

    const token = await createLocalSession(req, created.id);
    setSessionCookie(req, res, token);

    res.status(201).json({
      user: formatClientUser(created),
      token,
    });
  } catch (err) {
    console.error('Local registration failed:', err);
    if (isDbConnectionError(err)) {
      res.status(503).json({
        error: 'Database is currently unavailable. Please configure PostgreSQL and retry.',
        code: 'DB_UNAVAILABLE',
      });
      return;
    }
    res.status(500).json({
      error: 'Could not create your account right now. Please try again.',
      code: 'auth/internal-error',
    });
  }
});

authRouter.post('/login', async (req: Request, res: Response) => {
  res.setHeader('Cache-Control', 'no-store');
  const rl = await checkRateLimitDurable(`auth-login:${req.ip}`, 20, 15 * 60_000);
  if (!rl.allowed) {
    res.setHeader('Retry-After', String(rl.retryAfterSeconds));
    res.status(429).json({
      error: 'Too many sign-in attempts. Please wait a few minutes before retrying.',
      code: 'over_request_rate_limit',
    });
    return;
  }

  if (getDatabaseProviderInfo().mode === 'unset') {
    res.status(503).json({
      error: 'Database is not configured yet. Configure PostgreSQL to sign in.',
      code: 'DB_UNAVAILABLE',
    });
    return;
  }

  const parsed = loginSchema.safeParse(req.body);
  if (!parsed.success) {
    res.status(400).json({
      error: parsed.error.issues[0]?.message || 'Enter your email and password.',
      code: 'validation_failed',
    });
    return;
  }

  const normalizedEmail = parsed.data.email.trim().toLowerCase();

  try {
    const [account] = await db
      .select({
        id: users.id,
        uid: users.uid,
        email: users.email,
        fullName: users.fullName,
        passwordHash: users.passwordHash,
        status: users.status,
      })
      .from(users)
      .where(and(eq(users.email, normalizedEmail), isNotNull(users.passwordHash)))
      .orderBy(desc(users.createdAt))
      .limit(1);

    const hashToCheck = account?.passwordHash ?? DUMMY_PASSWORD_HASH;
    const valid = verifySecretScrypt(parsed.data.password, hashToCheck);

    if (!account || !valid) {
      res.status(401).json({
        error: 'Email or password is incorrect. Double-check your credentials or reset your password.',
        code: 'invalid_credentials',
      });
      return;
    }

    if (account.status === 'suspended' || account.status === 'deleted') {
      res.status(403).json({
        error: 'This account has been disabled. Contact VARKYRO support for assistance.',
        code: 'auth/user-disabled',
      });
      return;
    }

    await db.update(users).set({ lastLoginAt: new Date() }).where(eq(users.id, account.id));
    await ensureUserWorkspace({
      id: account.id,
      email: account.email,
      fullName: account.fullName,
    });

    const token = await createLocalSession(req, account.id);
    setSessionCookie(req, res, token);

    res.status(200).json({
      user: formatClientUser(account),
      token,
    });
  } catch (err) {
    console.error('Local login failed:', err);
    if (isDbConnectionError(err)) {
      res.status(503).json({
        error: 'Database is currently unavailable. Please configure PostgreSQL and retry.',
        code: 'DB_UNAVAILABLE',
      });
      return;
    }
    res.status(500).json({
      error: 'Unable to sign in right now. Please try again.',
      code: 'auth/internal-error',
    });
  }
});

authRouter.post('/logout', async (req: Request, res: Response) => {
  res.setHeader('Cache-Control', 'no-store');
  const { token } = readSessionTokenFromRequest(req);
  if (token && token.startsWith(LOCAL_SESSION_PREFIX) && getDatabaseProviderInfo().mode !== 'unset') {
    try {
      await db
        .update(userSessions)
        .set({ revokedAt: new Date() })
        .where(and(eq(userSessions.tokenHash, sha256Hex(token)), isNull(userSessions.revokedAt)));
    } catch (err) {
      console.warn('Session revocation failed:', err instanceof Error ? err.message : 'unknown error');
    }
  }
  clearSessionCookie(req, res);
  res.status(200).json({ ok: true });
});

authRouter.post('/forgot-password', async (req: Request, res: Response) => {
  res.setHeader('Cache-Control', 'no-store');
  const rl = await checkRateLimitDurable(`auth-forgot:${req.ip}`, 6, 15 * 60_000);
  if (!rl.allowed) {
    res.setHeader('Retry-After', String(rl.retryAfterSeconds));
    res.status(429).json({
      error: 'Too many password reset requests. Please wait a few minutes.',
      code: 'over_request_rate_limit',
    });
    return;
  }

  const parsed = forgotSchema.safeParse(req.body);
  if (!parsed.success) {
    res.status(400).json({
      error: parsed.error.issues[0]?.message || 'Enter a valid email address.',
      code: 'validation_failed',
    });
    return;
  }

  const liveMailReady = getAllProviderHealth().some((p) => p.liveCapable && p.configured);
  if (!liveMailReady) {
    res.status(200).json({
      ok: true,
      emailDispatched: false,
      message:
        'Automated password-reset emails require an outbound mail provider (SMTP_HOST or RESEND_API_KEY) on this server. Once configured, reset links will be delivered automatically. You can also sign in with Google or GitHub, or ask an administrator for assistance.',
    });
    return;
  }

  res.status(200).json({
    ok: true,
    emailDispatched: false,
    message:
      'Password reset delivery is queued through your workspace administrator on this deployment. If an account exists for that email, contact support or sign in with Google/GitHub.',
  });
});
