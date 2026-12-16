-- VARKYRO Customer & Account Database Migration for Supabase PostgreSQL
-- Single Source of Truth for: users, workspaces, RBAC, email accounts, sender identities,
-- domains, DNS checks, plans, subscriptions, invoices, payments, API keys, SMTP credentials,
-- audit logs, and sync outbox events.
--
-- High-throughput Email Engine data (messages, recipients, queue_jobs, delivery_events,
-- webhook_attempts) is owned by the server-side Firebase Firestore Engine store when dual-store
-- mode is enabled. Never expose the Supabase service_role key in browser code.

create extension if not exists "pgcrypto";

create table if not exists public.users (
  id uuid primary key default gen_random_uuid(),
  auth_user_id uuid unique references auth.users(id) on delete set null,
  uid text not null unique,
  email text not null,
  full_name text,
  status text not null default 'active' check (status in ('active', 'suspended', 'deleted')),
  is_platform_admin boolean not null default false,
  mfa_enabled boolean not null default false,
  notification_prefs jsonb not null default '{"securityAlerts":true,"bounceAlerts":true,"billingNotices":true}'::jsonb,
  last_login_at timestamptz default now(),
  created_at timestamptz not null default now()
);

create table if not exists public.workspaces (
  id uuid primary key default gen_random_uuid(),
  owner_id uuid not null references public.users(id) on delete cascade,
  name text not null,
  slug text not null unique,
  plan_id text not null default 'free',
  monthly_quota integer not null default 1000,
  status text not null default 'active' check (status in ('active', 'throttled', 'suspended')),
  region text not null default 'ap-south-1',
  billing_currency text not null default 'INR',
  overage_policy text not null default 'reject',
  retention_days integer not null default 30,
  created_at timestamptz not null default now()
);

create table if not exists public.workspace_members (
  id uuid primary key default gen_random_uuid(),
  workspace_id uuid not null references public.workspaces(id) on delete cascade,
  user_id uuid references public.users(id) on delete cascade,
  email text not null,
  role text not null default 'Developer' check (role in ('Owner', 'Admin', 'Developer', 'Marketer', 'Billing', 'Viewer')),
  status text not null default 'active',
  created_at timestamptz not null default now(),
  unique (workspace_id, email)
);
create index if not exists idx_workspace_members_user on public.workspace_members(user_id);

create table if not exists public.domains (
  id uuid primary key default gen_random_uuid(),
  workspace_id uuid not null references public.workspaces(id) on delete cascade,
  domain text not null,
  purpose text not null default 'sending' check (purpose in ('sending', 'inbound', 'both')),
  region text not null default 'ap-south-1',
  status text not null default 'pending' check (status in ('pending', 'verified', 'failed', 'suspended')),
  ownership_token text not null,
  dkim_selector text not null,
  dkim_public_key text not null,
  dkim_private_key_enc text not null,
  spf_expected text not null,
  dmarc_expected text not null,
  mx_expected text not null,
  ownership_status text not null default 'pending',
  dkim_status text not null default 'pending',
  spf_status text not null default 'pending',
  dmarc_status text not null default 'pending',
  mx_status text not null default 'pending',
  last_checked_at timestamptz,
  verified_at timestamptz,
  created_at timestamptz not null default now(),
  unique (workspace_id, domain)
);

create table if not exists public.dns_checks (
  id uuid primary key default gen_random_uuid(),
  domain_id uuid not null references public.domains(id) on delete cascade,
  workspace_id uuid not null references public.workspaces(id) on delete cascade,
  record_type text not null,
  host text not null,
  expected_value text not null,
  observed_value text,
  resolver text not null,
  result text not null,
  diagnostic text not null,
  duration_ms integer not null default 0,
  checked_at timestamptz not null default now()
);
create index if not exists idx_dns_checks_domain on public.dns_checks(domain_id, checked_at desc);

create table if not exists public.email_accounts (
  id uuid primary key default gen_random_uuid(),
  workspace_id uuid not null references public.workspaces(id) on delete cascade,
  user_id uuid references public.users(id) on delete set null,
  domain_id uuid references public.domains(id) on delete set null,
  address text not null,
  display_name text,
  account_type text not null default 'mailbox' check (account_type in ('mailbox', 'alias', 'system')),
  status text not null default 'active' check (status in ('active', 'suspended', 'deleted')),
  quota_mb integer not null default 250,
  used_bytes integer not null default 0,
  created_at timestamptz not null default now(),
  updated_at timestamptz not null default now(),
  unique (workspace_id, address)
);

create table if not exists public.sender_identities (
  id uuid primary key default gen_random_uuid(),
  workspace_id uuid not null references public.workspaces(id) on delete cascade,
  domain_id uuid references public.domains(id) on delete set null,
  email text not null,
  display_name text not null,
  reply_to text,
  is_default boolean not null default false,
  status text not null default 'pending' check (status in ('pending', 'verified', 'disabled')),
  created_at timestamptz not null default now(),
  updated_at timestamptz not null default now(),
  unique (workspace_id, email)
);

