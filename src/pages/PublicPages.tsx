import React, { useCallback, useEffect, useRef, useState } from 'react';
import { ArrowLeft, ArrowRight, Search } from 'lucide-react';
import { useApp } from '../context/AppContext';
import {
  ADDONS,
  ADDITIONAL_SERVICES,
  ALL_SERVICES,
  CORE_SERVICES,
  CURRENCY_MARKETS,
  DEVELOPER_LANGUAGES,
  INTEGRATIONS,
  MESSAGE_STATES,
  OVERAGE_TIERS,
  PLANS,
} from '../shared/catalog';
import { fetchJsonWithTimeout } from '../lib/http';
import { CopyButton, StatusLabel, formatDateTime } from '../components/BrandMark';
import { IntegrationMark } from '../components/IntegrationMark';

export function ProductsPage() {
  const { navigate } = useApp();
  const [filter, setFilter] = useState<'all' | 'core' | 'additional'>('all');
  const items = filter === 'core' ? CORE_SERVICES : filter === 'additional' ? ADDITIONAL_SERVICES : ALL_SERVICES;

  return (
    <div className="max-w-[1200px] mx-auto px-4 sm:px-6 py-16 space-y-12">
      <div className="space-y-4 max-w-2xl">
        <p className="text-xs text-[#8B8B94]">Product catalogue</p>
        <h1 className="text-4xl font-semibold text-white">24 email infrastructure services</h1>
        <p className="text-base text-[#A1A1AA]">
          Nine core service areas and fifteen additional VARKYRO modules. Each entry reflects its actual implementation status in this codebase.
        </p>
      </div>

      <div className="flex items-center gap-2 border-b border-[#1D1D21] pb-4">
        {[
          { id: 'all', label: `All (${ALL_SERVICES.length})` },
          { id: 'core', label: `Core (${CORE_SERVICES.length})` },
          { id: 'additional', label: `Additional (${ADDITIONAL_SERVICES.length})` },
        ].map((tab) => (
          <button
            key={tab.id}
            type="button"
            onClick={() => setFilter(tab.id as 'all' | 'core' | 'additional')}
            className={`px-3.5 py-1.5 text-xs font-medium rounded-md cursor-pointer ${
              filter === tab.id ? 'bg-white text-[#050505]' : 'text-[#A1A1AA] hover:text-white hover:bg-[#141417]'
            }`}
          >
            {tab.label}
          </button>
        ))}
      </div>

      <div className="grid md:grid-cols-3 border-t border-l border-[#1D1D21]">
        {items.map((svc) => (
          <button
            key={svc.slug}
            type="button"
            onClick={() => navigate(`/products/${svc.slug}`)}
            className="text-left p-6 border-r border-b border-[#1D1D21] hover:bg-[#0B0B0C] transition-colors flex flex-col justify-between gap-5 cursor-pointer"
          >
            <div className="space-y-3">
              <div className="flex items-center justify-between text-xs">
                <span className="text-[#71717A] font-mono">
                  {svc.group === 'core' ? `Core ${String(svc.index).padStart(2, '0')}` : `Add-on ${String(svc.index).padStart(2, '0')}`}
                </span>
                <StatusLabel status={svc.status} />
              </div>
              <h2 className="text-lg font-semibold text-white">{svc.name}</h2>
              <p className="text-sm text-[#A1A1AA] leading-relaxed">{svc.shortDescription}</p>
            </div>
            <span className="inline-flex items-center gap-1 text-xs text-white">
              <span>Inspect module</span>
              <ArrowRight className="w-3.5 h-3.5" />
            </span>
          </button>
        ))}
      </div>
    </div>
  );
}

export function ServiceDetailPage({ slug }: { slug: string }) {
  const { navigate, firebaseUser } = useApp();
  const svc = ALL_SERVICES.find((s) => s.slug === slug);
  if (!svc) {
    return (
      <div className="max-w-[900px] mx-auto px-6 py-24 space-y-4">
        <h1 className="text-2xl font-semibold text-white">Service not found</h1>
        <button type="button" onClick={() => navigate('/products')} className="text-sm text-[#A1A1AA] underline cursor-pointer">
          Return to product catalogue
        </button>
      </div>
    );
  }

  return (
    <div className="max-w-[960px] mx-auto px-6 py-16 space-y-12">
      <button
        type="button"
        onClick={() => navigate('/products')}
        className="inline-flex items-center gap-1.5 text-xs text-[#A1A1AA] hover:text-white cursor-pointer"
      >
        <ArrowLeft className="w-3.5 h-3.5" />
        <span>All services</span>
      </button>

      <div className="space-y-4 border-b border-[#1D1D21] pb-10">
        <div className="flex flex-wrap items-center gap-3 text-xs text-[#8B8B94]">
          <span>{svc.group === 'core' ? 'Core Service Area' : 'Additional VARKYRO Service'}</span>
          <span aria-hidden="true">·</span>
          <StatusLabel status={svc.status} />
        </div>
        <h1 className="text-4xl font-semibold text-white">{svc.name}</h1>
        <p className="text-base text-[#A1A1AA] max-w-2xl leading-relaxed">{svc.shortDescription}</p>
        <div className="pt-3 flex flex-wrap gap-3">
          <button
            type="button"
            onClick={() =>
              navigate(firebaseUser ? `/dashboard${svc.dashboardTab ? `?tab=${svc.dashboardTab}` : ''}` : '/login')
            }
            className="px-5 py-2.5 text-xs font-semibold bg-white text-[#050505] rounded-md hover:bg-[#E4E4E7] cursor-pointer"
          >
            {firebaseUser ? `Open ${svc.name} in Console` : 'Start for Free'}
          </button>
          <button
            type="button"
            onClick={() => navigate('/docs')}
            className="px-4 py-2.5 text-xs font-medium text-[#D4D4D8] border border-[#26262B] rounded-md hover:border-[#52525B] cursor-pointer"
          >
            API Reference
          </button>
        </div>
      </div>

      <div className="grid md:grid-cols-2 gap-10">
        <section className="space-y-3">
          <h2 className="text-base font-semibold text-white">Who it is for</h2>
          <p className="text-sm text-[#A1A1AA] leading-relaxed">{svc.whoItIsFor}</p>
        </section>

        <section className="space-y-3">
          <h2 className="text-base font-semibold text-white">API endpoints</h2>
          <ul className="space-y-1.5 font-mono text-xs text-[#E4E4E7]">
            {svc.apiEndpoints.map((ep) => (
              <li key={ep} className="py-1.5 px-3 bg-[#0B0B0C] border border-[#1D1D21] rounded-md">
                {ep}
              </li>
            ))}
          </ul>
        </section>
      </div>

      <section className="space-y-4 border-t border-[#1D1D21] pt-10">
        <h2 className="text-lg font-semibold text-white">How it works & data flow</h2>
        <ol className="space-y-3">
          {svc.howItWorks.map((step, i) => (
            <li key={step} className="flex gap-4 text-sm text-[#D4D4D8] p-4 bg-[#0B0B0C] border border-[#1D1D21] rounded-md">
              <span className="font-mono text-xs text-[#71717A] tabular-nums shrink-0 mt-0.5">
                {String(i + 1).padStart(2, '0')}
              </span>
              <span>{step}</span>
            </li>
          ))}
        </ol>
      </section>

      <div className="grid md:grid-cols-3 gap-8 border-t border-[#1D1D21] pt-10 text-sm">
        <div className="space-y-2">
          <h3 className="font-semibold text-white">Inputs</h3>
          <p className="text-[#A1A1AA] leading-relaxed">{svc.inputsOutputs.input}</p>
        </div>
        <div className="space-y-2">
          <h3 className="font-semibold text-white">Outputs</h3>
          <p className="text-[#A1A1AA] leading-relaxed">{svc.inputsOutputs.output}</p>
        </div>
        <div className="space-y-2">
          <h3 className="font-semibold text-white">Limits</h3>
          <p className="text-[#A1A1AA] leading-relaxed">{svc.inputsOutputs.limits}</p>
        </div>
      </div>

      <div className="grid md:grid-cols-2 gap-10 border-t border-[#1D1D21] pt-10 text-sm">
        <div className="space-y-2">
          <h3 className="font-semibold text-white">Setup requirements & permissions</h3>
          <ul className="space-y-1.5 text-[#A1A1AA] list-disc pl-4">
            {svc.setupRequirements.map((r) => (
              <li key={r}>{r}</li>
            ))}
          </ul>
        </div>
        <div className="space-y-2">
          <h3 className="font-semibold text-white">Pricing & metering impact</h3>
          <p className="text-[#A1A1AA] leading-relaxed">{svc.pricingImpact}</p>
        </div>
        <div className="space-y-2">
          <h3 className="font-semibold text-white">Errors, retries & troubleshooting</h3>
          <p className="text-[#A1A1AA] leading-relaxed">{svc.errorsAndRetries}</p>
        </div>
        <div className="space-y-2">
          <h3 className="font-semibold text-white">Security & privacy notes</h3>
          <p className="text-[#A1A1AA] leading-relaxed">{svc.securityNotes}</p>
        </div>
      </div>
    </div>
  );
}

