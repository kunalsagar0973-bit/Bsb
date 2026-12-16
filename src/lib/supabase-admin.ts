import { createClient, type SupabaseClient } from '@supabase/supabase-js';

let cachedAdmin: SupabaseClient | null = null;
let cachedSignature = '';

export function hasSupabaseServiceRole(): boolean {
  const url = process.env['SUPABASE_URL']?.trim() ?? '';
  const serviceKey = process.env['SUPABASE_SERVICE_ROLE_KEY']?.trim() ?? '';
  return Boolean(url && serviceKey && /^https?:\/\//i.test(url));
}

export function isSupabaseServerConfigured(): boolean {
  const url = process.env['SUPABASE_URL']?.trim() ?? '';
  const key = (process.env['SUPABASE_SERVICE_ROLE_KEY'] ?? process.env['SUPABASE_ANON_KEY'] ?? '').trim();
  return Boolean(url && key && /^https?:\/\//i.test(url));
}

export function getSupabaseAdmin(): SupabaseClient | null {
  if (!isSupabaseServerConfigured()) {
    cachedAdmin = null;
    cachedSignature = '';
    return null;
  }
  const url = process.env['SUPABASE_URL']!.trim();
  const key = (process.env['SUPABASE_SERVICE_ROLE_KEY'] ?? process.env['SUPABASE_ANON_KEY'])!.trim();
  const sig = `${url}::${key.length}:${key.slice(0, 8)}`;
  if (cachedAdmin && cachedSignature === sig) {
    return cachedAdmin;
  }
  cachedAdmin = createClient(url, key, {
    auth: {
      persistSession: false,
      autoRefreshToken: false,
      detectSessionInUrl: false,
    },
  });
  cachedSignature = sig;
  return cachedAdmin;
}