create table if not exists public.api_keys (
  id uuid primary key default gen_random_uuid(),
  workspace_id uuid not null references public.workspaces(id) on delete cascade,
  name text not null,
  environment text not null default 'test' check (environment in ('test', 'live')),
  prefix text not null,
  hashed_secret text not null unique,
  scopes jsonb not null default '["emails:send"]'::jsonb,
  last_used_at timestamptz,
  revoked_at timestamptz,
  created_at timestamptz not null default now()
);
create index if not exists idx_api_keys_ws on public.api_keys(workspace_id);

create table if not exists public.smtp_credentials (
  id uuid primary key default gen_random_uuid(),
  workspace_id uuid not null references public.workspaces(id) on delete cascade,
  label text not null,
  environment text not null default 'test' check (environment in ('test', 'live')),
  username text not null unique,
  password_hash text not null,
  rate_limit_per_min integer not null default 60,
  revoked_at timestamptz,
  created_at timestamptz not null default now()
);

create table if not exists public.subscriptions (
  id uuid primary key default gen_random_uuid(),
  workspace_id uuid not null references public.workspaces(id) on delete cascade,
  plan_id text not null,
  provider text not null,
  provider_subscription_id text,
  status text not null default 'active',
  current_period_start timestamptz not null default now(),
  current_period_end timestamptz,
  cancel_at_period_end boolean not null default false,
  created_at timestamptz not null default now()
);

create table if not exists public.invoices (
  id uuid primary key default gen_random_uuid(),
  workspace_id uuid not null references public.workspaces(id) on delete cascade,
  provider text not null,
  provider_invoice_id text,
  plan_id text not null,
  amount_minor integer not null,
  currency text not null default 'INR',
  status text not null default 'pending',
  created_at timestamptz not null default now()
);

create table if not exists public.payments (
  id uuid primary key default gen_random_uuid(),
  workspace_id uuid not null references public.workspaces(id) on delete cascade,
  invoice_id uuid references public.invoices(id) on delete set null,
  provider text not null,
  provider_payment_id text unique,
  amount_minor integer not null,
  currency text not null default 'INR',
  status text not null default 'pending',
  verified_at timestamptz,
  created_at timestamptz not null default now()
);

create table if not exists public.audit_logs (
  id uuid primary key default gen_random_uuid(),
  workspace_id uuid references public.workspaces(id) on delete set null,
  actor_user_id uuid references public.users(id) on delete set null,
  actor_email text,
  actor_type text not null default 'user',
  action text not null,
  resource text not null,
  resource_id text,
  reason text,
  metadata jsonb not null default '{}'::jsonb,
  created_at timestamptz not null default now()
);
create index if not exists idx_audit_logs_ws on public.audit_logs(workspace_id, created_at desc);

create table if not exists public.sync_events (
  id uuid primary key default gen_random_uuid(),
  workspace_id uuid references public.workspaces(id) on delete set null,
  idempotency_key text not null unique,
  target_store text not null check (target_store in ('firestore_engine', 'supabase_postgres')),
  entity_type text not null,
  entity_id text not null,
  operation text not null default 'upsert' check (operation in ('upsert', 'delete')),
  payload jsonb not null default '{}'::jsonb,
  status text not null default 'pending' check (status in ('pending', 'synced', 'retry_scheduled', 'dead_letter')),
  attempts integer not null default 0,
  max_attempts integer not null default 5,
  last_error text,
  next_attempt_at timestamptz not null default now(),
  synced_at timestamptz,
  created_at timestamptz not null default now()
);
create index if not exists idx_sync_events_status on public.sync_events(status, next_attempt_at);

-- Row-Level Security (strict workspace isolation; service_role bypasses for backend worker/API)
alter table public.users enable row level security;
alter table public.workspaces enable row level security;
alter table public.workspace_members enable row level security;
alter table public.domains enable row level security;
alter table public.dns_checks enable row level security;
alter table public.email_accounts enable row level security;
alter table public.sender_identities enable row level security;
alter table public.api_keys enable row level security;
alter table public.smtp_credentials enable row level security;
alter table public.subscriptions enable row level security;
alter table public.invoices enable row level security;
alter table public.payments enable row level security;
alter table public.audit_logs enable row level security;
alter table public.sync_events enable row level security;

create policy "users_select_own" on public.users
  for select using (auth.uid() = auth_user_id);

create policy "users_update_own" on public.users
  for update using (auth.uid() = auth_user_id);

create policy "workspaces_member_read" on public.workspaces
  for select using (
    exists (
      select 1 from public.workspace_members wm
      join public.users u on u.id = wm.user_id
      where wm.workspace_id = workspaces.id and u.auth_user_id = auth.uid()
    )
  );