export function IntegrationsPage() {
  const { navigate } = useApp();
  const [query, setQuery] = useState('');
  const [statusFilter, setStatusFilter] = useState('all');

  const filtered = INTEGRATIONS.filter((item) => {
    const q = query.trim().toLowerCase();
    const matchText =
      !q ||
      item.name.toLowerCase().includes(q) ||
      item.category.toLowerCase().includes(q) ||
      item.summary.toLowerCase().includes(q);
    const matchStatus = statusFilter === 'all' || item.status === statusFilter;
    return matchText && matchStatus;
  });

  return (
    <div className="max-w-[1200px] mx-auto px-4 sm:px-6 py-16 space-y-10">
      <div className="space-y-3 max-w-2xl">
        <p className="text-xs text-[#8B8B94]">Integrations directory</p>
        <h1 className="text-4xl font-semibold text-white">50 integrations & compatibility notes</h1>
        <p className="text-sm md:text-base text-[#A1A1AA]">
          Listings describe verified compatibility, REST/webhook interoperability, or planned connectors. No card implies a formal commercial partnership.
        </p>
      </div>

      <div className="flex flex-col sm:flex-row gap-3 items-stretch sm:items-center justify-between">
        <div className="relative flex-1 max-w-md">
          <Search className="w-4 h-4 text-[#71717A] absolute left-3 top-1/2 -translate-y-1/2" />
          <input
            type="search"
            value={query}
            onChange={(e) => setQuery(e.target.value)}
            placeholder="Filter by name, category, or workflow..."
            aria-label="Filter integrations"
            className="w-full pl-9 pr-3 py-2 text-sm bg-[#0B0B0C] border border-[#242429] rounded-md text-white focus:border-white outline-none"
          />
        </div>
        <select
          value={statusFilter}
          onChange={(e) => setStatusFilter(e.target.value)}
          aria-label="Filter by compatibility status"
          className="bg-[#0B0B0C] border border-[#242429] text-sm text-white rounded-md px-3 py-2"
        >
          <option value="all">All statuses ({INTEGRATIONS.length})</option>
          <option value="Verified Compatibility">Verified Compatibility</option>
          <option value="REST / Webhook Compatible">REST / Webhook Compatible</option>
          <option value="Awaiting Credentials">Awaiting Credentials</option>
          <option value="Planned">Planned</option>
          <option value="Unavailable">Unavailable</option>
        </select>
      </div>

      {filtered.length === 0 ? (
        <div className="py-16 text-center text-sm text-[#A1A1AA] border border-[#1D1D21] rounded-md">
          No integrations match your filter.
        </div>
      ) : (
        <div className="grid sm:grid-cols-2 lg:grid-cols-3 gap-4">
          {filtered.map((item) => (
            <button
              key={item.slug}
              type="button"
              onClick={() => navigate(`/integrations/${item.slug}`)}
              className="rgb-card text-left p-5 bg-[#0A0A0C] border border-[#1E1E24] rounded-lg hover:bg-[#101014] space-y-3 cursor-pointer"
            >
              <div className="flex items-start justify-between gap-3">
                <div className="flex items-center gap-3 min-w-0">
                  <IntegrationMark slug={item.slug} name={item.name} category={item.category} compact />
                  <div className="min-w-0">
                    <h2 className="text-sm font-semibold text-white truncate">{item.name}</h2>
                    <span className="text-[11px] text-[#71717A] block truncate">{item.category}</span>
                  </div>
                </div>
                <StatusLabel status={item.status} className="shrink-0" />
              </div>
              <p className="text-xs text-[#A1A1AA] leading-relaxed">{item.summary}</p>
            </button>
          ))}
        </div>
      )}
    </div>
  );
}

