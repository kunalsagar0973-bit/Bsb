import { defineConfig } from 'drizzle-kit';
import * as dotenv from 'dotenv';
import { resolveSslConfig } from './config.ts';

dotenv.config();

const connectionUrl = (process.env['SUPABASE_DB_URL'] ?? process.env['POSTGRES_URL'] ?? process.env['DATABASE_URL'] ?? '').trim();

let dbCredentials:
  | { url: string }
  | { host: string; port?: number; user: string; password: string; database: string; ssl: boolean | { rejectUnauthorized: boolean; ca?: string } };

if (connectionUrl) {
  dbCredentials = { url: connectionUrl };
} else {
  const sqlHost = process.env['SQL_HOST'] ?? process.env['PGHOST'];
  const sqlDbName = process.env['SQL_DB_NAME'] ?? process.env['PGDATABASE'];
  const user = process.env['SQL_ADMIN_USER'] ?? process.env['SQL_USER'] ?? process.env['PGUSER'];
  const password = process.env['SQL_ADMIN_PASSWORD'] ?? process.env['SQL_PASSWORD'] ?? process.env['PGPASSWORD'];
  const port = Number(process.env['SQL_PORT'] ?? process.env['PGPORT'] ?? 0);

  if (!sqlHost) throw new Error('SQL_HOST (or SUPABASE_DB_URL / POSTGRES_URL) must be set in environment variables.');
  if (!sqlDbName) throw new Error('SQL_DB_NAME must be set in environment variables.');
  if (!user) throw new Error('SQL_ADMIN_USER or SQL_USER must be set in environment variables.');
  if (!password) throw new Error('SQL_ADMIN_PASSWORD or SQL_PASSWORD must be set in environment variables.');

  const ssl = resolveSslConfig(process.env, sqlHost.toLowerCase());
  dbCredentials = {
    host: sqlHost,
    ...(port > 0 ? { port } : {}),
    user,
    password,
    database: sqlDbName,
    ssl: ssl ? (ssl as { rejectUnauthorized: boolean; ca?: string }) : false,
  };
}

export default defineConfig({
  schema: './src/db/schema.ts',
  out: './drizzle',
  dialect: 'postgresql',
  schemaFilter: ['public'],
  dbCredentials,
  verbose: true,
});
