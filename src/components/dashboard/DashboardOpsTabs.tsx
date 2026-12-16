import React, { useCallback, useEffect, useState } from 'react';
import {
  Bar,
  BarChart,
  CartesianGrid,
  ResponsiveContainer,
  Tooltip,
  XAxis,
  YAxis,
} from 'recharts';
import { Download, RefreshCw } from 'lucide-react';
import { useApp } from '../../context/AppContext';
import { CURRENCY_MARKETS, PLANS, RBAC_ROLES, REGIONS, WEBHOOK_EVENT_TYPES } from '../../shared/catalog';
import { CopyButton, StatusLabel, formatDateTime } from '../BrandMark';

export function SuppressionsTab() {
  const { apiFetch, activeWorkspace } = useApp();
  const [rows, setRows] = useState<any[]>([]);
  const [email, setEmail] = useState('');
  const [reason, setReason] = useState('manual');

  const load = useCallback(async () => {
    const res = await apiFetch('/api/suppressions');
    if (res.ok) setRows((await res.json()).suppressions ?? []);
  }, [apiFetch, activeWorkspace?.id]);

  useEffect(() => {
    void load();
  }, [load]);

  return (
    <div className="space-y-6">
      <div>
        <h1 className="text-2xl font-semibold text-white">Suppression Center</h1>
        <p className="text-xs text-[#8B8B94] mt-1">Addresses listed here are blocked automatically before every transactional and campaign send.</p>
      </div>
      <form
        onSubmit={async (e) => {
          e.preventDefault();
          const res = await apiFetch('/api/suppressions', { method: 'POST', body: JSON.stringify({ email, reason }) });
          if (res.ok) {
            setEmail('');
            await load();
          }
        }}
        className="p-4 bg-[#0B0B0C] border border-[#1D1D21] rounded-md flex flex-wrap gap-3 items-end"
      >
        <input required type="email" value={email} onChange={(e) => setEmail(e.target.value)} placeholder="blocked@example.com" className="flex-1 min-w-[220px] px-3 py-2 text-xs bg-[#050505] border border-[#242429] rounded-md text-white font-mono" />
        <select value={reason} onChange={(e) => setReason(e.target.value)} className="px-3 py-2 text-xs bg-[#050505] border border-[#242429] rounded-md text-white">
          <option value="manual">Manual block</option>
          <option value="hard_bounce">Hard bounce</option>
          <option value="complaint">Complaint</option>
          <option value="unsubscribe">Unsubscribe</option>
          <option value="policy">Policy</option>
        </select>
        <button type="submit" className="px-4 py-2 text-xs font-semibold bg-white text-[#050505] rounded-md cursor-pointer">Add suppression</button>
      </form>
      <div className="overflow-x-auto border border-[#1D1D21] rounded-md">
        <table className="w-full text-left text-xs">
          <thead className="bg-[#0B0B0C] border-b border-[#1D1D21] text-[#8B8B94]">
            <tr>
              <th className="px-4 py-3 font-medium">Email</th>
              <th className="px-4 py-3 font-medium">Reason</th>
              <th className="px-4 py-3 font-medium">Source</th>
              <th className="px-4 py-3 font-medium">Added</th>
              <th className="px-4 py-3"></th>
            </tr>
          </thead>
          <tbody className="divide-y divide-[#1D1D21]">
            {rows.length === 0 ? (
              <tr><td colSpan={5} className="px-4 py-8 text-center text-[#8B8B94]">No suppressed addresses in this workspace.</td></tr>
            ) : (
              rows.map((r) => (
                <tr key={r.id}>
                  <td className="px-4 py-2.5 font-mono text-white">{r.email}</td>
                  <td className="px-4 py-2.5"><StatusLabel status={r.reason} /></td>
                  <td className="px-4 py-2.5 text-[#8B8B94]">{r.source}</td>
                  <td className="px-4 py-2.5 font-mono text-[#71717A]">{formatDateTime(r.createdAt)}</td>
                  <td className="px-4 py-2.5 text-right">
                    <button type="button" onClick={async () => { await apiFetch(`/api/suppressions/${r.id}`, { method: 'DELETE' }); await load(); }} className="text-red-400 hover:underline cursor-pointer">Remove</button>
                  </td>
                </tr>
              ))
            )}
          </tbody>
        </table>
      </div>
    </div>
  );
}

