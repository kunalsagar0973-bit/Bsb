import { drizzle } from 'drizzle-orm/node-postgres';
import { Pool } from 'pg';
import * as schema from './schema.ts';
import { buildPoolConfig } from './config.ts';

export { buildPoolConfig, getDatabaseProviderInfo, resolveSslConfig } from './config.ts';
export type { DatabaseEnv, DatabaseProviderInfo, PostgresProviderKind } from './config.ts';

declare global {
  var _varkyroPostgresPool: Pool | undefined;
}

export const createPool = (): Pool => {
  if (!global._varkyroPostgresPool) {
    // Pool is created lazily with zero boot-time pool.connect() calls.
    global._varkyroPostgresPool = new Pool(buildPoolConfig());

    global._varkyroPostgresPool.on('error', (err) => {
      console.error('Unexpected error on idle SQL pool client:', err);
    });
  }
  return global._varkyroPostgresPool;
};

export const pool = createPool();
export const db = drizzle(pool, { schema });
