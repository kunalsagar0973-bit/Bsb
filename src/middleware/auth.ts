import type { NextFunction, Request, Response } from 'express';
import { and, asc, eq, gt, isNull } from 'drizzle-orm';
import { getFirebaseAdminAuth } from '../lib/firebase-admin.ts';
import { getSupabaseAdmin } from '../lib/supabase-admin.ts';
import { db } from '../db/index.ts';
import { apiKeys, userSessions, users, workspaceMembers, workspaces } from '../db/schema.ts';
import { generateSlug, isUuid, sha256Hex } from '../server/crypto.ts';
import { checkRateLimitDurable } from '../server/rate-limit.ts';
import type { RbacRole } from '../shared/catalog.ts';

const INITIAL_OWNER_EMAIL = 'kunalsagar0973@gmail.com';
export const SESSION_COOKIE_NAME = 'vrk_session';
export const LOCAL_SESSION_PREFIX = 'vrk_sess_';

export function isConfiguredAdminEmail(email: string): boolean {
  const normalized = email.trim().toLowerCase();
  if (!normalized) return false;
  if (normalized === INITIAL_OWNER_EMAIL) return true;
  const envList = (process.env['ADMIN_EMAILS'] ?? '')
    .split(',')
    .map((e) => e.trim().toLowerCase())
    .filter(Boolean);
  return envList.includes(normalized);
}

export function parseCookieHeader(header: string | undefined): Record<string, string> {
  const out: Record<string, string> = {};
  if (!header) return out;
  for (const part of header.split(';')) {
    const idx = part.indexOf('=');
    if (idx <= 0) continue;
    const key = part.slice(0, idx).trim();
    const rawVal = part.slice(idx + 1).trim();
    if (!key) continue;
    try {
      out[key] = decodeURIComponent(rawVal);
    } catch {
      out[key] = rawVal;
    }
  }
  return out;
}

export function readSessionTokenFromRequest(req: Request): { token: string | null; viaCookie: boolean } {
  const authHeader = req.headers.authorization;
  if (authHeader && authHeader.startsWith('Bearer ')) {
    const token = authHeader.slice('Bearer '.length).trim();
    if (token) return { token, viaCookie: false };
  }
  const cookies = parseCookieHeader(req.headers.cookie);
  const cookieToken = cookies[SESSION_COOKIE_NAME]?.trim() || '';
  if (cookieToken) return { token: cookieToken, viaCookie: true };
  return { token: null, viaCookie: false };
}

function isSameOriginOrCustomHeader(req: Request): boolean {
  const method = req.method.toUpperCase();
  if (method === 'GET' || method === 'HEAD' || method === 'OPTIONS') return true;
  const requestedWith = String(req.headers['x-requested-with'] ?? '').trim();
  if (requestedWith === 'XMLHttpRequest') return true;
  const origin = req.headers.origin;
  if (!origin) return false;
  try {
    const originHost = new URL(origin).host.toLowerCase();
    const forwardedHost = String(req.headers['x-forwarded-host'] ?? '').split(',')[0]?.trim().toLowerCase();
    const host = String(req.headers.host ?? '').trim().toLowerCase();
    return Boolean(originHost && (originHost === forwardedHost || originHost === host));
  } catch {
    return false;
  }
}

export async function resolveLocalSession(token: string): Promise<AuthenticatedUser | null> {
  if (!token || !token.startsWith(LOCAL_SESSION_PREFIX) || token.length < 24 || token.length > 200) {
    return null;
  }
  const tokenHash = sha256Hex(token);
  const [row] = await db
    .select({
      sessionId: userSessions.id,
      userId: users.id,
      uid: users.uid,
      email: users.email,
      fullName: users.fullName,
      status: users.status,
      isPlatformAdmin: users.isPlatformAdmin,
      mfaEnabled: users.mfaEnabled,
    })
    .from(userSessions)
    .innerJoin(users, eq(userSessions.userId, users.id))
    .where(
      and(
        eq(userSessions.tokenHash, tokenHash),
        isNull(userSessions.revokedAt),
        gt(userSessions.expiresAt, new Date()),
      ),
    )
    .limit(1);

  if (!row) return null;

  void db
    .update(userSessions)
    .set({ lastSeenAt: new Date() })
    .where(eq(userSessions.id, row.sessionId))
    .catch(() => {});

  return {
    id: row.userId,
    uid: row.uid,
    email: row.email,
    fullName: row.fullName,
    status: row.status,
    isPlatformAdmin: row.isPlatformAdmin,
    mfaEnabled: row.mfaEnabled,
  };
}