export function IntegrationDetailPage({ slug }: { slug: string }) {
  const { navigate, firebaseUser } = useApp();
  const item = INTEGRATIONS.find((i) => i.slug === slug);
  if (!item) {
    return (
      <div className="max-w-[900px] mx-auto px-6 py-24 space-y-4">
        <h1 className="text-2xl font-semibold text-white">Integration not found</h1>
        <button type="button" onClick={() => navigate('/integrations')} className="text-sm text-[#A1A1AA] underline cursor-pointer">
          Back to directory
        </button>
      </div>
    );
  }
  const consoleRouteMap: Record<string, { label: string; to: string }> = {
    google: { label: 'Open Sign-In Options', to: '/login?mode=signin' },
    github: { label: 'Open Sign-In Options', to: '/login?mode=signin' },
    resend: { label: 'Configure in Admin Providers', to: '/admin?tab=providers' },
    smtp: { label: 'Configure SMTP Relay', to: '/dashboard?tab=smtp' },
    razorpay: { label: 'Open Billing Settings', to: '/dashboard?tab=billing' },
    paddle: { label: 'Open Billing Settings', to: '/dashboard?tab=billing' },
    supabase: { label: 'View Architecture & Quotas', to: '/admin?tab=architecture' },
    firebase: { label: 'View Architecture & Quotas', to: '/admin?tab=architecture' },
    postgresql: { label: 'View Architecture & Quotas', to: '/admin?tab=architecture' },
    webhooks: { label: 'Manage Webhook Endpoints', to: '/dashboard?tab=webhooks' },
  };
  const directAction = consoleRouteMap[item.slug];
  return (
    <div className="max-w-[900px] mx-auto px-6 py-16 space-y-10">
      <button type="button" onClick={() => navigate('/integrations')} className="inline-flex items-center gap-1.5 text-xs text-[#A1A1AA] hover:text-white cursor-pointer">
        <ArrowLeft className="w-3.5 h-3.5" />
        <span>All integrations</span>
      </button>
      <div className="space-y-4 border-b border-[#1D1D21] pb-8">
        <div className="flex items-center gap-3 text-xs text-[#8B8B94]">
          <span>{item.category}</span>
          <span aria-hidden="true">·</span>
          <StatusLabel status={item.status} />
        </div>
        <div className="flex items-center gap-4">
          <IntegrationMark slug={item.slug} name={item.name} category={item.category} />
          <h1 className="text-3xl sm:text-4xl font-semibold text-white">{item.name}</h1>
        </div>
        <p className="text-base text-[#A1A1AA]">{item.summary}</p>
        <div className="pt-2 flex flex-wrap gap-3">
          {directAction ? (
            <button
              type="button"
              onClick={() => navigate(firebaseUser || directAction.to.startsWith('/login') ? directAction.to : '/login')}
              className="px-4 py-2 text-xs font-semibold bg-white text-[#050505] rounded-md hover:bg-[#E4E4E7] cursor-pointer"
            >
              {directAction.label}
            </button>
          ) : (
            <button
              type="button"
              onClick={() => navigate(firebaseUser ? '/dashboard?tab=api-keys' : '/login')}
              className="px-4 py-2 text-xs font-semibold bg-white text-[#050505] rounded-md hover:bg-[#E4E4E7] cursor-pointer"
            >
              {firebaseUser ? 'Create API Key in Console' : 'Start Free to Connect'}
            </button>
          )}
          <button
            type="button"
            onClick={() => navigate('/docs')}
            className="px-4 py-2 text-xs font-medium text-[#D4D4D8] border border-[#26262C] hover:border-[#52525B] rounded-md cursor-pointer"
          >
            Read API Docs
          </button>
        </div>
      </div>
      <div className="grid md:grid-cols-2 gap-10 text-sm">
        <div className="space-y-2">
          <h2 className="font-semibold text-white">Supported workflow</h2>
          <p className="text-[#A1A1AA] leading-relaxed">{item.workflow}</p>
        </div>
        <div className="space-y-2">
          <h2 className="font-semibold text-white">Credentials required</h2>
          <ul className="space-y-1.5 text-[#D4D4D8] font-mono text-xs">
            {item.credentialsRequired.map((c) => (
              <li key={c} className="px-3 py-1.5 bg-[#0B0B0C] border border-[#1D1D21] rounded-md">{c}</li>
            ))}
          </ul>
        </div>
        <div className="space-y-2">
          <h2 className="font-semibold text-white">Setup steps</h2>
          <ol className="space-y-2 text-[#A1A1AA] list-decimal pl-4">
            {item.setupSteps.map((s) => (
              <li key={s}>{s}</li>
            ))}
          </ol>
        </div>
        <div className="space-y-4">
          <div className="space-y-1.5">
            <h2 className="font-semibold text-white">Permissions</h2>
            <p className="text-[#A1A1AA] leading-relaxed">{item.permissions}</p>
          </div>
          <div className="space-y-1.5">
            <h2 className="font-semibold text-white">Troubleshooting</h2>
            <p className="text-[#A1A1AA] leading-relaxed">{item.troubleshooting}</p>
          </div>
        </div>
      </div>
    </div>
  );
}

export function DevelopersPage() {
  const { navigate } = useApp();
  return (
    <div className="max-w-[1100px] mx-auto px-6 py-16 space-y-12">
      <div className="space-y-3 max-w-2xl">
        <p className="text-xs text-[#8B8B94]">Developers & SDKs</p>
        <h1 className="text-4xl font-semibold text-white">REST-first API, OpenAPI 3.1, honest SDK status</h1>
        <p className="text-base text-[#A1A1AA]">
          Integrate today over HTTPS JSON or download the generated OpenAPI specification. Official published package SDKs are tracked on the roadmap and will only be marked released once published and tested.
        </p>
        <div className="pt-3 flex flex-wrap gap-3">
          <a
            href="/v1/openapi.json"
            target="_blank"
            rel="noreferrer"
            className="px-5 py-2.5 text-xs font-semibold bg-white text-[#050505] rounded-md hover:bg-[#E4E4E7]"
          >
            Download openapi.json
          </a>
          <button
            type="button"
            onClick={() => navigate('/docs')}
            className="px-4 py-2.5 text-xs font-medium text-white border border-[#26262B] rounded-md hover:border-[#52525B] cursor-pointer"
          >
            Open Documentation
          </button>
        </div>
      </div>

      <div className="overflow-x-auto border border-[#1D1D21] rounded-md">
        <table className="w-full text-left text-sm">
          <thead className="bg-[#0B0B0C] border-b border-[#1D1D21] text-xs text-[#8B8B94]">
            <tr>
              <th className="px-4 py-3 font-medium">Language / Protocol</th>
              <th className="px-4 py-3 font-medium">REST / Direct Status</th>
              <th className="px-4 py-3 font-medium">Official Package SDK</th>
            </tr>
          </thead>
          <tbody className="divide-y divide-[#1D1D21]">
            {DEVELOPER_LANGUAGES.map((l) => (
              <tr key={l.id} className="hover:bg-[#0B0B0C]">
                <td className="px-4 py-3 font-medium text-white">{l.name}</td>
                <td className="px-4 py-3 text-[#D4D4D8]">{l.status}</td>
                <td className="px-4 py-3 text-xs text-[#8B8B94]">
                  {l.id === 'curl' || l.id === 'smtp'
                    ? 'Not applicable'
                    : l.id === 'nodejs' || l.id === 'python'
                    ? 'Phase 1 roadmap (use REST today)'
                    : 'Phase 2 roadmap (use REST today)'}
                </td>
              </tr>
            ))}
          </tbody>
        </table>
      </div>
    </div>
  );
}

