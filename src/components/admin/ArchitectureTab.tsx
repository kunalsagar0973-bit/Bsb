import React, { useCallback, useEffect, useState } from 'react';
import {
  Database,
  HardDrive,
  KeyRound,
  Layers,
  Play,
  RefreshCw,
  ShieldCheck,
  Trash2,
} from 'lucide-react';
import { useApp } from '../../context/AppContext';
import { StatusLabel, formatBytes, formatDateTime } from '../BrandMark';

interface OwnershipRule {
  category: string;
  label: string;
  domain: 'customer_account' | 'email_engine';
  targetWritableOwner: 'supabase_postgres' | 'firestore_engine';
  activeWritableOwner: 'supabase_postgres' | 'firestore_engine' | 'cloudsql_postgres' | 'postgres';
  entities: string[];
  syncDirection: 'customer_to_engine' | 'engine_to_customer' | 'none';
  deletionPropagation: boolean;
  targetConfigured: boolean;
  syncMode: string;
  rationale: string;
}

interface ReconciliationRun {
  id: string;
  mode: string;
  status: string;
  eventsProcessed: number;
  eventsSynced: number;
  eventsFailed: number;
  driftCount: number;
  durationMs: number;
  createdAt: string;
  summary?: Record<string, unknown>;
}

interface TableStorageRow {
  tableName: string;
  liveRows: number;
  totalBytes: number;
}

interface ArchitecturePayload {
  architecture: {
    topology: string;
    singleSourceOfTruthEnforced: boolean;
    auth: {
      authoritativeTarget: string;
      activeProvider: 'supabase' | 'firebase';
      supabaseServerReady: boolean;
      supabaseClientConfigured: boolean;
      oauthProviders: string[];
      status: string;
      requiredEnvVars: string[];
    };
    stores: {
      customerAccount: {
        target: string;
        activeRuntime: string;
        status: string;
        migrationFile: string;
        requiredEnvVars: string[];
      };
      emailEngine: {
        target: string;
        activeRuntime: string;
        status: string;
        databaseId: string;
        rulesFile: string;
        indexesFile: string;
        accessPolicy: string;
        requiredEnvVars: string[];
      };
    };
    backupSecurity: {
      persistentEncryptionKeySet: boolean;
      offsiteStorageConfigured: boolean;
      guidance: string;
    };
    quotaReference: Array<{
      provider: string;
      metric: string;
      freeLimit: string;
      note: string;
    }>;
    ownership: OwnershipRule[];
  };
  firestore: {
    configured: boolean;
    status: string;
    detail: string;
    error: string | null;
  };
  sync: {
    byStatus: Record<string, number>;
    recentRuns: ReconciliationRun[];
  };
  storage: {
    totalBytes: number;
    tableCount: number;
    tables: TableStorageRow[];
  };
}