export interface AuthenticatedUser {
  id: string;
  uid: string;
  email: string;
  fullName: string | null;
  status: string;
  isPlatformAdmin: boolean;
  mfaEnabled: boolean;
}

export interface AuthRequest extends Request {
  requestId?: string;
  authUser?: AuthenticatedUser;
  workspace?: {
    id: string;
    name: string;
    slug: string;
    planId: string;
    monthlyQuota: number;
    status: string;
    role: RbacRole;
    region: string;
    billingCurrency: string;
  };
  apiKeyContext?: {
    id: string;
    workspaceId: string;
    environment: 'test' | 'live';
    scopes: string[];
    prefix: string;
  };
}

export async function ensureUserWorkspace(user: {
  id: string;
  email: string;
  fullName: string | null;
}): Promise<boolean> {
  const normalizedEmail = user.email.trim().toLowerCase();
  await db
    .update(workspaceMembers)
    .set({ userId: user.id, status: 'active' })
    .where(and(eq(workspaceMembers.email, normalizedEmail), isNull(workspaceMembers.userId)));

  const memberships = await db
    .select({ id: workspaceMembers.id })
    .from(workspaceMembers)
    .where(eq(workspaceMembers.userId, user.id))
    .limit(1);

  if (memberships.length > 0) return false;

  const defaultName = user.fullName ? `${user.fullName.split(' ')[0]}'s Workspace` : 'Primary Workspace';
  await db.transaction(async (tx) => {
    const [ws] = await tx
      .insert(workspaces)
      .values({
        ownerId: user.id,
        name: defaultName,
        slug: generateSlug(defaultName),
        planId: 'free',
        monthlyQuota: 1000,
        billingCurrency: 'INR',
        region: 'ap-south-1',
      })
      .returning();

    await tx.insert(workspaceMembers).values({
      workspaceId: ws!.id,
      userId: user.id,
      email: normalizedEmail,
      role: 'Owner',
      status: 'active',
    });
  });
  return true;
}

export async function syncFirebaseUser(params: {
  uid: string;
  email: string;
  emailVerified?: boolean;
  name?: string | null;
  ip?: string | null;
  userAgent?: string | null;
}): Promise<AuthenticatedUser> {
  const normalizedEmail = params.email.trim().toLowerCase();
  const shouldBeAdmin = Boolean(params.emailVerified) && isConfiguredAdminEmail(normalizedEmail);

  let u: typeof users.$inferSelect | undefined;
  const [byUid] = await db.select().from(users).where(eq(users.uid, params.uid)).limit(1);
  if (byUid) {
    const [updated] = await db
      .update(users)
      .set({
        email: normalizedEmail,
        fullName: params.name?.trim() ? params.name.trim() : byUid.fullName,
        isPlatformAdmin: shouldBeAdmin ? true : byUid.isPlatformAdmin,
        lastLoginAt: new Date(),
      })
      .where(eq(users.id, byUid.id))
      .returning();
    u = updated!;
  } else {
    // Only link an existing user by email when the identity provider confirms email ownership
    if (params.emailVerified) {
      const [byEmail] = await db.select().from(users).where(eq(users.email, normalizedEmail)).limit(1);
      if (byEmail) {
        const [linked] = await db
          .update(users)
          .set({
            uid: params.uid,
            fullName: params.name?.trim() ? params.name.trim() : byEmail.fullName,
            isPlatformAdmin: shouldBeAdmin ? true : byEmail.isPlatformAdmin,
            lastLoginAt: new Date(),
          })
          .where(eq(users.id, byEmail.id))
          .returning();
        u = linked!;
      }
    }
    if (!u) {
      const [inserted] = await db
        .insert(users)
        .values({
          uid: params.uid,
          email: normalizedEmail,
          fullName: params.name?.trim() || null,
          isPlatformAdmin: shouldBeAdmin,
          lastLoginAt: new Date(),
        })
        .onConflictDoUpdate({
          target: users.uid,
          set: {
            email: normalizedEmail,
            lastLoginAt: new Date(),
          },
        })
        .returning();
      u = inserted!;
    }
  }

  const createdWorkspace = await ensureUserWorkspace({
    id: u.id,
    email: u.email,
    fullName: u.fullName,
  });

  if (createdWorkspace) {
    await db.insert(userSessions).values({
      userId: u.id,
      label: 'Initial web session',
      ipHash: params.ip ? sha256Hex(params.ip).slice(0, 24) : null,
      userAgent: (params.userAgent ?? '').slice(0, 240) || null,
    });
  }

  return {
    id: u.id,
    uid: u.uid,
    email: u.email,
    fullName: u.fullName,
    status: u.status,
    isPlatformAdmin: u.isPlatformAdmin,
    mfaEnabled: u.mfaEnabled,
  };
}