export function DocsPage() {
  const hmacExample = `import crypto from 'node:crypto';

export function verifyVarkyroWebhook(rawBody: string, header: string, secret: string): boolean {
  const parts = Object.fromEntries(header.split(',').map((p) => p.split('=')));
  const timestamp = parts.t;
  const sig = parts.v1;
  if (!timestamp || !sig) return false;
  const expected = crypto.createHmac('sha256', secret).update(\`\${timestamp}.\${rawBody}\`).digest('hex');
  return crypto.timingSafeEqual(Buffer.from(sig, 'hex'), Buffer.from(expected, 'hex'));
}`;

  const endpoints = [
    ['POST', '/v1/emails', 'emails:send', 'Send a single email (supports templates, scheduling, Idempotency-Key).'],
    ['POST', '/v1/emails/batch', 'emails:send', 'Submit up to 50 emails with per-item acceptance outcomes.'],
    ['GET', '/v1/emails', 'emails:read', 'List workspace messages scoped to key environment.'],
    ['GET', '/v1/emails/:id', 'emails:read', 'Retrieve message status, recipients, and event timeline.'],
    ['POST', '/v1/emails/:id/cancel', 'emails:send', 'Cancel a queued or scheduled email before worker lease.'],
    ['POST', '/v1/domains', 'domains:manage', 'Register domain and generate unique TXT/DKIM/SPF/DMARC/MX records.'],
    ['GET', '/v1/domains/:id/dns', 'domains:read', 'Fetch generated DNS records and check history.'],
    ['POST', '/v1/domains/:id/verify', 'domains:manage', 'Trigger real public DNS resolution checks.'],
    ['POST', '/v1/api-keys', 'keys:manage', 'Create a scoped API key (secret revealed once).'],
    ['POST', '/v1/webhooks', 'webhooks:manage', 'Register an HMAC-signed webhook endpoint.'],
    ['POST', '/v1/otp/send', 'otp:manage', 'Generate and enqueue a hashed 6-digit OTP email.'],
    ['POST', '/v1/otp/verify', 'otp:manage', 'Verify a 6-digit OTP code with max 5 attempts.'],
    ['POST', '/v1/verify-email', 'emails:read', 'Run passive syntax, disposable, and live MX risk check.'],
    ['GET', '/v1/usage', 'usage:read', 'Read current billing-period usage ledger and quota.'],
    ['GET', '/v1/events', 'events:read', 'Read chronological delivery events with timestamp cursor.'],
    ['POST', '/v1/inbound/receive', 'HMAC header', 'Ingest signed parsed inbound email payload from MTA.'],
  ];

  return (
    <div className="max-w-[1000px] mx-auto px-6 py-16 space-y-14">
      <div className="space-y-3 border-b border-[#1D1D21] pb-8">
        <p className="text-xs text-[#8B8B94]">Documentation</p>
        <h1 className="text-4xl font-semibold text-white">VARKYRO API & Engineering Reference</h1>
        <p className="text-base text-[#A1A1AA]">
          Everything documented here corresponds directly to live server routes implemented in this workspace.
        </p>
      </div>

      <section className="space-y-4">
        <h2 className="text-2xl font-semibold text-white">Quickstart</h2>
        <ol className="space-y-2.5 text-sm text-[#D4D4D8] list-decimal pl-5 leading-relaxed">
          <li>Sign in to create your workspace (starts on the Free tier with 1,000 monthly sends).</li>
          <li>Open <strong>API Keys</strong> and create a <code className="text-white">vrk_test_...</code> key with <code className="text-white">emails:send</code> scope.</li>
          <li>Send your first test request to <code className="text-white">POST /v1/emails</code>. Test sends are captured by the local VARKYRO sandbox so no external recipient receives accidental mail.</li>
          <li>Before switching to <code className="text-white">live</code>, add your domain under <strong>Domains</strong>, publish the generated DNS records, click <strong>Verify DNS</strong>, and configure <code className="text-white">SMTP_HOST</code> or <code className="text-white">RESEND_API_KEY</code> in server Secrets.</li>
        </ol>
      </section>

      <section className="space-y-4">
        <h2 className="text-2xl font-semibold text-white">REST API Surface</h2>
        <div className="overflow-x-auto border border-[#1D1D21] rounded-md">
          <table className="w-full text-left text-xs">
            <thead className="bg-[#0B0B0C] border-b border-[#1D1D21] text-[#8B8B94]">
              <tr>
                <th className="px-4 py-3 font-medium">Method</th>
                <th className="px-4 py-3 font-medium">Endpoint</th>
                <th className="px-4 py-3 font-medium">Scope</th>
                <th className="px-4 py-3 font-medium">Purpose</th>
              </tr>
            </thead>
            <tbody className="divide-y divide-[#1D1D21]">
              {endpoints.map(([method, ep, scope, desc]) => (
                <tr key={method + ep} className="hover:bg-[#0B0B0C]">
                  <td className="px-4 py-2.5 font-mono text-white font-semibold">{method}</td>
                  <td className="px-4 py-2.5 font-mono text-[#E4E4E7] whitespace-nowrap">{ep}</td>
                  <td className="px-4 py-2.5 font-mono text-[#A1A1AA] whitespace-nowrap">{scope}</td>
                  <td className="px-4 py-2.5 text-[#D4D4D8]">{desc}</td>
                </tr>
              ))}
            </tbody>
          </table>
        </div>
      </section>

      <section className="space-y-4">
        <h2 className="text-2xl font-semibold text-white">Message state model</h2>
        <p className="text-sm text-[#A1A1AA]">
          VARKYRO treats API acceptance, queueing, provider acceptance, and verified recipient delivery as distinct lifecycle states.
        </p>
        <div className="overflow-x-auto border border-[#1D1D21] rounded-md">
          <table className="w-full text-left text-xs">
            <thead className="bg-[#0B0B0C] border-b border-[#1D1D21] text-[#8B8B94]">
              <tr>
                <th className="px-4 py-3 font-medium">State</th>
                <th className="px-4 py-3 font-medium">Meaning</th>
              </tr>
            </thead>
            <tbody className="divide-y divide-[#1D1D21]">
              {MESSAGE_STATES.map((s) => (
                <tr key={s.key}>
                  <td className="px-4 py-2.5 font-mono"><StatusLabel status={s.key} /></td>
                  <td className="px-4 py-2.5 text-[#D4D4D8]">{s.meaning}</td>
                </tr>
              ))}
            </tbody>
          </table>
        </div>
      </section>

      <section className="space-y-4">
        <h2 className="text-2xl font-semibold text-white">Verifying webhook signatures</h2>
        <p className="text-sm text-[#A1A1AA]">
          Every outgoing webhook includes <code className="text-white">X-Varkyro-Signature: t=&lt;unix&gt;,v1=&lt;hmac_hex&gt;</code> and <code className="text-white">X-Varkyro-Event-Id</code> for idempotent deduplication.
        </p>
        <div data-theme-keep="dark" className="bg-[#0B0B0C] border border-[#222226] rounded-md overflow-hidden">
          <div className="px-4 py-2.5 border-b border-[#1D1D21] flex items-center justify-between text-xs text-[#A1A1AA] font-mono">
            <span>TypeScript · HMAC-SHA256 verification</span>
            <CopyButton value={hmacExample} />
          </div>
          <pre className="p-4 text-xs leading-6 font-mono text-[#E4E4E7] overflow-x-auto">
            <code>{hmacExample}</code>
          </pre>
        </div>
      </section>
    </div>
  );
}

