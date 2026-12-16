import type { NextFunction, Request, Response } from 'express';

export interface CorsEnv {
  APP_URL?: string;
  PUBLIC_SITE_URL?: string;
  ALLOWED_ORIGINS?: string;
}

function normalizeOrigin(raw: string): string | null {
  const trimmed = raw.trim();
  if (!trimmed || trimmed === '*') return null;
  try {
    const parsed = new URL(trimmed);
    if (parsed.protocol !== 'http:' && parsed.protocol !== 'https:') return null;
    return parsed.origin.toLowerCase();
  } catch {
    return null;
  }
}

export function parseAllowedOrigins(env: CorsEnv = process.env as CorsEnv): Set<string> {
  const set = new Set<string>();
  for (const candidate of [env.APP_URL ?? '', env.PUBLIC_SITE_URL ?? '']) {
    const origin = normalizeOrigin(candidate);
    if (origin) set.add(origin);
  }
  for (const part of (env.ALLOWED_ORIGINS ?? '').split(',')) {
    const origin = normalizeOrigin(part);
    if (origin) set.add(origin);
  }
  return set;
}

export function isOriginAllowed(origin: string | undefined, env: CorsEnv = process.env as CorsEnv): boolean {
  if (!origin) return false;
  const normalized = normalizeOrigin(origin);
  if (!normalized) return false;
  return parseAllowedOrigins(env).has(normalized);
}

/**
 * Strict allowlist CORS middleware. Never reflects wildcard '*' or arbitrary origins.
 * Same-origin requests without an Origin header pass through untouched.
 */
export function corsMiddleware(req: Request, res: Response, next: NextFunction): void {
  const origin = req.headers.origin;
  if (!origin) {
    next();
    return;
  }

  res.append('Vary', 'Origin');
  if (isOriginAllowed(origin)) {
    res.setHeader('Access-Control-Allow-Origin', origin);
    res.setHeader('Access-Control-Allow-Credentials', 'true');
    res.setHeader('Access-Control-Allow-Methods', 'GET,POST,PUT,PATCH,DELETE,OPTIONS');
    res.setHeader(
      'Access-Control-Allow-Headers',
      'Authorization,Content-Type,Idempotency-Key,X-Workspace-Id,X-Api-Key,X-Requested-With',
    );
    res.setHeader('Access-Control-Max-Age', '600');
  }

  if (req.method === 'OPTIONS') {
    res.status(204).end();
    return;
  }
  next();
}
