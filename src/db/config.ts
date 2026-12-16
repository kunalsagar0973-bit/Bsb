import type { PoolConfig } from 'pg';

export type PostgresProviderKind = 'supabase_postgres' | 'cloudsql_postgres' | 'postgres';

export interface DatabaseEnv {
  SUPABASE_DB_URL?: string;
  POSTGRES_URL?: string;
  DATABASE_URL?: string;
  SQL_HOST?: string;
  SQL_PORT?: string;
  SQL_USER?: string;
  SQL_PASSWORD?: string;
  SQL_DB_NAME?: string;
  SQL_SSL?: string;
  SQL_SSL_CA?: string;
  SQL_POOL_MAX?: string;
  SQL_PROVIDER?: string;
  PGHOST?: string;
  PGPORT?: string;
  PGUSER?: string;
  PGPASSWORD?: string;
  PGDATABASE?: string;
  PGSSLMODE?: string;
}

export interface DatabaseProviderInfo {
  provider: PostgresProviderKind;
  label: string;
  sslEnabled: boolean;
  mode: 'connection_string' | 'discrete_sql' | 'discrete_pg' | 'unset';
}

function parseHostname(urlOrHost: string): string {
  const trimmed = urlOrHost.trim();
  if (!trimmed) return '';
  if (trimmed.includes('://')) {
    try {
      return new URL(trimmed).hostname.toLowerCase();
    } catch {
      return trimmed.toLowerCase();
    }
  }
  return trimmed.toLowerCase();
}

function isSupabaseHost(hostname: string): boolean {
  return hostname.endsWith('.supabase.co') || hostname.endsWith('.supabase.com');
}

function isManagedTlsHost(hostname: string): boolean {
  return (
    isSupabaseHost(hostname) ||
    hostname.endsWith('.neon.tech') ||
    hostname.endsWith('.render.com') ||
    hostname.endsWith('.rlwy.net') ||
    hostname.endsWith('.rds.amazonaws.com')
  );
}

export function resolveSslConfig(
  env: DatabaseEnv,
  hostname: string,
  connectionString?: string,
): PoolConfig['ssl'] {
  const explicit = (env.SQL_SSL ?? '').trim().toLowerCase();
  const pgMode = (env.PGSSLMODE ?? '').trim().toLowerCase();

  if (explicit === 'false' || explicit === '0' || explicit === 'disable' || pgMode === 'disable') {
    return undefined;
  }

  const ca = (env.SQL_SSL_CA ?? '').trim();
  if (ca) {
    return {
      rejectUnauthorized: true,
      ca: ca.replace(/\\n/g, '\n'),
    };
  }

  const urlRequiresSsl = Boolean(connectionString && /[?&]sslmode=(require|verify-ca|verify-full)/i.test(connectionString));
  if (
    explicit === 'true' ||
    explicit === '1' ||
    explicit === 'require' ||
    pgMode === 'require' ||
    pgMode === 'verify-ca' ||
    pgMode === 'verify-full' ||
    urlRequiresSsl ||
    isManagedTlsHost(hostname)
  ) {
    return { rejectUnauthorized: false };
  }

  return undefined;
}

export function buildPoolConfig(env: DatabaseEnv = process.env as DatabaseEnv): PoolConfig {
  const max = Math.max(2, Math.min(50, Number(env.SQL_POOL_MAX || 10) || 10));
  const base: PoolConfig = {
    max,
    idleTimeoutMillis: 30_000,
    connectionTimeoutMillis: 15_000,
  };

  const connUrl = (env.SUPABASE_DB_URL ?? env.POSTGRES_URL ?? env.DATABASE_URL ?? '').trim();
  if (connUrl) {
    const hostname = parseHostname(connUrl);
    const ssl = resolveSslConfig(env, hostname, connUrl);
    return ssl ? { ...base, connectionString: connUrl, ssl } : { ...base, connectionString: connUrl };
  }

  if (env.SQL_HOST?.trim()) {
    const host = env.SQL_HOST.trim();
    const portNum = Number(env.SQL_PORT || 0);
    const ssl = resolveSslConfig(env, parseHostname(host));
    return {
      ...base,
      host,
      ...(portNum > 0 ? { port: portNum } : {}),
      user: env.SQL_USER,
      password: env.SQL_PASSWORD,
      database: env.SQL_DB_NAME,
      ...(ssl ? { ssl } : {}),
    };
  }

  if (env.PGHOST?.trim()) {
    const host = env.PGHOST.trim();
    const portNum = Number(env.PGPORT || 0);
    const ssl = resolveSslConfig(env, parseHostname(host));
    return {
      ...base,
      host,
      ...(portNum > 0 ? { port: portNum } : {}),
      user: env.PGUSER,
      password: env.PGPASSWORD,
      database: env.PGDATABASE,
      ...(ssl ? { ssl } : {}),
    };
  }

  return {
    ...base,
    host: env.SQL_HOST,
    user: env.SQL_USER,
    password: env.SQL_PASSWORD,
    database: env.SQL_DB_NAME,
  };
}

export function getDatabaseProviderInfo(env: DatabaseEnv = process.env as DatabaseEnv): DatabaseProviderInfo {
  const override = (env.SQL_PROVIDER ?? '').trim().toLowerCase();
  const supabaseUrl = (env.SUPABASE_DB_URL ?? '').trim();
  const postgresUrl = (env.POSTGRES_URL ?? '').trim();
  const databaseUrl = (env.DATABASE_URL ?? '').trim();
  const sqlHost = (env.SQL_HOST ?? '').trim();
  const pgHost = (env.PGHOST ?? '').trim();

  const connUrl = supabaseUrl || postgresUrl || databaseUrl;
  const hostname = parseHostname(connUrl || sqlHost || pgHost);
  const sslEnabled = Boolean(resolveSslConfig(env, hostname, connUrl));
  const mode: DatabaseProviderInfo['mode'] = connUrl
    ? 'connection_string'
    : sqlHost
    ? 'discrete_sql'
    : pgHost
    ? 'discrete_pg'
    : 'unset';

  if (override === 'supabase' || override === 'supabase_postgres' || supabaseUrl || isSupabaseHost(hostname)) {
    return { provider: 'supabase_postgres', label: 'Supabase PostgreSQL', sslEnabled, mode };
  }
  if (override === 'cloudsql' || override === 'cloudsql_postgres') {
    return { provider: 'cloudsql_postgres', label: 'PostgreSQL (Cloud SQL)', sslEnabled, mode };
  }
  if (override === 'postgres' || postgresUrl || databaseUrl || pgHost || isManagedTlsHost(hostname)) {
    return { provider: 'postgres', label: 'PostgreSQL Database', sslEnabled, mode };
  }
  if (sqlHost) {
    return { provider: 'cloudsql_postgres', label: 'PostgreSQL (Cloud SQL)', sslEnabled, mode };
  }
  return { provider: 'cloudsql_postgres', label: 'PostgreSQL Database', sslEnabled, mode };
}