export function PricingPage() {
  const { navigate, firebaseUser } = useApp();
  const [currency, setCurrency] = useState('INR');
  const market = CURRENCY_MARKETS.find((m) => m.code === currency) ?? CURRENCY_MARKETS[0]!;

  return (
    <div className="max-w-[1200px] mx-auto px-6 py-16 space-y-16">
      <div className="flex flex-col md:flex-row md:items-end justify-between gap-6">
        <div className="space-y-3 max-w-2xl">
          <p className="text-xs text-[#8B8B94]">Pricing proposals</p>
          <h1 className="text-4xl font-semibold text-white">Transparent, proposed plans</h1>
          <p className="text-sm md:text-base text-[#A1A1AA]">
            These figures are the proposed indicative prices from the VARKYRO blueprint and are not final commercial commitments until delivery provider costs, taxes, and payment-gateway approvals are completed.
          </p>
        </div>
        <div className="space-y-1">
          <label htmlFor="pricing-currency" className="block text-xs text-[#8B8B94]">
            Currency / Market
          </label>
          <select
            id="pricing-currency"
            value={currency}
            onChange={(e) => setCurrency(e.target.value)}
            className="bg-[#0B0B0C] border border-[#26262B] text-sm text-white rounded-md px-3.5 py-2"
          >
            {CURRENCY_MARKETS.map((m) => (
              <option key={m.code} value={m.code}>
                {m.label}
              </option>
            ))}
          </select>
          <div className="text-xs text-[#71717A]">{market.gateway}</div>
        </div>
      </div>

      <div className="grid sm:grid-cols-2 lg:grid-cols-3 border-t border-l border-[#1D1D21]">
        {PLANS.map((plan) => (
          <div key={plan.id} className="p-6 border-r border-b border-[#1D1D21] bg-[#09090A] flex flex-col justify-between gap-6">
            <div className="space-y-3">
              <h2 className="text-xl font-semibold text-white">{plan.name}</h2>
              <p className="text-xs text-[#A1A1AA]">{plan.audience}</p>
              <div className="pt-2 font-mono text-3xl font-semibold text-white tabular-nums">
                {plan.prices[currency] ?? plan.prices['INR']}
                {!plan.custom && <span className="text-xs font-sans font-normal text-[#8B8B94]"> / mo</span>}
              </div>
              <p className="text-xs text-[#71717A]">
                {currency === 'INR' && !plan.custom && plan.inrMonthly > 0
                  ? 'Excludes applicable GST (18%). Same base price across all Indian states.'
                  : plan.custom
                  ? 'Contract-based pricing'
                  : 'Indicative proposal; FX/tax review pending'}
              </p>
              <ul className="space-y-2 text-xs text-[#D4D4D8] pt-4 border-t border-[#1D1D21]">
                {plan.highlights.map((h) => (
                  <li key={h}>{h}</li>
                ))}
              </ul>
            </div>
            <button
              type="button"
              onClick={() => navigate(plan.custom ? '/contact' : firebaseUser ? '/dashboard?tab=billing' : '/login')}
              className={`w-full py-2.5 px-4 text-xs font-semibold rounded-md cursor-pointer ${
                plan.id === 'growth'
                  ? 'bg-white text-[#050505] hover:bg-[#E4E4E7]'
                  : 'bg-[#141417] text-white border border-[#2A2A30] hover:border-[#52525B]'
              }`}
            >
              {plan.custom ? 'Contact Sales' : plan.id === 'free' ? 'Start Free' : 'Select in Billing'}
            </button>
          </div>
        ))}
      </div>

      {/* Concrete comparison matrix */}
      <section className="space-y-4">
        <h2 className="text-2xl font-semibold text-white">Plan limits comparison</h2>
        <div className="overflow-x-auto border border-[#1D1D21] rounded-md">
          <table className="w-full text-left text-xs">
            <thead className="bg-[#0B0B0C] border-b border-[#1D1D21] text-[#8B8B94]">
              <tr>
                <th className="px-4 py-3 font-medium">Plan</th>
                <th className="px-4 py-3 font-medium text-right">Monthly Sends</th>
                <th className="px-4 py-3 font-medium text-right">Domains</th>
                <th className="px-4 py-3 font-medium text-right">Team Seats</th>
                <th className="px-4 py-3 font-medium text-right">Log Retention</th>
              </tr>
            </thead>
            <tbody className="divide-y divide-[#1D1D21] font-mono tabular-nums">
              {PLANS.map((p) => (
                <tr key={p.id}>
                  <td className="px-4 py-3 font-sans font-medium text-white">{p.name}</td>
                  <td className="px-4 py-3 text-right text-[#D4D4D8]">{p.monthlyQuota.toLocaleString()}{p.custom ? '+' : ''}</td>
                  <td className="px-4 py-3 text-right text-[#D4D4D8]">{p.maxDomains}</td>
                  <td className="px-4 py-3 text-right text-[#D4D4D8]">{p.maxTeamMembers}</td>
                  <td className="px-4 py-3 text-right text-[#D4D4D8]">{p.retentionDays} days</td>
                </tr>
              ))}
            </tbody>
          </table>
        </div>
      </section>

      <div className="grid md:grid-cols-2 gap-10">
        <section className="space-y-4">
          <h2 className="text-xl font-semibold text-white">Indicative overage tiers (INR)</h2>
          <div className="border border-[#1D1D21] rounded-md divide-y divide-[#1D1D21] text-sm">
            {OVERAGE_TIERS.map((o) => (
              <div key={o.extra} className="px-4 py-3 flex items-center justify-between">
                <span className="text-[#D4D4D8]">{o.extra}</span>
                <span className="font-mono text-white tabular-nums">{o.price}</span>
              </div>
            ))}
          </div>
        </section>

        <section className="space-y-4">
          <h2 className="text-xl font-semibold text-white">Optional add-ons</h2>
          <div className="border border-[#1D1D21] rounded-md divide-y divide-[#1D1D21] text-sm">
            {ADDONS.map((a) => (
              <div key={a.name} className="px-4 py-3 flex items-center justify-between gap-4">
                <div>
                  <div className="text-[#FAFAFA]">{a.name}</div>
                  <div className="text-xs text-[#71717A]">{a.note}</div>
                </div>
                <span className="font-mono text-xs text-white whitespace-nowrap tabular-nums">{a.price}</span>
              </div>
            ))}
          </div>
        </section>
      </div>
    </div>
  );
}