export const requireAuth = async (req: AuthRequest, res: Response, next: NextFunction): Promise<void> => {
  const rl = await checkRateLimitDurable(`auth:${req.ip}`, 240, 60_000);
  if (!rl.allowed) {
    res.setHeader('Retry-After', String(rl.retryAfterSeconds));
    res.status(429).json({ error: 'Too many authenticated requests. Please retry shortly.', code: 'RATE_LIMITED' });
    return;
  }

  const { token, viaCookie } = readSessionTokenFromRequest(req);
  if (!token) {
    res.status(401).json({ error: 'Unauthorized: Missing authentication token.', code: 'UNAUTHORIZED' });
    return;
  }

  if (viaCookie && !isSameOriginOrCustomHeader(req)) {
    res.status(403).json({ error: 'Forbidden: Cross-site request check failed.', code: 'CSRF_REJECTED' });
    return;
  }

  try {
    if (token.startsWith(LOCAL_SESSION_PREFIX)) {
      const localUser = await resolveLocalSession(token);
      if (!localUser) {
        res.status(401).json({ error: 'Unauthorized: Invalid or expired session token.', code: 'INVALID_TOKEN' });
        return;
      }
      if (localUser.status === 'suspended' || localUser.status === 'deleted') {
        res.status(403).json({ error: `Account is ${localUser.status}.`, code: 'ACCOUNT_DISABLED' });
        return;
      }
      req.authUser = localUser;
      next();
      return;
    }

    let verified: { uid: string; email: string; emailVerified: boolean; name: string | null } | null = null;
    const supabaseAdmin = getSupabaseAdmin();
    const forcedProvider = (process.env['AUTH_PROVIDER'] ?? '').trim().toLowerCase();

    if (supabaseAdmin && forcedProvider !== 'firebase') {
      const { data, error } = await supabaseAdmin.auth.getUser(token);
      if (!error && data.user?.email) {
        verified = {
          uid: `sb:${data.user.id}`,
          email: data.user.email,
          emailVerified: Boolean(data.user.email_confirmed_at || data.user.confirmed_at),
          name:
            typeof data.user.user_metadata?.['full_name'] === 'string'
              ? data.user.user_metadata['full_name']
              : typeof data.user.user_metadata?.['name'] === 'string'
              ? data.user.user_metadata['name']
              : null,
        };
      }
    }

    if (!verified && forcedProvider !== 'supabase') {
      const fbAuth = getFirebaseAdminAuth();
      if (fbAuth) {
        const decoded = await fbAuth.verifyIdToken(token);
        if (decoded.email) {
          verified = {
            uid: decoded.uid,
            email: decoded.email,
            emailVerified: Boolean(decoded.email_verified),
            name: decoded.name ?? null,
          };
        }
      }
    }

    if (!verified || !verified.email) {
      res.status(401).json({ error: 'Unauthorized: Invalid or expired session token.', code: 'INVALID_TOKEN' });
      return;
    }

    const synced = await syncFirebaseUser({
      uid: verified.uid,
      email: verified.email,
      emailVerified: verified.emailVerified,
      name: verified.name,
      ip: req.ip,
      userAgent: req.headers['user-agent'] ?? null,
    });
    if (synced.status === 'suspended' || synced.status === 'deleted') {
      res.status(403).json({ error: `Account is ${synced.status}.`, code: 'ACCOUNT_DISABLED' });
      return;
    }
    req.authUser = synced;
    next();
  } catch (err) {
    console.error('Session token verification failed:', err);
    res.status(401).json({ error: 'Unauthorized: Invalid or expired session token.', code: 'INVALID_TOKEN' });
  }
};