export function ArchitectureTab() {
  const { apiFetch } = useApp();
  const [data, setData] = useState<ArchitecturePayload | null>(null);
  const [loading, setLoading] = useState(true);
  const [busyAction, setBusyAction] = useState<'reconcile' | 'retention' | null>(null);
  const [error, setError] = useState<string | null>(null);
  const [notice, setNotice] = useState<string | null>(null);

  const load = useCallback(async () => {
    setLoading(true);
    setError(null);
    try {
      const res = await apiFetch('/api/admin/architecture');
      const json = await res.json();
      if (!res.ok) throw new Error(json?.error || 'Failed to load architecture telemetry.');
      setData(json as ArchitecturePayload);
    } catch (err) {
      setError(err instanceof Error ? err.message : 'Unable to fetch architecture data.');
    } finally {
      setLoading(false);
    }
  }, [apiFetch]);

  useEffect(() => {
    void load();
  }, [load]);

  const handleReconcile = async () => {
    setBusyAction('reconcile');
    setError(null);
    setNotice(null);
    try {
      const res = await apiFetch('/api/admin/architecture/reconcile', {
        method: 'POST',
        headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify({}),
      });
      const json = await res.json();
      if (!res.ok) throw new Error(json?.error || 'Reconciliation failed.');
      const run = json.run as ReconciliationRun | undefined;
      setNotice(
        run
          ? `Reconciliation finished with status "${run.status}" (${run.eventsSynced}/${run.eventsProcessed} synced, drift ${run.driftCount}).`
          : 'Reconciliation run recorded.',
      );
      await load();
    } catch (err) {
      setError(err instanceof Error ? err.message : 'Reconciliation failed.');
    } finally {
      setBusyAction(null);
    }
  };

  const handlePruneRetention = async () => {
    setBusyAction('retention');
    setError(null);
    setNotice(null);
    try {
      const res = await apiFetch('/api/admin/retention/run', {
        method: 'POST',
        headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify({}),
      });
      const json = await res.json();
      if (!res.ok) throw new Error(json?.error || 'Retention cleanup failed.');
      setNotice(
        `Retention cleanup removed ${Number(json.deletedRateLimits ?? 0)} expired rate-limit buckets and ${Number(json.deletedOtps ?? 0)} expired OTP records.`,
      );
      await load();
    } catch (err) {
      setError(err instanceof Error ? err.message : 'Retention cleanup failed.');
    } finally {
      setBusyAction(null);
    }
  };

  const arch = data?.architecture;
  const syncCounts = data?.sync.byStatus ?? {};

  return (
    <div className="space-y-6">
      <div className="flex flex-col sm:flex-row sm:items-center sm:justify-between gap-3">
        <div>
          <h1 className="font-display text-2xl font-semibold text-white">Architecture &amp; Quotas</h1>
          <p className="mt-1 text-sm text-[#A1A1AA]">
            Single-source-of-truth dual-store boundary, active auth backend, sync outbox reconciliation, and live PostgreSQL storage.
          </p>
        </div>
        <button
          type="button"
          onClick={() => void load()}
          disabled={loading}
          className="inline-flex items-center justify-center gap-2 px-3 py-2 text-xs font-medium bg-[#111113] border border-[#242429] rounded-md text-[#E4E4E7] hover:bg-[#19191D] disabled:opacity-50"
        >
          <RefreshCw className={`w-3.5 h-3.5 ${loading ? 'animate-spin' : ''}`} />
          Refresh
        </button>
      </div>

      {error && (
        <div role="alert" className="p-3 bg-red-950/40 border border-red-900/60 rounded-md text-xs text-red-200">
          {error}
        </div>
      )}
      {notice && (
        <div role="status" className="p-3 bg-emerald-950/40 border border-emerald-900/60 rounded-md text-xs text-emerald-200">
          {notice}
        </div>
      )}

      {/* Primary Topology & Store Cards */}
      <div className="grid grid-cols-1 lg:grid-cols-3 gap-4">
        <div className="rgb-card p-5 bg-[#0B0B0C] border border-[#1D1D21] rounded-md space-y-3">
          <div className="flex items-center justify-between gap-2">
            <div className="flex items-center gap-2 text-white text-sm font-medium">
              <KeyRound className="w-4 h-4 text-[#A1A1AA]" />
              Authentication Authority
            </div>
            <StatusLabel status={arch?.auth.supabaseServerReady ? 'active' : 'pending'} />
          </div>
          <dl className="space-y-1.5 text-xs">
            <div className="flex justify-between gap-2">
              <dt className="text-[#8B8B94]">Active runtime</dt>
              <dd className="font-mono text-white">{arch?.auth.activeProvider ?? '—'}</dd>
            </div>
            <div className="flex justify-between gap-2">
              <dt className="text-[#8B8B94]">Authoritative target</dt>
              <dd className="font-mono text-[#D4D4D8]">{arch?.auth.authoritativeTarget ?? '—'}</dd>
            </div>
            <div className="flex justify-between gap-2">
              <dt className="text-[#8B8B94]">OAuth allowlist</dt>
              <dd className="font-mono text-[#D4D4D8]">{arch?.auth.oauthProviders.join(', ') ?? 'google, github'}</dd>
            </div>
            <div className="flex justify-between gap-2">
              <dt className="text-[#8B8B94]">Browser Supabase SDK</dt>
              <dd className="font-mono text-[#D4D4D8]">{arch?.auth.supabaseClientConfigured ? 'configured' : 'fallback'}</dd>
            </div>
          </dl>
          <p className="text-[11px] text-[#71717A] leading-relaxed">
            Required secrets: <span className="font-mono text-[#A1A1AA]">{arch?.auth.requiredEnvVars.join(', ')}</span>
          </p>
        </div>

        <div className="rgb-card p-5 bg-[#0B0B0C] border border-[#1D1D21] rounded-md space-y-3">
          <div className="flex items-center justify-between gap-2">
            <div className="flex items-center gap-2 text-white text-sm font-medium">
              <Database className="w-4 h-4 text-[#A1A1AA]" />
              Customer &amp; Account DB
            </div>
            <StatusLabel
              status={
                arch?.stores.customerAccount.status === 'active_primary' ||
                arch?.stores.customerAccount.status === 'configured_outbox_ready'
                  ? 'active'
                  : 'pending'
              }
            />
          </div>
          <dl className="space-y-1.5 text-xs">
            <div className="flex justify-between gap-2">
              <dt className="text-[#8B8B94]">Target owner</dt>
              <dd className="font-mono text-white">{arch?.stores.customerAccount.target ?? 'supabase_postgres'}</dd>
            </div>
            <div className="flex justify-between gap-2">
              <dt className="text-[#8B8B94]">Active runtime</dt>
              <dd className="font-mono text-[#D4D4D8]">{arch?.stores.customerAccount.activeRuntime ?? 'postgres'}</dd>
            </div>
            <div className="flex justify-between gap-2">
              <dt className="text-[#8B8B94]">Status</dt>
              <dd className="font-mono text-[#D4D4D8]">{arch?.stores.customerAccount.status ?? '—'}</dd>
            </div>
          </dl>
          <p className="text-[11px] text-[#71717A] leading-relaxed break-all">
            Migration: <span className="font-mono text-[#A1A1AA]">{arch?.stores.customerAccount.migrationFile}</span>
          </p>
        </div>

        <div className="rgb-card p-5 bg-[#0B0B0C] border border-[#1D1D21] rounded-md space-y-3">
          <div className="flex items-center justify-between gap-2">
            <div className="flex items-center gap-2 text-white text-sm font-medium">
              <Layers className="w-4 h-4 text-[#A1A1AA]" />
              Email Engine DB
            </div>
            <StatusLabel status={data?.firestore.status === 'ready' ? 'active' : data?.firestore.status === 'error' ? 'failed' : 'pending'} />
          </div>
          <dl className="space-y-1.5 text-xs">
            <div className="flex justify-between gap-2">
              <dt className="text-[#8B8B94]">Target owner</dt>
              <dd className="font-mono text-white">{arch?.stores.emailEngine.target ?? 'firestore_engine'}</dd>
            </div>
            <div className="flex justify-between gap-2">
              <dt className="text-[#8B8B94]">Active runtime</dt>
              <dd className="font-mono text-[#D4D4D8]">{arch?.stores.emailEngine.activeRuntime ?? 'postgres'}</dd>
            </div>
            <div className="flex justify-between gap-2">
              <dt className="text-[#8B8B94]">Access policy</dt>
              <dd className="font-mono text-[#D4D4D8]">server-admin only</dd>
            </div>
            <div className="flex justify-between gap-2">
              <dt className="text-[#8B8B94]">Database ID</dt>
              <dd className="font-mono text-[#D4D4D8]">{arch?.stores.emailEngine.databaseId ?? '(default)'}</dd>
            </div>
          </dl>
          <p className="text-[11px] text-[#71717A] leading-relaxed">
            {data?.firestore.detail}
          </p>
        </div>
      </div>

      {/* Sync Outbox & Reconciliation */}
      <div className="p-5 bg-[#0B0B0C] border border-[#1D1D21] rounded-md space-y-4">
        <div className="flex flex-col sm:flex-row sm:items-center sm:justify-between gap-3">
          <div>
            <h2 className="text-sm font-semibold text-white">Sync Outbox &amp; Reconciliation</h2>
            <p className="text-xs text-[#8B8B94] mt-0.5">
              Idempotent outbox events and deletion tombstones. The active PostgreSQL database stays the sole writable runtime store until external credentials are supplied (no split-brain dual writes).
            </p>
          </div>
          <button
            type="button"
            onClick={() => void handleReconcile()}
            disabled={busyAction !== null}
            className="inline-flex items-center justify-center gap-2 px-3.5 py-2 text-xs font-medium bg-white text-black rounded-md hover:bg-[#E4E4E7] disabled:opacity-50 whitespace-nowrap"
          >
            <Play className="w-3.5 h-3.5" />
            {busyAction === 'reconcile' ? 'Running…' : 'Run Reconciliation'}
          </button>
        </div>

        <div className="grid grid-cols-2 sm:grid-cols-4 gap-3">
          {[
            { label: 'Pending', value: syncCounts.pending ?? 0 },
            { label: 'Synced', value: syncCounts.synced ?? 0 },
            { label: 'Retry Scheduled', value: syncCounts.retry_scheduled ?? 0 },
            { label: 'Dead Letter', value: syncCounts.dead_letter ?? 0 },
          ].map((m) => (
            <div key={m.label} className="p-3 bg-[#111113] border border-[#1D1D21] rounded-md">
              <div className="text-[11px] text-[#8B8B94]">{m.label}</div>
              <div className="mt-1 text-lg font-semibold font-mono tabular-nums text-white">{m.value}</div>
            </div>
          ))}
        </div>

        <div className="overflow-x-auto border border-[#1D1D21] rounded-md">
          <table className="w-full text-left text-xs">
            <thead>
              <tr className="border-b border-[#1D1D21] text-[#8B8B94] bg-[#0F0F11]">
                <th className="px-3 py-2.5 font-medium">Run Time</th>
                <th className="px-3 py-2.5 font-medium">Status</th>
                <th className="px-3 py-2.5 font-medium">Processed</th>
                <th className="px-3 py-2.5 font-medium">Synced</th>
                <th className="px-3 py-2.5 font-medium">Failed</th>
                <th className="px-3 py-2.5 font-medium">Drift</th>
                <th className="px-3 py-2.5 font-medium">Duration</th>
              </tr>
            </thead>
            <tbody className="divide-y divide-[#1D1D21]">
              {(data?.sync.recentRuns ?? []).map((r) => (
                <tr key={r.id}>
                  <td className="px-3 py-2 text-[#A1A1AA] whitespace-nowrap">{formatDateTime(r.createdAt)}</td>
                  <td className="px-3 py-2 font-mono text-[#E4E4E7]">{r.status}</td>
                  <td className="px-3 py-2 font-mono tabular-nums text-[#D4D4D8]">{r.eventsProcessed}</td>
                  <td className="px-3 py-2 font-mono tabular-nums text-emerald-300">{r.eventsSynced}</td>
                  <td className="px-3 py-2 font-mono tabular-nums text-red-300">{r.eventsFailed}</td>
                  <td className="px-3 py-2 font-mono tabular-nums text-amber-300">{r.driftCount}</td>
                  <td className="px-3 py-2 font-mono tabular-nums text-[#8B8B94]">{r.durationMs} ms</td>
                </tr>
              ))}
              {!loading && (data?.sync.recentRuns.length ?? 0) === 0 && (
                <tr>
                  <td colSpan={7} className="px-3 py-6 text-center text-[#8B8B94]">
                    No reconciliation runs recorded yet.
                  </td>
                </tr>
              )}
            </tbody>
          </table>
        </div>
      </div>

      {/* Single-Source-of-Truth Ownership Matrix */}
      <div className="p-5 bg-[#0B0B0C] border border-[#1D1D21] rounded-md space-y-3">
        <div>
          <h2 className="text-sm font-semibold text-white">
            Single-Source-of-Truth Ownership Matrix ({arch?.ownership.length ?? 0} categories)
          </h2>
          <p className="text-xs text-[#8B8B94] mt-0.5">
            Each data category maps to exactly one target writable owner so writes never conflict between Supabase PostgreSQL and Firestore.
          </p>
        </div>
        <div className="overflow-x-auto border border-[#1D1D21] rounded-md">
          <table className="w-full text-left text-xs">
            <thead>
              <tr className="border-b border-[#1D1D21] text-[#8B8B94] bg-[#0F0F11]">
                <th className="px-3 py-2.5 font-medium">Category</th>
                <th className="px-3 py-2.5 font-medium">Target Owner</th>
                <th className="px-3 py-2.5 font-medium">Active Runtime</th>
                <th className="px-3 py-2.5 font-medium">Sync Direction</th>
                <th className="px-3 py-2.5 font-medium">Delete Tombstone</th>
                <th className="px-3 py-2.5 font-medium">Entities</th>
              </tr>
            </thead>
            <tbody className="divide-y divide-[#1D1D21]">
              {(arch?.ownership ?? []).map((rule) => (
                <tr key={rule.category}>
                  <td className="px-3 py-2.5 text-white font-medium whitespace-nowrap">{rule.label}</td>
                  <td className="px-3 py-2.5 font-mono text-[#D4D4D8] whitespace-nowrap">{rule.targetWritableOwner}</td>
                  <td className="px-3 py-2.5 font-mono text-[#A1A1AA] whitespace-nowrap">{rule.activeWritableOwner}</td>
                  <td className="px-3 py-2.5 font-mono text-[#A1A1AA] whitespace-nowrap">{rule.syncDirection}</td>
                  <td className="px-3 py-2.5 font-mono text-[#A1A1AA]">{rule.deletionPropagation ? 'yes' : 'no'}</td>
                  <td className="px-3 py-2.5 font-mono text-[11px] text-[#8B8B94]">{rule.entities.join(', ')}</td>
                </tr>
              ))}
            </tbody>
          </table>
        </div>
      </div>

      {/* PostgreSQL Live Storage & Retention */}
      <div className="p-5 bg-[#0B0B0C] border border-[#1D1D21] rounded-md space-y-4">
        <div className="flex flex-col sm:flex-row sm:items-center sm:justify-between gap-3">
          <div>
            <h2 className="text-sm font-semibold text-white flex items-center gap-2">
              <HardDrive className="w-4 h-4 text-[#A1A1AA]" />
              PostgreSQL Storage &amp; Retention
            </h2>
            <p className="text-xs text-[#8B8B94] mt-0.5">
              Live database footprint: <span className="font-mono text-white">{formatBytes(data?.storage.totalBytes ?? 0)}</span> across{' '}
              <span className="font-mono text-white">{data?.storage.tableCount ?? 0}</span> user tables.
            </p>
          </div>
          <button
            type="button"
            onClick={() => void handlePruneRetention()}
            disabled={busyAction !== null}
            className="inline-flex items-center justify-center gap-2 px-3 py-2 text-xs font-medium bg-[#111113] border border-[#242429] rounded-md text-[#E4E4E7] hover:bg-[#19191D] disabled:opacity-50 whitespace-nowrap"
          >
            <Trash2 className="w-3.5 h-3.5" />
            {busyAction === 'retention' ? 'Pruning…' : 'Prune Expired Tokens & Buckets'}
          </button>
        </div>

        <div className="overflow-x-auto max-h-72 border border-[#1D1D21] rounded-md">
          <table className="w-full text-left text-xs">
            <thead className="sticky top-0 bg-[#0F0F11]">
              <tr className="border-b border-[#1D1D21] text-[#8B8B94]">
                <th className="px-3 py-2 font-medium">Table</th>
                <th className="px-3 py-2 font-medium text-right">Est. Live Rows</th>
                <th className="px-3 py-2 font-medium text-right">Total Size (incl. indexes)</th>
              </tr>
            </thead>
            <tbody className="divide-y divide-[#1D1D21]">
              {(data?.storage.tables ?? []).map((t) => (
                <tr key={t.tableName}>
                  <td className="px-3 py-2 font-mono text-[#E4E4E7]">{t.tableName}</td>
                  <td className="px-3 py-2 font-mono tabular-nums text-right text-[#A1A1AA]">{t.liveRows.toLocaleString()}</td>
                  <td className="px-3 py-2 font-mono tabular-nums text-right text-[#D4D4D8]">{formatBytes(t.totalBytes)}</td>
                </tr>
              ))}
            </tbody>
          </table>
        </div>
      </div>

      {/* Backup Security & Free-Tier Quota Reference */}
      <div className="grid grid-cols-1 lg:grid-cols-3 gap-4">
        <div className="rgb-card p-5 bg-[#0B0B0C] border border-[#1D1D21] rounded-md space-y-3">
          <div className="flex items-center justify-between gap-2">
            <div className="flex items-center gap-2 text-sm font-semibold text-white">
              <ShieldCheck className="w-4 h-4 text-[#A1A1AA]" />
              Off-Site Backup Security
            </div>
            <StatusLabel status={arch?.backupSecurity.persistentEncryptionKeySet ? 'active' : 'warning'} />
          </div>
          <dl className="space-y-1.5 text-xs">
            <div className="flex justify-between gap-2">
              <dt className="text-[#8B8B94]">BACKUP_ENCRYPTION_KEY</dt>
              <dd className="font-mono text-white">
                {arch?.backupSecurity.persistentEncryptionKeySet ? 'persistent (set)' : 'ephemeral (unset)'}
              </dd>
            </div>
            <div className="flex justify-between gap-2">
              <dt className="text-[#8B8B94]">Off-site object replication</dt>
              <dd className="font-mono text-[#A1A1AA]">
                {arch?.backupSecurity.offsiteStorageConfigured ? 'configured' : 'manual export'}
              </dd>
            </div>
          </dl>
          <p className="text-[11px] text-[#8B8B94] leading-relaxed">
            {arch?.backupSecurity.guidance}
          </p>
        </div>

        <div className="lg:col-span-2 p-5 bg-[#0B0B0C] border border-[#1D1D21] rounded-md space-y-3">
          <div>
            <h2 className="text-sm font-semibold text-white">Free-Tier Quota Reference</h2>
            <p className="text-xs text-[#8B8B94] mt-0.5">
              Informational baseline limits only. VARKYRO never silently upgrades paid tiers or incurs charges without explicit owner approval.
            </p>
          </div>
          <div className="overflow-x-auto border border-[#1D1D21] rounded-md">
            <table className="w-full text-left text-xs">
              <thead>
                <tr className="border-b border-[#1D1D21] text-[#8B8B94] bg-[#0F0F11]">
                  <th className="px-3 py-2 font-medium">Provider</th>
                  <th className="px-3 py-2 font-medium">Metric</th>
                  <th className="px-3 py-2 font-medium">Baseline Limit</th>
                  <th className="px-3 py-2 font-medium">Note</th>
                </tr>
              </thead>
              <tbody className="divide-y divide-[#1D1D21]">
                {(arch?.quotaReference ?? []).map((q) => (
                  <tr key={`${q.provider}-${q.metric}`}>
                    <td className="px-3 py-2 text-white whitespace-nowrap">{q.provider}</td>
                    <td className="px-3 py-2 text-[#D4D4D8] whitespace-nowrap">{q.metric}</td>
                    <td className="px-3 py-2 font-mono text-[#E4E4E7] whitespace-nowrap">{q.freeLimit}</td>
                    <td className="px-3 py-2 text-[#8B8B94]">{q.note}</td>
                  </tr>
                ))}
              </tbody>
            </table>
          </div>
        </div>
      </div>
    </div>
  );
}