export function SecurityPage() {
  const pillars = [
    ['Identity & Access', 'Firebase Authentication verifies signed ID tokens on every request. Workspaces enforce six-tier RBAC (Owner, Admin, Developer, Marketer, Billing, Viewer). Optional RFC 6238 authenticator MFA with hashed recovery codes is supported per user.'],
    ['Secrets & Key Management', 'API keys are SHA-256 hashed at rest and shown once on creation. SMTP credentials use scrypt. DKIM private keys, webhook signing secrets, and TOTP secrets are encrypted with AES-256-GCM using server-side environment keys.'],
    ['Tenant Isolation', 'Every tenant-owned PostgreSQL table includes a non-null workspace_id indexed with created_at. Every query scopes explicitly to the authenticated user’s active workspace.'],
    ['DNS & SSRF Protection', 'Domain onboarding rejects IP literals, localhost, and reserved TLDs. Outbound webhook endpoints block loopback, link-local, and RFC 1918 private networks both by URL parsing and resolved DNS addresses.'],
    ['Safe Email Rendering', 'Untrusted inbound and preview HTML is sanitized with DOMPurify and displayed inside a sandboxed iframe with scripts, forms, and same-origin access disabled.'],
    ['Abuse & Compliance Controls', 'Consent-only broadcast sending, one-click RFC 8058 unsubscribe, automatic bounce/complaint suppression, per-workspace rate limits, domain suspension, audited admin actions, and GDPR/DPDP account export and deletion.'],
  ];

  return (
    <div className="max-w-[1000px] mx-auto px-6 py-16 space-y-12">
      <div className="space-y-3 max-w-2xl">
        <p className="text-xs text-[#8B8B94]">Security</p>
        <h1 className="text-4xl font-semibold text-white">Security architecture & operational controls</h1>
        <p className="text-base text-[#A1A1AA]">
          Controls implemented directly inside VARKYRO. Before public launch, complete external penetration testing and jurisdiction-specific legal review (India DPDP, GDPR, CAN-SPAM).
        </p>
      </div>
      <div className="grid md:grid-cols-2 gap-8">
        {pillars.map(([title, desc]) => (
          <div key={title} className="p-6 bg-[#0B0B0C] border border-[#1D1D21] rounded-md space-y-2.5">
            <h2 className="text-base font-semibold text-white">{title}</h2>
            <p className="text-sm text-[#A1A1AA] leading-relaxed">{desc}</p>
          </div>
        ))}
      </div>
    </div>
  );
}

export function StatusPage() {
  const [data, setData] = useState<{
    checkedAt: string;
    overallStatus?: string;
    activeIncidentCount?: number;
    components: Array<{ group: string; name: string; status: string; detail: string }>;
    incidents: Array<{ id: string; title: string; component: string; severity: string; status: string; message: string; createdAt: string }>;
  } | null>(null);
  const [loading, setLoading] = useState(true);
  const [unavailable, setUnavailable] = useState<string | null>(null);
  const controllerRef = useRef<AbortController | null>(null);

  const load = useCallback(async () => {
    controllerRef.current?.abort();
    const controller = new AbortController();
    controllerRef.current = controller;
    setLoading(true);
    setUnavailable(null);
    const res = await fetchJsonWithTimeout<{
      checkedAt: string;
      overallStatus?: string;
      activeIncidentCount?: number;
      components: Array<{ group: string; name: string; status: string; detail: string }>;
      incidents?: Array<{ id: string; title: string; component: string; severity: string; status: string; message: string; createdAt: string }>;
    }>('/api/public/status', { signal: controller.signal }, 8_000);
    if (controller.signal.aborted) return;
    if (res.ok && res.data && Array.isArray(res.data.components)) {
      setData({ ...res.data, incidents: Array.isArray(res.data.incidents) ? res.data.incidents : [] });
    } else {
      setData(null);
      setUnavailable('The live status endpoint could not be reached right now. Please retry in a moment.');
    }
    setLoading(false);
  }, []);

  useEffect(() => {
    void load();
    return () => controllerRef.current?.abort();
  }, [load]);

  return (
    <div className="max-w-[960px] mx-auto px-4 sm:px-6 py-16 space-y-12">
      <div className="flex flex-wrap items-end justify-between gap-4 border-b border-[#1D1D21] pb-8">
        <div className="space-y-2">
          <div className="flex flex-wrap items-center gap-2.5 text-xs text-[#8B8B94]">
            <span>System status</span>
            {data?.overallStatus && (
              <>
                <span aria-hidden="true">·</span>
                <StatusLabel status={data.overallStatus} />
              </>
            )}
          </div>
          <h1 className="text-4xl font-semibold text-white">Live component health</h1>
          <p className="text-sm text-[#A1A1AA]">
            Separates VARKYRO application health from third-party delivery providers and payment gateways. No fabricated uptime percentages are displayed.
          </p>
        </div>
        <button
          type="button"
          onClick={() => void load()}
          className="px-4 py-2 text-xs font-medium text-white border border-[#26262B] hover:border-[#52525B] rounded-md cursor-pointer"
        >
          Refresh checks
        </button>
      </div>

      {unavailable && (
        <div
          role="status"
          className="p-4 text-sm text-amber-200 bg-amber-950/20 border border-amber-800/50 rounded-md flex flex-wrap items-center justify-between gap-3"
        >
          <span>{unavailable}</span>
          <button
            type="button"
            onClick={() => void load()}
            className="px-3 py-1.5 text-xs font-medium text-white border border-amber-600/60 hover:bg-amber-900/30 rounded-md cursor-pointer"
          >
            Retry checks
          </button>
        </div>
      )}
      {loading && <div className="text-sm text-[#A1A1AA]">Running live health checks...</div>}

      {data && !loading && (
        <>
          <div className="border border-[#1D1D21] rounded-md divide-y divide-[#1D1D21]">
            {data.components.map((c) => (
              <div key={c.name} className="p-4 flex flex-col sm:flex-row sm:items-center justify-between gap-2">
                <div>
                  <div className="text-xs text-[#71717A]">{c.group}</div>
                  <div className="text-sm font-medium text-white">{c.name}</div>
                  <div className="text-xs text-[#A1A1AA] mt-0.5">{c.detail}</div>
                </div>
                <StatusLabel status={c.status} />
              </div>
            ))}
          </div>
          <p className="text-xs text-[#71717A]">Last checked: {formatDateTime(data.checkedAt)}</p>

          <section className="space-y-4">
            <h2 className="text-xl font-semibold text-white">Incident history</h2>
            {(data.incidents ?? []).length === 0 ? (
              <div className="p-6 text-sm text-[#A1A1AA] border border-[#1D1D21] rounded-md">
                No incidents have been published yet.
              </div>
            ) : (
              <div className="space-y-3">
                {(data.incidents ?? []).map((inc) => (
                  <div key={inc.id} className="p-5 bg-[#0B0B0C] border border-[#1D1D21] rounded-md space-y-2">
                    <div className="flex flex-wrap items-center justify-between gap-2">
                      <h3 className="text-base font-semibold text-white">{inc.title}</h3>
                      <div className="flex items-center gap-3 text-xs">
                        <StatusLabel status={inc.severity} />
                        <span className="text-[#52525B]">·</span>
                        <StatusLabel status={inc.status} />
                      </div>
                    </div>
                    <p className="text-sm text-[#A1A1AA]">{inc.message}</p>
                    <div className="text-xs text-[#71717A]">
                      {inc.component} · {formatDateTime(inc.createdAt)}
                    </div>
                  </div>
                ))}
              </div>
            )}
          </section>
        </>
      )}
    </div>
  );
}