export function AnalyticsTab() {
  const { apiFetch, environment, activeWorkspace } = useApp();
  const [range, setRange] = useState<'7d' | '30d' | '90d'>('30d');
  const [data, setData] = useState<any>(null);

  const load = useCallback(async () => {
    const res = await apiFetch(`/api/analytics?range=${range}&env=${environment}`);
    if (res.ok) setData(await res.json());
  }, [apiFetch, range, environment, activeWorkspace?.id]);

  useEffect(() => {
    void load();
  }, [load]);

  const series = data?.series ?? [];
  const funnel = data?.funnel ?? {};

  return (
    <div className="space-y-6">
      <div className="flex flex-wrap items-center justify-between gap-4">
        <div>
          <h1 className="text-2xl font-semibold text-white">Analytics & Reputation Monitor</h1>
          <p className="text-xs text-[#8B8B94] mt-1">Real aggregates over {environment} messages. Zero is displayed honestly when no events exist.</p>
        </div>
        <div className="flex items-center gap-1 bg-[#0B0B0C] border border-[#1D1D21] p-1 rounded-md">
          {(['7d', '30d', '90d'] as const).map((r) => (
            <button key={r} type="button" onClick={() => setRange(r)} className={`px-3 py-1.5 text-xs font-mono rounded-sm cursor-pointer ${range === r ? 'bg-white text-[#050505]' : 'text-[#A1A1AA] hover:text-white'}`}>
              {r}
            </button>
          ))}
        </div>
      </div>

      <div className="p-5 bg-[#0B0B0C] border border-[#1D1D21] rounded-md space-y-3">
        <h2 className="text-sm font-semibold text-white">Daily volume</h2>
        <div className="h-64 w-full">
          <ResponsiveContainer width="100%" height="100%">
            <BarChart data={series}>
              <CartesianGrid stroke="#1B1B1F" vertical={false} />
              <XAxis dataKey="date" stroke="#71717A" fontSize={10} tickFormatter={(v) => String(v).slice(5)} />
              <YAxis stroke="#71717A" fontSize={10} allowDecimals={false} />
              <Tooltip
                contentStyle={{ backgroundColor: '#111113', borderColor: '#2A2A30', fontSize: '12px', color: '#FAFAFA' }}
              />
              <Bar dataKey="provider_accepted" name="Provider accepted" fill="#A1A1AA" />
              <Bar dataKey="delivered" name="Delivered" fill="#22C55E" />
              <Bar dataKey="failed" name="Failed" fill="#EF4444" />
            </BarChart>
          </ResponsiveContainer>
        </div>
      </div>

      <div className="grid grid-cols-2 md:grid-cols-5 border-t border-l border-[#1D1D21]">
        {[
          ['Total', funnel.total ?? 0],
          ['Provider accepted', funnel.provider_accepted ?? 0],
          ['Delivered', funnel.delivered ?? 0],
          ['Bounced', funnel.bounced ?? 0],
          ['Failed', funnel.failed ?? 0],
        ].map(([label, val]) => (
          <div key={String(label)} className="p-4 border-r border-b border-[#1D1D21] bg-[#09090A]">
            <div className="text-xs text-[#8B8B94]">{label}</div>
            <div className="mt-1 text-xl font-mono font-semibold text-white tabular-nums">{Number(val).toLocaleString()}</div>
          </div>
        ))}
      </div>

      <div className="space-y-3">
        <h2 className="text-sm font-semibold text-white">Per-domain reputation & authentication</h2>
        <div className="overflow-x-auto border border-[#1D1D21] rounded-md">
          <table className="w-full text-left text-xs">
            <thead className="bg-[#0B0B0C] border-b border-[#1D1D21] text-[#8B8B94]">
              <tr>
                <th className="px-4 py-3 font-medium">Domain</th>
                <th className="px-4 py-3 font-medium">Status</th>
                <th className="px-4 py-3 font-medium">SPF / DKIM / DMARC</th>
                <th className="px-4 py-3 font-medium text-right">Volume</th>
                <th className="px-4 py-3 font-medium text-right">Bounce rate</th>
                <th className="px-4 py-3 font-medium text-right">Complaint rate</th>
              </tr>
            </thead>
            <tbody className="divide-y divide-[#1D1D21]">
              {!(data?.domainHealth?.length) ? (
                <tr><td colSpan={6} className="px-4 py-8 text-center text-[#8B8B94]">No domains registered.</td></tr>
              ) : (
                data.domainHealth.map((d: any) => (
                  <tr key={d.id}>
                    <td className="px-4 py-2.5 font-mono text-white">{d.domain}</td>
                    <td className="px-4 py-2.5"><StatusLabel status={d.status} /></td>
                    <td className="px-4 py-2.5 font-mono text-[#A1A1AA]">{d.spfStatus} / {d.dkimStatus} / {d.dmarcStatus}</td>
                    <td className="px-4 py-2.5 text-right font-mono tabular-nums">{d.total}</td>
                    <td className={`px-4 py-2.5 text-right font-mono tabular-nums ${d.bounceRate !== null && d.bounceRate >= 5 ? 'text-red-400' : 'text-[#D4D4D8]'}`}>
                      {d.bounceRate === null ? 'Insufficient data' : `${d.bounceRate}%`}
                    </td>
                    <td className={`px-4 py-2.5 text-right font-mono tabular-nums ${d.complaintRate !== null && d.complaintRate >= 0.1 ? 'text-red-400' : 'text-[#D4D4D8]'}`}>
                      {d.complaintRate === null ? 'Insufficient data' : `${d.complaintRate}%`}
                    </td>
                  </tr>
                ))
              )}
            </tbody>
          </table>
        </div>
      </div>
    </div>
  );
}