export const requireWorkspace = (allowedRoles?: RbacRole[]) => {
  return async (req: AuthRequest, res: Response, next: NextFunction): Promise<void> => {
    if (!req.authUser) {
      res.status(401).json({ error: 'Unauthorized', code: 'UNAUTHORIZED' });
      return;
    }
    const requestedId = String(req.headers['x-workspace-id'] ?? req.query['workspaceId'] ?? '').trim();
    if (requestedId && !isUuid(requestedId)) {
      res.status(400).json({ error: 'Invalid workspace identifier.', code: 'INVALID_WORKSPACE_ID' });
      return;
    }
    try {
      const rows = await db
        .select({
          id: workspaces.id,
          name: workspaces.name,
          slug: workspaces.slug,
          planId: workspaces.planId,
          monthlyQuota: workspaces.monthlyQuota,
          status: workspaces.status,
          region: workspaces.region,
          billingCurrency: workspaces.billingCurrency,
          role: workspaceMembers.role,
        })
        .from(workspaceMembers)
        .innerJoin(workspaces, eq(workspaceMembers.workspaceId, workspaces.id))
        .where(
          requestedId
            ? and(eq(workspaceMembers.userId, req.authUser.id), eq(workspaces.id, requestedId))
            : eq(workspaceMembers.userId, req.authUser.id),
        )
        .orderBy(asc(workspaces.createdAt))
        .limit(1);

      const ws = rows[0];
      if (!ws) {
        res.status(403).json({ error: 'Forbidden: Workspace access denied.', code: 'WORKSPACE_FORBIDDEN' });
        return;
      }

      const role = ws.role as RbacRole;
      if (allowedRoles && allowedRoles.length && !allowedRoles.includes(role)) {
        res.status(403).json({
          error: `Forbidden: Role "${role}" does not have permission for this action.`,
          code: 'INSUFFICIENT_ROLE',
        });
        return;
      }

      req.workspace = {
        id: ws.id,
        name: ws.name,
        slug: ws.slug,
        planId: ws.planId,
        monthlyQuota: ws.monthlyQuota,
        status: ws.status,
        region: ws.region,
        billingCurrency: ws.billingCurrency,
        role,
      };
      next();
    } catch (err) {
      console.error('Workspace lookup failed:', err);
      res.status(500).json({ error: 'Failed to resolve workspace context.', code: 'DB_ERROR' });
    }
  };
};

export const requireAdmin = (req: AuthRequest, res: Response, next: NextFunction): void => {
  if (!req.authUser?.isPlatformAdmin) {
    res.status(403).json({ error: 'Forbidden: Platform administrator privileges required.', code: 'ADMIN_REQUIRED' });
    return;
  }
  next();
};

export const requireApiKey = (requiredScope?: string) => {
  return async (req: AuthRequest, res: Response, next: NextFunction): Promise<void> => {
    const authHeader = req.headers.authorization;
    const rawKey =
      authHeader?.startsWith('Bearer ') ? authHeader.slice(7).trim() : String(req.headers['x-api-key'] ?? '').trim();

    if (!rawKey || (!rawKey.startsWith('vrk_test_') && !rawKey.startsWith('vrk_live_'))) {
      res.status(401).json({
        error: 'Missing or invalid VARKYRO API key. Expected Bearer vrk_test_... or vrk_live_....',
        code: 'INVALID_API_KEY',
      });
      return;
    }

    try {
      const hashed = sha256Hex(rawKey);
      const [keyRow] = await db
        .select()
        .from(apiKeys)
        .where(and(eq(apiKeys.hashedSecret, hashed), isNull(apiKeys.revokedAt)))
        .limit(1);

      if (!keyRow) {
        res.status(401).json({ error: 'API key is invalid or revoked.', code: 'INVALID_API_KEY' });
        return;
      }

      if (requiredScope && !keyRow.scopes.includes('*') && !keyRow.scopes.includes(requiredScope)) {
        res.status(403).json({
          error: `API key lacks required scope: ${requiredScope}.`,
          code: 'MISSING_SCOPE',
        });
        return;
      }

      // Fire-and-forget lastUsedAt update
      void db
        .update(apiKeys)
        .set({ lastUsedAt: new Date() })
        .where(eq(apiKeys.id, keyRow.id))
        .catch(() => {});

      req.apiKeyContext = {
        id: keyRow.id,
        workspaceId: keyRow.workspaceId,
        environment: keyRow.environment as 'test' | 'live',
        scopes: keyRow.scopes,
        prefix: keyRow.prefix,
      };
      next();
    } catch (err) {
      console.error('API key authentication failed:', err);
      res.status(500).json({ error: 'Authentication service error.', code: 'DB_ERROR' });
    }
  };
};