export function AboutPage() {
  const { navigate } = useApp();
  return (
    <div className="max-w-[900px] mx-auto px-6 py-16 space-y-8">
      <p className="text-xs text-[#8B8B94]">About VARKYRO</p>
      <h1 className="text-4xl font-semibold text-white">Reliability-first email infrastructure.</h1>
      <p className="text-base text-[#A1A1AA] leading-relaxed">
        VARKYRO is engineered as a modular monolith backed by PostgreSQL so developers and businesses can inspect every message, queue lease, DNS check, webhook attempt, and billing record with zero guesswork.
      </p>
      <p className="text-base text-[#A1A1AA] leading-relaxed">
        Instead of inflating dashboards with fake delivery percentages or silently charging overages, VARKYRO separates accepted, queued, provider-accepted, delivered, deferred, bounced, complained, and failed states explicitly.
      </p>
      <div className="pt-4">
        <button
          type="button"
          onClick={() => navigate('/contact')}
          className="px-5 py-2.5 text-xs font-semibold bg-white text-[#050505] rounded-md hover:bg-[#E4E4E7] cursor-pointer"
        >
          Contact the team
        </button>
      </div>
    </div>
  );
}

export function ContactPage() {
  const [name, setName] = useState('');
  const [email, setEmail] = useState('');
  const [company, setCompany] = useState('');
  const [topic, setTopic] = useState('enterprise');
  const [message, setMessage] = useState('');
  const [busy, setBusy] = useState(false);
  const [error, setError] = useState<string | null>(null);
  const [success, setSuccess] = useState<string | null>(null);

  const handleSubmit = async (e: React.FormEvent) => {
    e.preventDefault();
    setBusy(true);
    setError(null);
    setSuccess(null);
    try {
      const res = await fetchJsonWithTimeout<{ message?: string; error?: string }>(
        '/api/public/contact',
        {
          method: 'POST',
          headers: { 'Content-Type': 'application/json' },
          body: JSON.stringify({ name, email, company, topic, message }),
        },
        10_000,
      );
      if (!res.ok) throw new Error(res.data?.error || res.error || 'Submission failed.');
      setSuccess(res.data?.message || 'Thanks for reaching out. Your message has been recorded.');
      setName('');
      setEmail('');
      setCompany('');
      setMessage('');
    } catch (err: unknown) {
      setError(err instanceof Error ? err.message : 'Submission failed.');
    } finally {
      setBusy(false);
    }
  };

  return (
    <div className="max-w-[680px] mx-auto px-6 py-16 space-y-8">
      <div className="space-y-2">
        <p className="text-xs text-[#8B8B94]">Contact</p>
        <h1 className="text-4xl font-semibold text-white">Get in touch</h1>
        <p className="text-sm text-[#A1A1AA]">
          Submissions are saved directly to PostgreSQL and reviewed inside the VARKYRO Admin Panel.
        </p>
      </div>

      {error && <div className="p-3.5 text-xs text-red-300 border border-red-900/60 rounded-md">{error}</div>}
      {success && <div className="p-3.5 text-xs text-emerald-300 border border-emerald-900/60 rounded-md">{success}</div>}

      <form onSubmit={handleSubmit} className="space-y-4">
        <div className="grid sm:grid-cols-2 gap-4">
          <div className="space-y-1.5">
            <label htmlFor="c-name" className="block text-xs text-[#D4D4D8]">Name</label>
            <input id="c-name" required value={name} onChange={(e) => setName(e.target.value)} className="w-full px-3 py-2 text-sm bg-[#0B0B0C] border border-[#242429] rounded-md text-white" />
          </div>
          <div className="space-y-1.5">
            <label htmlFor="c-email" className="block text-xs text-[#D4D4D8]">Work email</label>
            <input id="c-email" type="email" required value={email} onChange={(e) => setEmail(e.target.value)} className="w-full px-3 py-2 text-sm bg-[#0B0B0C] border border-[#242429] rounded-md text-white" />
          </div>
        </div>
        <div className="grid sm:grid-cols-2 gap-4">
          <div className="space-y-1.5">
            <label htmlFor="c-company" className="block text-xs text-[#D4D4D8]">Company (optional)</label>
            <input id="c-company" value={company} onChange={(e) => setCompany(e.target.value)} className="w-full px-3 py-2 text-sm bg-[#0B0B0C] border border-[#242429] rounded-md text-white" />
          </div>
          <div className="space-y-1.5">
            <label htmlFor="c-topic" className="block text-xs text-[#D4D4D8]">Topic</label>
            <select id="c-topic" value={topic} onChange={(e) => setTopic(e.target.value)} className="w-full px-3 py-2 text-sm bg-[#0B0B0C] border border-[#242429] rounded-md text-white">
              <option value="enterprise">Enterprise & custom volume</option>
              <option value="support">Technical support</option>
              <option value="security">Security & abuse report</option>
              <option value="billing">Billing & pricing</option>
              <option value="general">General inquiry</option>
            </select>
          </div>
        </div>
        <div className="space-y-1.5">
          <label htmlFor="c-msg" className="block text-xs text-[#D4D4D8]">Message</label>
          <textarea id="c-msg" required rows={5} minLength={10} value={message} onChange={(e) => setMessage(e.target.value)} className="w-full px-3 py-2 text-sm bg-[#0B0B0C] border border-[#242429] rounded-md text-white" />
        </div>
        <button type="submit" disabled={busy} className="px-6 py-2.5 text-sm font-semibold bg-white text-[#050505] rounded-md hover:bg-[#E4E4E7] disabled:opacity-60 cursor-pointer">
          {busy ? 'Sending...' : 'Send inquiry'}
        </button>
      </form>
    </div>
  );
}