export function WebhooksLogsTab() {
  const { apiFetch, activeWorkspace } = useApp();
  const [sub, setSub] = useState<'endpoints' | 'attempts' | 'events'>('endpoints');
  const [endpoints, setEndpoints] = useState<any[]>([]);
  const [attempts, setAttempts] = useState<any[]>([]);
  const [events, setEvents] = useState<any[]>([]);
  const [url, setUrl] = useState('');
  const [description, setDescription] = useState('');
  const [filters, setFilters] = useState<string[]>(['*']);
  const [secretOnce, setSecretOnce] = useState<string | null>(null);
  const [error, setError] = useState<string | null>(null);

  const load = useCallback(async () => {
    const [wRes, eRes] = await Promise.all([apiFetch('/api/webhooks'), apiFetch('/api/events')]);
    if (wRes.ok) {
      const wJson = await wRes.json();
      setEndpoints(wJson.endpoints ?? []);
      setAttempts(wJson.attempts ?? []);
    }
    if (eRes.ok) setEvents((await eRes.json()).events ?? []);
  }, [apiFetch, activeWorkspace?.id]);

  useEffect(() => {
    void load();
  }, [load]);

  const handleCreate = async (e: React.FormEvent) => {
    e.preventDefault();
    setError(null);
    const res = await apiFetch('/api/webhooks', {
      method: 'POST',
      body: JSON.stringify({ url, description, eventFilters: filters }),
    });
    const json = await res.json();
    if (!res.ok) {
      setError(json.error);
      return;
    }
    setSecretOnce(json.signingSecretOnce);
    setUrl('');
    setDescription('');
    await load();
  };

  return (
    <div className="space-y-6">
      <div className="flex flex-wrap items-center justify-between gap-4">
        <div>
          <h1 className="text-2xl font-semibold text-white">Logs & Webhooks</h1>
          <p className="text-xs text-[#8B8B94] mt-1">HMAC-SHA256 signed webhook deliveries with SSRF protection, retries, and manual replay.</p>
        </div>
        <div className="flex items-center gap-1 bg-[#0B0B0C] border border-[#1D1D21] p-1 rounded-md">
          {[
            { id: 'endpoints', label: `Endpoints (${endpoints.length})` },
            { id: 'attempts', label: `Attempts (${attempts.length})` },
            { id: 'events', label: `Events (${events.length})` },
          ].map((t) => (
            <button key={t.id} type="button" onClick={() => setSub(t.id as any)} className={`px-3 py-1.5 text-xs font-medium rounded-sm cursor-pointer ${sub === t.id ? 'bg-white text-[#050505]' : 'text-[#A1A1AA] hover:text-white'}`}>
              {t.label}
            </button>
          ))}
        </div>
      </div>

      {error && <div className="p-3 text-xs text-red-300 border border-red-900/60 rounded-md">{error}</div>}
      {secretOnce && (
        <div className="p-4 bg-emerald-950/20 border border-emerald-800/60 rounded-md space-y-2 text-xs">
          <div className="font-semibold text-emerald-300">Save signing secret now — revealed once.</div>
          <div className="flex items-center justify-between gap-2 font-mono text-white">
            <span className="break-all">{secretOnce}</span>
            <CopyButton value={secretOnce} />
          </div>
        </div>
      )}

      {sub === 'endpoints' && (
        <div className="space-y-4">
          <form onSubmit={handleCreate} className="p-4 bg-[#0B0B0C] border border-[#1D1D21] rounded-md space-y-3">
            <div className="grid sm:grid-cols-2 gap-3">
              <input required type="url" value={url} onChange={(e) => setUrl(e.target.value)} placeholder="https://api.yourdomain.com/webhooks/varkyro" className="px-3 py-2 text-xs font-mono bg-[#050505] border border-[#242429] rounded-md text-white" />
              <input value={description} onChange={(e) => setDescription(e.target.value)} placeholder="Description (optional)" className="px-3 py-2 text-xs bg-[#050505] border border-[#242429] rounded-md text-white" />
            </div>
            <div className="flex flex-wrap gap-2 text-xs">
              <label className="inline-flex items-center gap-1 text-[#D4D4D8] font-mono">
                <input type="checkbox" checked={filters.includes('*')} onChange={(e) => setFilters(e.target.checked ? ['*'] : ['message.delivered', 'message.bounced'])} className="accent-white" />
                <span>* (all events)</span>
              </label>
              {!filters.includes('*') &&
                WEBHOOK_EVENT_TYPES.map((ev) => (
                  <label key={ev} className="inline-flex items-center gap-1 text-[#A1A1AA] font-mono">
                    <input type="checkbox" checked={filters.includes(ev)} onChange={() => setFilters((p) => p.includes(ev) ? p.filter((x) => x !== ev) : [...p, ev])} className="accent-white" />
                    <span>{ev}</span>
                  </label>
                ))}
            </div>
            <button type="submit" className="px-4 py-2 text-xs font-semibold bg-white text-[#050505] rounded-md cursor-pointer">Add endpoint</button>
          </form>

          <div className="border border-[#1D1D21] rounded-md divide-y divide-[#1D1D21] text-xs">
            {endpoints.length === 0 ? (
              <div className="p-6 text-[#8B8B94]">No webhook endpoints registered yet.</div>
            ) : (
              endpoints.map((ep) => (
                <div key={ep.id} className="p-4 flex flex-wrap items-center justify-between gap-3">
                  <div className="min-w-0">
                    <div className="font-mono text-white break-all">{ep.url}</div>
                    <div className="text-[#71717A] mt-0.5">{ep.description || 'No description'} · Secret {ep.secretPrefix}… · {(ep.eventFilters ?? []).join(', ')}</div>
                  </div>
                  <div className="flex items-center gap-3">
                    <StatusLabel status={ep.enabled ? 'active' : 'paused'} />
                    <button type="button" onClick={async () => { await apiFetch(`/api/webhooks/${ep.id}/test`, { method: 'POST' }); await load(); setSub('attempts'); }} className="text-white hover:underline cursor-pointer">Send test</button>
                    <button type="button" onClick={async () => { await apiFetch(`/api/webhooks/${ep.id}`, { method: 'PATCH', body: JSON.stringify({ enabled: !ep.enabled }) }); await load(); }} className="text-[#A1A1AA] hover:underline cursor-pointer">{ep.enabled ? 'Disable' : 'Enable'}</button>
                    <button type="button" onClick={async () => { await apiFetch(`/api/webhooks/${ep.id}`, { method: 'DELETE' }); await load(); }} className="text-red-400 hover:underline cursor-pointer">Delete</button>
                  </div>
                </div>
              ))
            )}
          </div>
        </div>
      )}

      {sub === 'attempts' && (
        <div className="overflow-x-auto border border-[#1D1D21] rounded-md">
          <table className="w-full text-left text-xs">
            <thead className="bg-[#0B0B0C] border-b border-[#1D1D21] text-[#8B8B94]">
              <tr>
                <th className="px-4 py-3 font-medium">Event</th>
                <th className="px-4 py-3 font-medium">Status</th>
                <th className="px-4 py-3 font-medium">HTTP</th>
                <th className="px-4 py-3 font-medium text-right">Latency</th>
                <th className="px-4 py-3 font-medium">Error</th>
                <th className="px-4 py-3"></th>
              </tr>
            </thead>
            <tbody className="divide-y divide-[#1D1D21]">
              {attempts.length === 0 ? (
                <tr><td colSpan={6} className="px-4 py-8 text-center text-[#8B8B94]">No webhook attempts yet.</td></tr>
              ) : (
                attempts.map((a) => (
                  <tr key={a.id}>
                    <td className="px-4 py-2.5 font-mono text-white">{a.eventType} (#{a.attempt})</td>
                    <td className="px-4 py-2.5"><StatusLabel status={a.status} /></td>
                    <td className="px-4 py-2.5 font-mono">{a.responseCode ?? '—'}</td>
                    <td className="px-4 py-2.5 text-right font-mono tabular-nums">{a.latencyMs ? `${a.latencyMs} ms` : '—'}</td>
                    <td className="px-4 py-2.5 text-[#A1A1AA] max-w-[260px] truncate">{a.errorMessage || '—'}</td>
                    <td className="px-4 py-2.5 text-right">
                      <button type="button" onClick={async () => { await apiFetch(`/api/webhook-attempts/${a.id}/replay`, { method: 'POST' }); await apiFetch('/api/worker/drain', { method: 'POST' }); await load(); }} className="text-white hover:underline cursor-pointer">Replay</button>
                    </td>
                  </tr>
                ))
              )}
            </tbody>
          </table>
        </div>
      )}

      {sub === 'events' && (
        <div className="space-y-2">
          <button type="button" onClick={load} className="inline-flex items-center gap-1.5 px-3 py-1.5 text-xs text-[#D4D4D8] border border-[#242429] rounded-md cursor-pointer">
            <RefreshCw className="w-3.5 h-3.5" />
            <span>Refresh events</span>
          </button>
          <div className="border border-[#1D1D21] rounded-md divide-y divide-[#1D1D21] text-xs">
            {events.length === 0 ? (
              <div className="p-6 text-[#8B8B94]">No delivery events recorded yet.</div>
            ) : (
              events.map((ev) => (
                <div key={ev.id} className="p-3 flex flex-col sm:flex-row sm:items-center justify-between gap-2">
                  <div>
                    <div className="flex items-center gap-2">
                      <StatusLabel status={ev.eventType} />
                      <span className="font-mono text-[#71717A]">{ev.source}</span>
                      {ev.recipient && <span className="font-mono text-[#D4D4D8]">{ev.recipient}</span>}
                    </div>
                    <p className="text-[#A1A1AA] mt-0.5">{ev.diagnostic}</p>
                  </div>
                  <span className="font-mono text-[#71717A] whitespace-nowrap">{formatDateTime(ev.occurredAt)}</span>
                </div>
              ))
            )}
          </div>
        </div>
      )}
    </div>
  );
}

export function BillingTab() {
  const { apiFetch, activeWorkspace, refreshMe } = useApp();
  const [data, setData] = useState<any>(null);
  const [currency, setCurrency] = useState('INR');
  const [notice, setNotice] = useState<string | null>(null);
  const [error, setError] = useState<string | null>(null);

  const load = useCallback(async () => {
    const res = await apiFetch('/api/billing');
    if (res.ok) {
      const json = await res.json();
      setData(json);
      setCurrency(json.workspace?.billingCurrency || 'INR');
    }
  }, [apiFetch, activeWorkspace?.id]);

  useEffect(() => {
    void load();
  }, [load]);

  const handleSelectPlan = async (planId: string) => {
    setNotice(null);
    setError(null);
    const res = await apiFetch('/api/billing/checkout', {
      method: 'POST',
      body: JSON.stringify({ planId, currency }),
    });
    const json = await res.json();
    if (!res.ok) {
      setError(json.message || json.error);
    } else {
      setNotice(json.message || 'Updated.');
      await refreshMe();
      await load();
    }
  };

  return (
    <div className="space-y-6">
      <div>
        <h1 className="text-2xl font-semibold text-white">Billing & Usage</h1>
        <p className="text-xs text-[#8B8B94] mt-1">
          Paid subscriptions activate strictly after server-verified signed webhook confirmation. No browser redirect or UI click fakes settlement.
        </p>
      </div>

      {notice && <div className="p-3.5 text-xs text-emerald-300 border border-emerald-900/60 bg-emerald-950/20 rounded-md">{notice}</div>}
      {error && <div className="p-3.5 text-xs text-amber-200 border border-amber-800/60 bg-amber-950/20 rounded-md leading-relaxed">{error}</div>}

      <div className="p-5 bg-[#0B0B0C] border border-[#1D1D21] rounded-md flex flex-wrap items-center justify-between gap-4">
        <div className="space-y-1">
          <div className="text-xs text-[#8B8B94]">Current plan</div>
          <div className="text-xl font-semibold text-white capitalize">{data?.workspace?.planId || 'free'}</div>
          <div className="text-xs font-mono text-[#D4D4D8] tabular-nums">
            {(data?.usedEmails ?? 0).toLocaleString()} / {(data?.workspace?.monthlyQuota ?? 1000).toLocaleString()} sends used ({data?.usage?.period})
          </div>
          <div className="text-xs text-[#71717A]">
            Razorpay (India): {data?.gateways?.razorpayConfigured ? 'Configured' : 'Awaiting credentials & KYC'} · Paddle (Intl): {data?.gateways?.paddleConfigured ? 'Configured' : 'Awaiting approval'}
          </div>
        </div>
        <select
          value={currency}
          onChange={async (e) => {
            setCurrency(e.target.value);
            await apiFetch('/api/billing/settings', { method: 'PATCH', body: JSON.stringify({ billingCurrency: e.target.value }) });
            await refreshMe();
          }}
          className="px-3 py-2 text-xs bg-[#050505] border border-[#242429] rounded-md text-white"
        >
          {CURRENCY_MARKETS.map((m) => (
            <option key={m.code} value={m.code}>{m.label}</option>
          ))}
        </select>
      </div>

      <div className="grid sm:grid-cols-2 lg:grid-cols-3 border-t border-l border-[#1D1D21]">
        {PLANS.map((p) => {
          const isCurrent = data?.workspace?.planId === p.id;
          return (
            <div key={p.id} className="p-5 border-r border-b border-[#1D1D21] bg-[#09090A] flex flex-col justify-between gap-4">
              <div className="space-y-1.5">
                <div className="flex items-center justify-between">
                  <h2 className="text-base font-semibold text-white">{p.name}</h2>
                  {isCurrent && <span className="text-xs text-emerald-400">Current</span>}
                </div>
                <div className="font-mono text-2xl text-white tabular-nums">{p.prices[currency] ?? p.prices['INR']}</div>
                <div className="text-xs text-[#8B8B94]">{p.monthlyQuota.toLocaleString()} sends · {p.maxDomains} domains · {p.retentionDays}d logs</div>
              </div>
              <button
                type="button"
                disabled={isCurrent}
                onClick={() => void handleSelectPlan(p.id)}
                className="w-full py-2 text-xs font-medium bg-[#141417] hover:bg-white hover:text-[#050505] disabled:opacity-40 text-white border border-[#2A2A30] rounded-md transition-colors cursor-pointer"
              >
                {isCurrent ? 'Active plan' : p.custom ? 'Request Enterprise' : `Choose ${p.name}`}
              </button>
            </div>
          );
        })}
      </div>

      <div className="space-y-2">
        <h2 className="text-sm font-semibold text-white">Invoices</h2>
        <div className="overflow-x-auto border border-[#1D1D21] rounded-md">
          <table className="w-full text-left text-xs">
            <thead className="bg-[#0B0B0C] border-b border-[#1D1D21] text-[#8B8B94]">
              <tr>
                <th className="px-4 py-2.5">Provider</th>
                <th className="px-4 py-2.5">Plan</th>
                <th className="px-4 py-2.5 text-right">Amount</th>
                <th className="px-4 py-2.5">Status</th>
                <th className="px-4 py-2.5 text-right">Created</th>
              </tr>
            </thead>
            <tbody className="divide-y divide-[#1D1D21]">
              {!(data?.invoices?.length) ? (
                <tr><td colSpan={5} className="px-4 py-6 text-center text-[#8B8B94]">No invoices yet.</td></tr>
              ) : (
                data.invoices.map((inv: any) => (
                  <tr key={inv.id}>
                    <td className="px-4 py-2 text-white capitalize">{inv.provider}</td>
                    <td className="px-4 py-2 capitalize">{inv.planId}</td>
                    <td className="px-4 py-2 text-right font-mono tabular-nums">{inv.currency} {((inv.amountMinor + inv.taxMinor) / 100).toFixed(2)}</td>
                    <td className="px-4 py-2"><StatusLabel status={inv.status} /></td>
                    <td className="px-4 py-2 text-right font-mono text-[#71717A]">{formatDateTime(inv.createdAt)}</td>
                  </tr>
                ))
              )}
            </tbody>
          </table>
        </div>
      </div>
    </div>
  );
}

export function TeamTab() {
  const { apiFetch, activeWorkspace } = useApp();
  const [members, setMembers] = useState<any[]>([]);
  const [logs, setLogs] = useState<any[]>([]);
  const [email, setEmail] = useState('');
  const [role, setRole] = useState('Developer');
  const [error, setError] = useState<string | null>(null);

  const load = useCallback(async () => {
    const [mRes, lRes] = await Promise.all([apiFetch('/api/team'), apiFetch('/api/audit-logs')]);
    if (mRes.ok) setMembers((await mRes.json()).members ?? []);
    if (lRes.ok) setLogs((await lRes.json()).logs ?? []);
  }, [apiFetch, activeWorkspace?.id]);

  useEffect(() => {
    void load();
  }, [load]);

  const handleInvite = async (e: React.FormEvent) => {
    e.preventDefault();
    setError(null);
    const res = await apiFetch('/api/team/invite', { method: 'POST', body: JSON.stringify({ email, role }) });
    const json = await res.json();
    if (!res.ok) setError(json.error);
    else {
      setEmail('');
      await load();
    }
  };

  return (
    <div className="space-y-6">
      <div>
        <h1 className="text-2xl font-semibold text-white">Team & Access Control</h1>
        <p className="text-xs text-[#8B8B94] mt-1">Six-tier RBAC enforced server-side. Invited emails automatically join when they sign in.</p>
      </div>
      {error && <div className="p-3 text-xs text-red-300 border border-red-900/60 rounded-md">{error}</div>}
      <form onSubmit={handleInvite} className="p-4 bg-[#0B0B0C] border border-[#1D1D21] rounded-md flex flex-wrap gap-3 items-end">
        <input required type="email" value={email} onChange={(e) => setEmail(e.target.value)} placeholder="teammate@company.com" className="flex-1 min-w-[220px] px-3 py-2 text-xs bg-[#050505] border border-[#242429] rounded-md text-white" />
        <select value={role} onChange={(e) => setRole(e.target.value)} className="px-3 py-2 text-xs bg-[#050505] border border-[#242429] rounded-md text-white">
          {RBAC_ROLES.map((r) => (
            <option key={r} value={r}>{r}</option>
          ))}
        </select>
        <button type="submit" className="px-4 py-2 text-xs font-semibold bg-white text-[#050505] rounded-md cursor-pointer">Invite member</button>
      </form>

      <div className="overflow-x-auto border border-[#1D1D21] rounded-md">
        <table className="w-full text-left text-xs">
          <thead className="bg-[#0B0B0C] border-b border-[#1D1D21] text-[#8B8B94]">
            <tr>
              <th className="px-4 py-3">Member</th>
              <th className="px-4 py-3">Role</th>
              <th className="px-4 py-3">Status</th>
              <th className="px-4 py-3"></th>
            </tr>
          </thead>
          <tbody className="divide-y divide-[#1D1D21]">
            {members.map((m) => (
              <tr key={m.id}>
                <td className="px-4 py-2.5">
                  <div className="text-white">{m.fullName || m.email}</div>
                  <div className="font-mono text-[#71717A]">{m.email}</div>
                </td>
                <td className="px-4 py-2.5">
                  <select
                    value={m.role}
                    onChange={async (e) => {
                      await apiFetch(`/api/team/${m.id}`, { method: 'PATCH', body: JSON.stringify({ role: e.target.value }) });
                      await load();
                    }}
                    className="bg-[#050505] border border-[#242429] rounded px-2 py-1 text-xs text-white"
                  >
                    {RBAC_ROLES.map((r) => (
                      <option key={r} value={r}>{r}</option>
                    ))}
                  </select>
                </td>
                <td className="px-4 py-2.5"><StatusLabel status={m.status} /></td>
                <td className="px-4 py-2.5 text-right">
                  <button type="button" onClick={async () => { const r = await apiFetch(`/api/team/${m.id}`, { method: 'DELETE' }); if (!r.ok) setError((await r.json()).error); await load(); }} className="text-red-400 hover:underline cursor-pointer">Remove</button>
                </td>
              </tr>
            ))}
          </tbody>
        </table>
      </div>

      <div className="space-y-2">
        <h2 className="text-sm font-semibold text-white">Workspace audit log</h2>
        <div className="border border-[#1D1D21] rounded-md divide-y divide-[#1D1D21] max-h-72 overflow-y-auto text-xs">
          {logs.length === 0 ? (
            <div className="p-4 text-[#8B8B94]">No audit entries yet.</div>
          ) : (
            logs.map((l) => (
              <div key={l.id} className="px-4 py-2.5 flex flex-wrap items-center justify-between gap-2">
                <div>
                  <span className="font-mono text-white">{l.action}</span>
                  <span className="text-[#71717A] ml-2">by {l.actorEmail || l.actorType}</span>
                </div>
                <span className="font-mono text-[#71717A]">{formatDateTime(l.createdAt)}</span>
              </div>
            ))
          )}
        </div>
      </div>
    </div>
  );
}

export function SettingsTab() {
  const { apiFetch, profile, activeWorkspace, refreshMe, setActiveWorkspaceId, signOutUser } = useApp();
  const [fullName, setFullName] = useState(profile?.fullName || '');
  const [wsName, setWsName] = useState(activeWorkspace?.name || '');
  const [newWsName, setNewWsName] = useState('');
  const [newWsRegion, setNewWsRegion] = useState('ap-south-1');
  const [mfaSetup, setMfaSetup] = useState<{ secret: string; otpauthUrl: string } | null>(null);
  const [mfaCode, setMfaCode] = useState('');
  const [recoveryCodes, setRecoveryCodes] = useState<string[] | null>(null);
  const [ticketSubject, setTicketSubject] = useState('');
  const [ticketBody, setTicketBody] = useState('');
  const [tickets, setTickets] = useState<any[]>([]);
  const [deleteConfirm, setDeleteConfirm] = useState('');
  const [msg, setMsg] = useState<string | null>(null);

  useEffect(() => {
    setFullName(profile?.fullName || '');
    setWsName(activeWorkspace?.name || '');
  }, [profile?.fullName, activeWorkspace?.name]);

  useEffect(() => {
    apiFetch('/api/support')
      .then((r) => (r.ok ? r.json() : { tickets: [] }))
      .then((d) => setTickets(d.tickets ?? []));
  }, [apiFetch, activeWorkspace?.id]);

  return (
    <div className="space-y-8 max-w-4xl">
      <h1 className="text-2xl font-semibold text-white">Settings & Security</h1>
      {msg && <div className="p-3 text-xs text-emerald-300 border border-emerald-900/60 rounded-md">{msg}</div>}

      <div className="grid md:grid-cols-2 gap-6">
        <div className="p-5 bg-[#0B0B0C] border border-[#1D1D21] rounded-md space-y-3">
          <h2 className="text-sm font-semibold text-white">Profile</h2>
          <div className="text-xs font-mono text-[#71717A]">{profile?.email}</div>
          <input value={fullName} onChange={(e) => setFullName(e.target.value)} placeholder="Full name" className="w-full px-3 py-2 text-sm bg-[#050505] border border-[#242429] rounded-md text-white" />
          <div className="flex gap-2">
            <button type="button" onClick={async () => { await apiFetch('/api/me', { method: 'PATCH', body: JSON.stringify({ fullName }) }); await refreshMe(); setMsg('Profile updated.'); }} className="px-4 py-2 text-xs font-semibold bg-white text-[#050505] rounded-md cursor-pointer">Save profile</button>
            <button
              type="button"
              onClick={async () => {
                const res = await apiFetch('/api/me/export');
                const blob = await res.blob();
                const url = URL.createObjectURL(blob);
                const a = document.createElement('a');
                a.href = url;
                a.download = 'varkyro-account-export.json';
                a.click();
                URL.revokeObjectURL(url);
              }}
              className="inline-flex items-center gap-1 px-3 py-2 text-xs text-[#D4D4D8] border border-[#242429] rounded-md cursor-pointer"
            >
              <Download className="w-3.5 h-3.5" />
              <span>Export JSON</span>
            </button>
          </div>
        </div>

        <div className="p-5 bg-[#0B0B0C] border border-[#1D1D21] rounded-md space-y-3">
          <h2 className="text-sm font-semibold text-white">Create new workspace</h2>
          <input value={newWsName} onChange={(e) => setNewWsName(e.target.value)} placeholder="Workspace name" className="w-full px-3 py-2 text-sm bg-[#050505] border border-[#242429] rounded-md text-white" />
          <select value={newWsRegion} onChange={(e) => setNewWsRegion(e.target.value)} className="w-full px-3 py-2 text-sm bg-[#050505] border border-[#242429] rounded-md text-white">
            {REGIONS.map((r) => (
              <option key={r.id} value={r.id}>{r.label}</option>
            ))}
          </select>
          <button
            type="button"
            disabled={!newWsName.trim()}
            onClick={async () => {
              const res = await apiFetch('/api/workspaces', { method: 'POST', body: JSON.stringify({ name: newWsName, region: newWsRegion }) });
              if (res.ok) {
                const json = await res.json();
                setNewWsName('');
                await refreshMe();
                setActiveWorkspaceId(json.workspace.id);
                setMsg(`Created workspace ${json.workspace.name}.`);
              }
            }}
            className="px-4 py-2 text-xs font-semibold bg-white text-[#050505] rounded-md disabled:opacity-50 cursor-pointer"
          >
            Create workspace
          </button>
        </div>
      </div>

      {/* Authenticator MFA */}
      <div className="p-5 bg-[#0B0B0C] border border-[#1D1D21] rounded-md space-y-3">
        <div className="flex items-center justify-between">
          <div>
            <h2 className="text-sm font-semibold text-white">Authenticator-app MFA (TOTP)</h2>
            <p className="text-xs text-[#8B8B94]">RFC 6238 6-digit TOTP compatible with Google Authenticator and Authy. Recovery codes are hashed at rest.</p>
          </div>
          <StatusLabel status={profile?.mfaEnabled ? 'active' : 'paused'} />
        </div>
        {!profile?.mfaEnabled && !mfaSetup && (
          <button
            type="button"
            onClick={async () => {
              const res = await apiFetch('/api/me/mfa/setup', { method: 'POST' });
              if (res.ok) setMfaSetup(await res.json());
            }}
            className="px-4 py-2 text-xs font-medium text-white border border-[#2A2A30] hover:border-white rounded-md cursor-pointer"
          >
            Set up authenticator app
          </button>
        )}
        {mfaSetup && (
          <div className="space-y-3 pt-2 border-t border-[#1D1D21] text-xs">
            <p className="text-[#D4D4D8]">Add this secret manually to your authenticator app, then enter the generated 6-digit code:</p>
            <div className="flex items-center justify-between gap-2 p-3 bg-[#050505] border border-[#242429] rounded font-mono text-white">
              <span>{mfaSetup.secret}</span>
              <CopyButton value={mfaSetup.secret} />
            </div>
            <div className="flex gap-2">
              <input value={mfaCode} onChange={(e) => setMfaCode(e.target.value)} placeholder="123456" maxLength={6} className="w-36 px-3 py-2 bg-[#050505] border border-[#242429] rounded font-mono text-white" />
              <button
                type="button"
                onClick={async () => {
                  const res = await apiFetch('/api/me/mfa/verify', { method: 'POST', body: JSON.stringify({ code: mfaCode }) });
                  const json = await res.json();
                  if (res.ok) {
                    setRecoveryCodes(json.recoveryCodes);
                    setMfaSetup(null);
                    setMfaCode('');
                    await refreshMe();
                  } else {
                    setMsg(json.error);
                  }
                }}
                className="px-4 py-2 font-semibold bg-white text-[#050505] rounded cursor-pointer"
              >
                Verify & enable
              </button>
            </div>
          </div>
        )}
        {recoveryCodes && (
          <div className="p-3 bg-emerald-950/20 border border-emerald-800/60 rounded text-xs space-y-2">
            <div className="font-semibold text-emerald-300">Store these one-time recovery codes safely:</div>
            <div className="grid grid-cols-2 sm:grid-cols-4 gap-2 font-mono text-white">
              {recoveryCodes.map((c) => <span key={c}>{c}</span>)}
            </div>
          </div>
        )}
        {profile?.mfaEnabled && (
          <button
            type="button"
            onClick={async () => {
              await apiFetch('/api/me/mfa/disable', { method: 'POST' });
              await refreshMe();
              setMsg('MFA disabled.');
            }}
            className="px-3 py-1.5 text-xs text-red-400 border border-red-900/60 rounded-md cursor-pointer"
          >
            Disable MFA
          </button>
        )}
      </div>

      {/* Support */}
      <div className="p-5 bg-[#0B0B0C] border border-[#1D1D21] rounded-md space-y-3">
        <h2 className="text-sm font-semibold text-white">Support tickets</h2>
        <div className="space-y-2">
          <input value={ticketSubject} onChange={(e) => setTicketSubject(e.target.value)} placeholder="Subject" className="w-full px-3 py-2 text-xs bg-[#050505] border border-[#242429] rounded-md text-white" />
          <textarea rows={3} value={ticketBody} onChange={(e) => setTicketBody(e.target.value)} placeholder="Describe your issue or request..." className="w-full px-3 py-2 text-xs bg-[#050505] border border-[#242429] rounded-md text-white" />
          <button
            type="button"
            disabled={!ticketSubject.trim() || !ticketBody.trim()}
            onClick={async () => {
              const res = await apiFetch('/api/support', { method: 'POST', body: JSON.stringify({ subject: ticketSubject, body: ticketBody }) });
              if (res.ok) {
                setTicketSubject('');
                setTicketBody('');
                const d = await (await apiFetch('/api/support')).json();
                setTickets(d.tickets ?? []);
                setMsg('Support ticket submitted.');
              }
            }}
            className="px-4 py-2 text-xs font-medium text-white border border-[#2A2A30] hover:border-white rounded-md disabled:opacity-50 cursor-pointer"
          >
            Submit ticket
          </button>
        </div>
        {tickets.length > 0 && (
          <div className="divide-y divide-[#1D1D21] border-t border-[#1D1D21] pt-2 text-xs">
            {tickets.map((t) => (
              <div key={t.id} className="py-2 flex items-center justify-between gap-2">
                <span className="text-white">{t.subject}</span>
                <StatusLabel status={t.status} />
              </div>
            ))}
          </div>
        )}
      </div>

      {/* Rename / Delete */}
      <div className="p-5 bg-[#0B0B0C] border border-red-950/60 rounded-md space-y-3">
        <h2 className="text-sm font-semibold text-red-400">Deactivate account</h2>
        <p className="text-xs text-[#8B8B94]">Type <code className="text-white">{profile?.email}</code> to confirm account deactivation.</p>
        <div className="flex gap-2">
          <input value={deleteConfirm} onChange={(e) => setDeleteConfirm(e.target.value)} className="px-3 py-2 text-xs bg-[#050505] border border-[#242429] rounded-md text-white flex-1" />
          <button
            type="button"
            onClick={async () => {
              const res = await apiFetch('/api/me/delete', { method: 'POST', body: JSON.stringify({ confirmEmail: deleteConfirm }) });
              if (res.ok) await signOutUser();
              else setMsg((await res.json()).error);
            }}
            className="px-4 py-2 text-xs font-semibold text-red-300 border border-red-900 rounded-md cursor-pointer"
          >
            Deactivate
          </button>
        </div>
      </div>

      {wsName && activeWorkspace && (
        <div className="text-[11px] text-[#71717A] font-mono">
          Active workspace ID: {activeWorkspace.id} · Role: {activeWorkspace.role}
        </div>
      )}
    </div>
  );
}