export function LegalPage({ doc }: { doc: 'terms' | 'privacy' | 'aup' }) {
  const titles = {
    terms: 'Terms of Service',
    privacy: 'Privacy Policy',
    aup: 'Acceptable Use Policy',
  };
  return (
    <div className="max-w-[820px] mx-auto px-6 py-16 space-y-8 text-sm text-[#D4D4D8] leading-relaxed">
      <div className="space-y-2 border-b border-[#1D1D21] pb-6">
        <p className="text-xs text-amber-400">Draft baseline · Pending jurisdiction-specific legal review</p>
        <h1 className="text-4xl font-semibold text-white">{titles[doc]}</h1>
        <p className="text-xs text-[#71717A]">Effective baseline: 16 December 2026</p>
      </div>
      {doc === 'terms' && (
        <div className="space-y-5">
          <p>These Terms govern use of VARKYRO email infrastructure services, APIs, dashboards, and documentation.</p>
          <h2 className="text-lg font-semibold text-white">1. Accounts & Workspaces</h2>
          <p>You are responsible for safeguarding credentials, API keys, and workspace memberships. You must maintain accurate ownership verification for every domain configured for live sending or receiving.</p>
          <h2 className="text-lg font-semibold text-white">2. Quotas & Billing</h2>
          <p>Monthly send quotas are displayed transparently in the dashboard. VARKYRO does not auto-upgrade paid plans or apply hidden charges upon quota exhaustion. Paid subscriptions activate only after verified settlement through an approved payment provider.</p>
          <h2 className="text-lg font-semibold text-white">3. No Inbox Placement Guarantee</h2>
          <p>Receiving mailbox providers control spam filtering and folder placement. VARKYRO reports API acceptance, provider acceptance, and verified delivery events separately without guaranteeing inbox placement or uninterrupted uptime without a signed enterprise SLA.</p>
        </div>
      )}
      {doc === 'privacy' && (
        <div className="space-y-5">
          <p>VARKYRO processes account details, domain configurations, message metadata, delivery events, and contact lists solely to operate the platform on your instructions.</p>
          <h2 className="text-lg font-semibold text-white">1. Security & Encryption</h2>
          <p>Secrets and signing keys are hashed or encrypted at rest. Access is restricted by workspace tenant isolation and audited server-side controls.</p>
          <h2 className="text-lg font-semibold text-white">2. Data Subject Rights</h2>
          <p>Account holders may export their account metadata in JSON or request account deactivation directly inside Settings. Recipients of campaigns may unsubscribe in one click via the embedded unsubscribe link.</p>
          <h2 className="text-lg font-semibold text-white">3. Compliance Frameworks</h2>
          <p>Before public commercial launch, VARKYRO&apos;s legal entity will finalize Data Processing Addenda aligned with India DPDP, GDPR/UK GDPR, ePrivacy/PECR, CAN-SPAM, and CASL as applicable.</p>
        </div>
      )}
      {doc === 'aup' && (
        <div className="space-y-5">
          <p>VARKYRO is strictly for lawful, consent-based, and transactional communication.</p>
          <h2 className="text-lg font-semibold text-white">Prohibited Activities</h2>
          <ul className="list-disc pl-5 space-y-2 text-[#A1A1AA]">
            <li>Unsolicited bulk email (spam), purchased lists, or scraped contact databases.</li>
            <li>Phishing, credential harvesting, spoofing domains you do not control, or malware distribution.</li>
            <li>Bypassing unsubscribe links, suppression lists, or rate limits.</li>
            <li>Probing internal networks via domain records or webhook URLs.</li>
          </ul>
          <h2 className="text-lg font-semibold text-white">Enforcement</h2>
          <p>Workspaces exceeding safe bounce (&ge; 5%) or complaint (&ge; 0.1%) thresholds may be throttled or suspended with audited review and appeal handling.</p>
        </div>
      )}
    </div>
  );
}

export function UnsubscribePage({ token }: { token: string }) {
  const [state, setState] = useState<'loading' | 'done' | 'error'>('loading');
  const [email, setEmail] = useState('');
  const [message, setMessage] = useState('');

  useEffect(() => {
    fetch(`/api/public/unsubscribe/${encodeURIComponent(token)}`)
      .then(async (r) => {
        const d = await r.json();
        if (!r.ok) throw new Error(d?.error || 'Invalid unsubscribe link.');
        setEmail(d.email);
        setMessage(d.message);
        setState('done');
      })
      .catch((err: unknown) => {
        setMessage(err instanceof Error ? err.message : 'Unable to process request.');
        setState('error');
      });
  }, [token]);

  return (
    <div className="max-w-md mx-auto px-6 py-28 text-center space-y-4">
      <h1 className="text-2xl font-semibold text-white">
        {state === 'loading' ? 'Processing unsubscribe...' : state === 'done' ? 'Unsubscribed' : 'Link invalid'}
      </h1>
      {email && <p className="text-sm font-mono text-[#D4D4D8]">{email}</p>}
      <p className="text-sm text-[#A1A1AA]">{message}</p>
    </div>
  );
}
