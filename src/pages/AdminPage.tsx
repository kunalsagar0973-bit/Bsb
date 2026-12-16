import React, { useCallback, useEffect, useState } from 'react';
import {
  Activity,
  AlertTriangle,
  ArrowLeft,
  CreditCard,
  Database,
  Globe,
  HardDrive,
  Layers,
  LayoutDashboard,
  LifeBuoy,
  ListChecks,
  LogOut,
  Menu,
  Play,
  RefreshCw,
  RotateCcw,
  Server,
  Shield,
  ShieldAlert,
  X,
} from 'lucide-react';
import { useApp } from '../context/AppContext';
import { BrandLockup, CopyButton, StatusLabel, formatBytes, formatDateTime } from '../components/BrandMark';
import { ArchitectureTab } from '../components/admin/ArchitectureTab';

const ADMIN_TABS = [
  { id: 'overview', label: 'Overview', icon: LayoutDashboard },
  { id: 'workspaces', label: 'Workspaces', icon: Database },
  { id: 'domains', label: 'Domains', icon: Globe },
  { id: 'queue', label: 'Queue Ops', icon: ListChecks },
  { id: 'providers', label: 'Providers', icon: Server },
  { id: 'abuse', label: 'Abuse Desk', icon: ShieldAlert },
  { id: 'billing', label: 'Billing', icon: CreditCard },
  { id: 'support', label: 'Support', icon: LifeBuoy },
  { id: 'incidents', label: 'Incidents', icon: AlertTriangle },
  { id: 'backups', label: 'Backups & DR', icon: HardDrive },
  { id: 'architecture', label: 'Architecture', icon: Layers },
  { id: 'audit', label: 'Audit Logs', icon: Activity },
] as const;

type AdminTabId = (typeof ADMIN_TABS)[number]['id'];

interface ProviderHealth {
  providerKey: string;
  displayName: string;
  configured: boolean;
  liveCapable: boolean;
  status: string;
  detail: string;
  requiredEnvVars: string[];
}

interface AdminOverview {
  totals: {
    users: number;
    workspaces: number;
    domains: number;
    verifiedPaidRevenueMinor: number;
    openTickets: number;
    newInquiries: number;
  };
  messagesByState: Record<string, number>;
  queueByState: Record<string, number>;
  providers: ProviderHealth[];
}

interface AdminWorkspace {
  id: string;
  name: string;
  slug: string;
  planId: string;
  monthlyQuota: number;
  status: string;
  region: string;
  billingCurrency: string;
  createdAt: string;
  ownerEmail: string | null;
}

interface AdminDomain {
  id: string;
  workspaceId: string;
  domain: string;
  purpose: string;
  status: string;
  spfStatus: string;
  dkimStatus: string;
  dmarcStatus: string;
  lastCheckedAt: string | null;
  workspaceName: string | null;
}

interface AdminQueueJob {
  id: string;
  workspaceId: string | null;
  jobType: string;
  payloadRef: string;
  status: string;
  attempts: number;
  maxAttempts: number;
  runAt: string;
  lastError: string | null;
  createdAt: string;
}

interface AdminProviderConfig {
  id: string;
  providerKey: string;
  displayName: string;
  enabled: boolean;
  emergencyDisabled: boolean;
  priority: number;
  regions: string[];
  notes: string | null;
  updatedAt: string;
}

interface WorkspaceRisk {
  workspaceId: string;
  workspaceName: string;
  total: number;
  bounced: number;
  complained: number;
  failed: number;
}

interface SuppressionRow {
  id: string;
  email: string;
  reason: string;
  source: string;
  createdAt: string;
}

interface InvoiceRow {
  id: string;
  workspaceId: string;
  provider: string;
  providerInvoiceId: string | null;
  planId: string;
  amountMinor: number;
  taxMinor: number;
  currency: string;
  status: string;
  createdAt: string;
}

interface PaymentRow {
  id: string;
  workspaceId: string;
  provider: string;
  providerPaymentId: string | null;
  amountMinor: number;
  currency: string;
  status: string;
  verifiedAt: string | null;
  createdAt: string;
}

interface SupportTicketRow {
  id: string;
  workspaceId: string;
  subject: string;
  category: string;
  priority: string;
  status: string;
  body: string;
  adminNote: string | null;
  createdAt: string;
}

interface ContactInquiryRow {
  id: string;
  name: string;
  email: string;
  company: string | null;
  topic: string;
  message: string;
  status: string;
  createdAt: string;
}

interface StatusIncidentRow {
  id: string;
  title: string;
  component: string;
  severity: string;
  status: string;
  message: string;
  resolvedAt: string | null;
  createdAt: string;
}

interface BackupSnapshotRow {
  id: string;
  kind: string;
  status: string;
  encrypted: boolean;
  keyMode: string;
  checksumSha256: string;
  sizeBytes: number;
  tableCounts: Record<string, number>;
  rpoNote: string | null;
  rtoMs: number | null;
  storageFile: string | null;
  verifiedAt: string | null;
  createdAt: string;
}

interface AuditLogRow {
  id: string;
  actorEmail: string | null;
  actorType: string;
  action: string;
  resource: string;
  resourceId: string | null;
  reason: string | null;
  metadata: Record<string, unknown> | null;
  createdAt: string;
}

function formatMinor(amountMinor: number, currency = 'INR'): string {
  const zeroDecimal = currency === 'JPY';
  const major = zeroDecimal ? amountMinor : amountMinor / 100;
  try {
    return new Intl.NumberFormat(undefined, {
      style: 'currency',
      currency,
      maximumFractionDigits: zeroDecimal ? 0 : 2,
    }).format(major);
  } catch {
    return `${currency} ${major.toFixed(zeroDecimal ? 0 : 2)}`;
  }
}

export function AdminPage() {
  const { search, navigate, profile, apiFetch, signOutUser } = useApp();
  const rawTab = (new URLSearchParams(search).get('tab') || 'overview') as AdminTabId;
  const activeTab: AdminTabId = ADMIN_TABS.some((t) => t.id === rawTab) ? rawTab : 'overview';
  const [sidebarOpen, setSidebarOpen] = useState(false);

  const [loading, setLoading] = useState(false);
  const [busyKey, setBusyKey] = useState<string | null>(null);
  const [error, setError] = useState<string | null>(null);
  const [notice, setNotice] = useState<string | null>(null);

  const [overview, setOverview] = useState<AdminOverview | null>(null);
  const [workspaces, setWorkspaces] = useState<AdminWorkspace[]>([]);
  const [domains, setDomains] = useState<AdminDomain[]>([]);
  const [jobs, setJobs] = useState<AdminQueueJob[]>([]);
  const [providerConfigs, setProviderConfigs] = useState<AdminProviderConfig[]>([]);
  const [providerHealth, setProviderHealth] = useState<ProviderHealth[]>([]);
  const [workspaceRisk, setWorkspaceRisk] = useState<WorkspaceRisk[]>([]);
  const [globalSuppressions, setGlobalSuppressions] = useState<SuppressionRow[]>([]);
  const [invoices, setInvoices] = useState<InvoiceRow[]>([]);
  const [payments, setPayments] = useState<PaymentRow[]>([]);
  const [tickets, setTickets] = useState<SupportTicketRow[]>([]);
  const [inquiries, setInquiries] = useState<ContactInquiryRow[]>([]);
  const [incidents, setIncidents] = useState<StatusIncidentRow[]>([]);
  const [backups, setBackups] = useState<BackupSnapshotRow[]>([]);
  const [auditLogs, setAuditLogs] = useState<AuditLogRow[]>([]);

  // Workspace mutation panel state
  const [editingWs, setEditingWs] = useState<AdminWorkspace | null>(null);
  const [wsStatus, setWsStatus] = useState('active');
  const [wsPlan, setWsPlan] = useState('free');
  const [wsQuota, setWsQuota] = useState('1000');
  const [wsReason, setWsReason] = useState('');

  // Domain moderation state
  const [domainReason, setDomainReason] = useState<Record<string, string>>({});

  // Global suppression form state
  const [suppEmail, setSuppEmail] = useState('');
  const [suppReason, setSuppReason] = useState('policy');

  // Support note drafts
  const [ticketNotes, setTicketNotes] = useState<Record<string, string>>({});

  // Incident form state
  const [incTitle, setIncTitle] = useState('');
  const [incComponent, setIncComponent] = useState('Email API');
  const [incSeverity, setIncSeverity] = useState('degraded');
  const [incStatus, setIncStatus] = useState('investigating');
  const [incMessage, setIncMessage] = useState('');

  // Expanded backup table counts
  const [expandedBackupId, setExpandedBackupId] = useState<string | null>(null);

  // Provider priority/notes draft
  const [providerDrafts, setProviderDrafts] = useState<Record<string, { priority: string; notes: string }>>({});

  const selectTab = (id: AdminTabId) => {
    setSidebarOpen(false);
    setNotice(null);
    setError(null);
    navigate(id === 'overview' ? '/admin' : `/admin?tab=${id}`);
  };

  const fetchTab = useCallback(async () => {
    if (activeTab === 'architecture') {
      setLoading(false);
      return;
    }
    setLoading(true);
    setError(null);
    try {
      const endpointMap: Record<AdminTabId, string> = {
        overview: '/api/admin/overview',
        workspaces: '/api/admin/workspaces',
        domains: '/api/admin/domains',
        queue: '/api/admin/queue',
        providers: '/api/admin/providers',
        abuse: '/api/admin/abuse',
        billing: '/api/admin/billing',
        support: '/api/admin/support',
        incidents: '/api/admin/incidents',
        backups: '/api/admin/backups',
        architecture: '/api/admin/architecture',
        audit: '/api/admin/audit-logs',
      };
      const res = await apiFetch(endpointMap[activeTab]);
      const data = await res.json();
      if (!res.ok) throw new Error(data?.error || 'Failed to load admin data.');

      if (activeTab === 'overview') setOverview(data);
      if (activeTab === 'workspaces') setWorkspaces(data.workspaces || []);
      if (activeTab === 'domains') setDomains(data.domains || []);
      if (activeTab === 'queue') setJobs(data.jobs || []);
      if (activeTab === 'providers') {
        const cfgs: AdminProviderConfig[] = data.configs || [];
        setProviderConfigs(cfgs);
        setProviderHealth(data.health || []);
        const drafts: Record<string, { priority: string; notes: string }> = {};
        for (const c of cfgs) drafts[c.id] = { priority: String(c.priority), notes: c.notes || '' };
        setProviderDrafts(drafts);
      }
      if (activeTab === 'abuse') {
        setWorkspaceRisk(data.workspaceRisk || []);
        setGlobalSuppressions(data.globalSuppressions || []);
      }
      if (activeTab === 'billing') {
        setInvoices(data.invoices || []);
        setPayments(data.payments || []);
      }
      if (activeTab === 'support') {
        const tRows: SupportTicketRow[] = data.tickets || [];
        setTickets(tRows);
        setInquiries(data.inquiries || []);
        const notes: Record<string, string> = {};
        for (const t of tRows) notes[t.id] = t.adminNote || '';
        setTicketNotes(notes);
      }
      if (activeTab === 'incidents') setIncidents(data.incidents || []);
      if (activeTab === 'backups') setBackups(data.backups || []);
      if (activeTab === 'audit') setAuditLogs(data.logs || []);
    } catch (err: unknown) {
      setError(err instanceof Error ? err.message : 'Unable to load admin view.');
    } finally {
      setLoading(false);
    }
  }, [activeTab, apiFetch]);

  useEffect(() => {
    void fetchTab();
  }, [fetchTab]);

  const runAction = async (key: string, fn: () => Promise<string>) => {
    setBusyKey(key);
    setError(null);
    setNotice(null);
    try {
      const msg = await fn();
      setNotice(msg);
      await fetchTab();
    } catch (err: unknown) {
      setError(err instanceof Error ? err.message : 'Action failed.');
    } finally {
      setBusyKey(null);
    }
  };

  const openWorkspaceEditor = (ws: AdminWorkspace) => {
    setEditingWs(ws);
    setWsStatus(ws.status);
    setWsPlan(ws.planId);
    setWsQuota(String(ws.monthlyQuota));
    setWsReason('');
  };

  const handleSaveWorkspace = async (e: React.FormEvent) => {
    e.preventDefault();
    if (!editingWs) return;
    if (wsReason.trim().length < 3) {
      setError('Enter an audit reason (at least 3 characters) before saving workspace changes.');
      return;
    }
    await runAction(`ws-${editingWs.id}`, async () => {
      const res = await apiFetch(`/api/admin/workspaces/${editingWs.id}`, {
        method: 'PATCH',
        headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify({
          status: wsStatus,
          planId: wsPlan,
          monthlyQuota: Number(wsQuota),
          reason: wsReason.trim(),
        }),
      });
      const data = await res.json();
      if (!res.ok) throw new Error(data?.error || 'Failed to update workspace.');
      setEditingWs(null);
      return `Updated workspace "${editingWs.name}" and recorded audit entry.`;
    });
  };

  const handleDomainAction = (dom: AdminDomain, nextStatus: 'pending' | 'suspended') => {
    const reason = (domainReason[dom.id] || '').trim();
    if (reason.length < 3) {
      setError(`Provide an audit reason for ${dom.domain} (minimum 3 characters).`);
      return;
    }
    void runAction(`dom-${dom.id}`, async () => {
      const res = await apiFetch(`/api/admin/domains/${dom.id}`, {
        method: 'PATCH',
        headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify({ status: nextStatus, reason }),
      });
      const data = await res.json();
      if (!res.ok) throw new Error(data?.error || 'Domain update failed.');
      setDomainReason((prev) => ({ ...prev, [dom.id]: '' }));
      return nextStatus === 'suspended'
        ? `Suspended ${dom.domain}.`
        : `Reset ${dom.domain} to pending for real DNS re-verification.`;
    });
  };

  const handleDrainQueue = () => {
    void runAction('queue-drain', async () => {
      const res = await apiFetch('/api/admin/queue/drain', { method: 'POST' });
      const data = await res.json();
      if (!res.ok) throw new Error(data?.error || 'Worker drain failed.');
      return `Worker tick processed ${Number(data.processed ?? 0)} job(s).`;
    });
  };

  const handleQueueJob = (id: string, action: 'replay' | 'cancel') => {
    void runAction(`job-${action}-${id}`, async () => {
      const res = await apiFetch(`/api/admin/queue/${id}/${action}`, { method: 'POST' });
      const data = await res.json();
      if (!res.ok) throw new Error(data?.error || `Failed to ${action} job.`);
      return action === 'replay' ? 'Job queued for replay.' : 'Job cancelled.';
    });
  };

  const handleProviderPatch = (id: string, payload: Record<string, unknown>, label: string) => {
    void runAction(`prov-${id}`, async () => {
      const res = await apiFetch(`/api/admin/providers/${id}`, {
        method: 'PATCH',
        headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify(payload),
      });
      const data = await res.json();
      if (!res.ok) throw new Error(data?.error || 'Failed to update provider config.');
      return label;
    });
  };

  const handleAddGlobalSuppression = (e: React.FormEvent) => {
    e.preventDefault();
    if (!suppEmail.trim().includes('@')) {
      setError('Enter a valid email address.');
      return;
    }
    void runAction('global-supp', async () => {
      const res = await apiFetch('/api/admin/abuse/global-suppression', {
        method: 'POST',
        headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify({ email: suppEmail.trim(), reason: suppReason }),
      });
      const data = await res.json();
      if (!res.ok) throw new Error(data?.error || 'Failed to add global suppression.');
      setSuppEmail('');
      return `Added ${suppEmail.trim()} to global suppression list.`;
    });
  };

  const handleTicketUpdate = (id: string, status: string) => {
    void runAction(`ticket-${id}`, async () => {
      const res = await apiFetch(`/api/admin/support/${id}`, {
        method: 'PATCH',
        headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify({ status, adminNote: ticketNotes[id] ?? '' }),
      });
      const data = await res.json();
      if (!res.ok) throw new Error(data?.error || 'Failed to update ticket.');
      return 'Support ticket updated.';
    });
  };

  const handleInquiryUpdate = (id: string, status: string) => {
    void runAction(`inq-${id}`, async () => {
      const res = await apiFetch(`/api/admin/inquiries/${id}`, {
        method: 'PATCH',
        headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify({ status }),
      });
      const data = await res.json();
      if (!res.ok) throw new Error(data?.error || 'Failed to update inquiry.');
      return `Inquiry marked ${status}.`;
    });
  };

  const handleCreateIncident = (e: React.FormEvent) => {
    e.preventDefault();
    if (!incTitle.trim() || !incMessage.trim()) {
      setError('Title and message are required to publish an incident.');
      return;
    }
    void runAction('inc-create', async () => {
      const res = await apiFetch('/api/admin/incidents', {
        method: 'POST',
        headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify({
          title: incTitle.trim(),
          component: incComponent.trim(),
          severity: incSeverity,
          status: incStatus,
          message: incMessage.trim(),
        }),
      });
      const data = await res.json();
      if (!res.ok) throw new Error(data?.error || 'Failed to publish incident.');
      setIncTitle('');
      setIncMessage('');
      return 'Status incident published to public status page.';
    });
  };

  const handleIncidentStatus = (id: string, status: string) => {
    void runAction(`inc-${id}`, async () => {
      const res = await apiFetch(`/api/admin/incidents/${id}`, {
        method: 'PATCH',
        headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify({ status }),
      });
      const data = await res.json();
      if (!res.ok) throw new Error(data?.error || 'Failed to update incident.');
      return `Incident updated to ${status}.`;
    });
  };

  const handleCreateBackup = () => {
    void runAction('backup-create', async () => {
      const res = await apiFetch('/api/admin/backups', { method: 'POST' });
      const data = await res.json();
      if (!res.ok) throw new Error(data?.error || 'Failed to create encrypted snapshot.');
      return `Created encrypted snapshot (${formatBytes(data.backup?.sizeBytes ?? 0)}).`;
    });
  };

  const handleRestoreDrill = (id: string) => {
    void runAction(`drill-${id}`, async () => {
      const res = await apiFetch(`/api/admin/backups/${id}/drill`, { method: 'POST' });
      const data = await res.json();
      if (!res.ok) throw new Error(data?.error || 'Restore drill failed.');
      const b = data.backup as BackupSnapshotRow;
      if (b.status === 'verified') {
        return `Restore drill verified in ${b.rtoMs ?? 0} ms.`;
      }
      if (b.status === 'verified_ephemeral') {
        return `In-process drill passed in ${b.rtoMs ?? 0} ms (ephemeral session key — not restart-durable; set BACKUP_ENCRYPTION_KEY).`;
      }
      return `Restore drill recorded failure: ${b.rpoNote || 'see details'}`;
    });
  };

  const sidebarContent = (
    <div className="flex flex-col h-full bg-[#070708] border-r border-[#1D1D21]">
      <div className="h-14 px-4 flex items-center justify-between border-b border-[#1D1D21]">
        <a
          href="/"
          onClick={(e) => {
            e.preventDefault();
            navigate('/');
          }}
        >
          <BrandLockup className="text-sm" />
        </a>
        <button
          type="button"
          onClick={() => setSidebarOpen(false)}
          className="lg:hidden p-1 text-[#A1A1AA] hover:text-white cursor-pointer"
          aria-label="Close sidebar"
        >
          <X className="w-4 h-4" />
        </button>
      </div>

      <div className="px-4 py-3 border-b border-[#1D1D21] flex items-center gap-2 text-xs text-amber-300 font-medium">
        <Shield className="w-3.5 h-3.5 shrink-0" />
        <span className="truncate">Platform Operations</span>
      </div>

      <nav className="flex-1 overflow-y-auto p-2 space-y-0.5" aria-label="Admin">
        {ADMIN_TABS.map((item) => {
          const Icon = item.icon;
          const active = activeTab === item.id;
          return (
            <button
              key={item.id}
              type="button"
              onClick={() => selectTab(item.id)}
              className={`w-full flex items-center gap-2.5 px-3 py-2 text-xs font-medium rounded-md transition-colors cursor-pointer ${
                active ? 'bg-[#18181B] text-white' : 'text-[#A1A1AA] hover:text-white hover:bg-[#0F0F12]'
              }`}
            >
              <Icon className="w-3.5 h-3.5 shrink-0" />
              <span className="truncate">{item.label}</span>
            </button>
          );
        })}
      </nav>

      <div className="p-2 border-t border-[#1D1D21] space-y-1">
        <button
          type="button"
          onClick={() => navigate('/dashboard')}
          className="w-full flex items-center gap-2.5 px-3 py-2 text-xs text-[#D4D4D8] hover:text-white hover:bg-[#141417] rounded-md cursor-pointer"
        >
          <ArrowLeft className="w-3.5 h-3.5 shrink-0" />
          <span>Customer Console</span>
        </button>
        <button
          type="button"
          onClick={() => void signOutUser()}
          className="w-full flex items-center gap-2.5 px-3 py-2 text-xs text-[#A1A1AA] hover:text-white hover:bg-[#141417] rounded-md cursor-pointer"
        >
          <LogOut className="w-3.5 h-3.5 shrink-0" />
          <span>Sign out</span>
        </button>
      </div>
    </div>
  );

  return (
    <div className="min-h-screen bg-[#050505] text-[#FAFAFA] flex">
      <aside className="hidden lg:block w-60 shrink-0 sticky top-0 h-screen">{sidebarContent}</aside>

      {sidebarOpen && (
        <div className="fixed inset-0 z-50 lg:hidden flex">
          <div className="w-64 h-full">{sidebarContent}</div>
          <div className="flex-1 bg-black/70" onClick={() => setSidebarOpen(false)} />
        </div>
      )}

      <div className="flex-1 min-w-0 flex flex-col">
        <header className="sticky top-0 z-30 h-14 px-4 lg:px-8 bg-[#050505]/95 backdrop-blur-sm border-b border-[#1D1D21] flex items-center justify-between gap-4">
          <div className="flex items-center gap-3 min-w-0">
            <button
              type="button"
              onClick={() => setSidebarOpen(true)}
              className="lg:hidden p-1.5 text-[#D4D4D8] hover:text-white cursor-pointer"
              aria-label="Open admin sidebar"
            >
              <Menu className="w-5 h-5" />
            </button>
            <span className="text-xs text-[#8B8B94] truncate">
              Admin <span className="mx-1.5 text-[#3F3F46]">/</span>{' '}
              <span className="text-white">{ADMIN_TABS.find((t) => t.id === activeTab)?.label}</span>
            </span>
          </div>

          <div className="flex items-center gap-2.5 sm:gap-3 shrink-0">
            <button
              type="button"
              onClick={() => void fetchTab()}
              disabled={loading}
              className="inline-flex items-center gap-1.5 px-2.5 py-1.5 text-xs text-[#D4D4D8] hover:text-white border border-[#242429] hover:border-[#3F3F46] rounded-md cursor-pointer disabled:opacity-50"
            >
              <RefreshCw className={`w-3.5 h-3.5 ${loading ? 'animate-spin' : ''}`} />
              <span className="hidden sm:inline">Refresh</span>
            </button>
            <span className="hidden sm:inline text-xs text-[#A1A1AA] truncate max-w-[200px]">{profile?.email}</span>
          </div>
        </header>

        <main className="flex-1 p-4 lg:p-8 max-w-[1320px] w-full mx-auto space-y-6">
          {error && (
            <div className="px-4 py-3 text-xs text-red-200 bg-red-950/30 border border-red-900/60 rounded-md flex items-center justify-between gap-3">
              <span>{error}</span>
              <button type="button" onClick={() => setError(null)} className="text-red-300 hover:text-white cursor-pointer">
                Dismiss
              </button>
            </div>
          )}
          {notice && (
            <div className="px-4 py-3 text-xs text-emerald-200 bg-emerald-950/30 border border-emerald-900/60 rounded-md flex items-center justify-between gap-3">
              <span>{notice}</span>
              <button type="button" onClick={() => setNotice(null)} className="text-emerald-300 hover:text-white cursor-pointer">
                Dismiss
              </button>
            </div>
          )}

          {/* OVERVIEW */}
          {activeTab === 'overview' && (
            <div className="space-y-8">
              <div>
                <h1 className="font-display text-2xl font-semibold text-white">Platform Overview</h1>
                <p className="mt-1 text-sm text-[#A1A1AA]">
                  Live aggregates from PostgreSQL. All administrative mutations require an explicit audit record.
                </p>
              </div>

              <div className="grid grid-cols-2 lg:grid-cols-6 gap-4">
                {[
                  { label: 'Users', value: overview ? String(overview.totals.users) : '—' },
                  { label: 'Workspaces', value: overview ? String(overview.totals.workspaces) : '—' },
                  { label: 'Domains', value: overview ? String(overview.totals.domains) : '—' },
                  {
                    label: 'Verified Revenue',
                    value: overview ? formatMinor(overview.totals.verifiedPaidRevenueMinor, 'INR') : '—',
                  },
                  { label: 'Open Tickets', value: overview ? String(overview.totals.openTickets) : '—' },
                  { label: 'New Inquiries', value: overview ? String(overview.totals.newInquiries) : '—' },
                ].map((stat) => (
                  <div key={stat.label} className="p-4 bg-[#0B0B0C] border border-[#1D1D21] rounded-md">
                    <div className="text-xs text-[#8B8B94]">{stat.label}</div>
                    <div className="mt-2 font-display text-xl font-semibold text-white tabular-nums">{stat.value}</div>
                  </div>
                ))}
              </div>

              <div className="grid grid-cols-1 lg:grid-cols-2 gap-6">
                <section className="p-5 bg-[#0B0B0C] border border-[#1D1D21] rounded-md space-y-4">
                  <h2 className="text-sm font-semibold text-white">Messages by Lifecycle State</h2>
                  {overview && Object.keys(overview.messagesByState).length > 0 ? (
                    <div className="divide-y divide-[#1D1D21]">
                      {Object.entries(overview.messagesByState).map(([state, total]) => (
                        <div key={state} className="py-2.5 flex items-center justify-between text-xs">
                          <StatusLabel status={state} />
                          <span className="font-mono text-white tabular-nums">{total.toLocaleString()}</span>
                        </div>
                      ))}
                    </div>
                  ) : (
                    <p className="text-xs text-[#8B8B94]">No messages recorded yet.</p>
                  )}
                </section>

                <section className="p-5 bg-[#0B0B0C] border border-[#1D1D21] rounded-md space-y-4">
                  <div className="flex items-center justify-between">
                    <h2 className="text-sm font-semibold text-white">Durable Queue Depth</h2>
                    <button
                      type="button"
                      onClick={() => selectTab('queue')}
                      className="text-xs text-[#A1A1AA] hover:text-white cursor-pointer"
                    >
                      Open Queue Ops
                    </button>
                  </div>
                  {overview && Object.keys(overview.queueByState).length > 0 ? (
                    <div className="divide-y divide-[#1D1D21]">
                      {Object.entries(overview.queueByState).map(([state, total]) => (
                        <div key={state} className="py-2.5 flex items-center justify-between text-xs">
                          <StatusLabel status={state} />
                          <span className="font-mono text-white tabular-nums">{total.toLocaleString()}</span>
                        </div>
                      ))}
                    </div>
                  ) : (
                    <p className="text-xs text-[#8B8B94]">Queue is empty.</p>
                  )}
                </section>
              </div>

              <section className="p-5 bg-[#0B0B0C] border border-[#1D1D21] rounded-md space-y-4">
                <div className="flex items-center justify-between">
                  <h2 className="text-sm font-semibold text-white">Delivery Adapter Readiness</h2>
                  <button
                    type="button"
                    onClick={() => selectTab('providers')}
                    className="text-xs text-[#A1A1AA] hover:text-white cursor-pointer"
                  >
                    Configure Routing
                  </button>
                </div>
                <div className="overflow-x-auto">
                  <table className="w-full text-left text-xs">
                    <thead>
                      <tr className="border-b border-[#1D1D21] text-[#8B8B94]">
                        <th className="pb-2.5 font-medium">Provider</th>
                        <th className="pb-2.5 font-medium">Status</th>
                        <th className="pb-2.5 font-medium">Detail</th>
                        <th className="pb-2.5 font-medium">Required Env Vars</th>
                      </tr>
                    </thead>
                    <tbody className="divide-y divide-[#1D1D21]">
                      {(overview?.providers || []).map((p) => (
                        <tr key={p.providerKey}>
                          <td className="py-3 font-medium text-white whitespace-nowrap pr-4">{p.displayName}</td>
                          <td className="py-3 pr-4">
                            <StatusLabel status={p.status === 'unconfigured' ? 'awaiting_configuration' : p.status} />
                          </td>
                          <td className="py-3 text-[#A1A1AA] pr-4">{p.detail}</td>
                          <td className="py-3 font-mono text-[11px] text-[#8B8B94]">
                            {p.requiredEnvVars.length ? p.requiredEnvVars.join(', ') : 'None'}
                          </td>
                        </tr>
                      ))}
                    </tbody>
                  </table>
                </div>
              </section>
            </div>
          )}

          {/* WORKSPACES */}
          {activeTab === 'workspaces' && (
            <div className="space-y-6">
              <div>
                <h1 className="font-display text-2xl font-semibold text-white">Workspaces</h1>
                <p className="mt-1 text-sm text-[#A1A1AA]">
                  Inspect tenant accounts and apply audited status, plan, or quota adjustments.
                </p>
              </div>

              {editingWs && (
                <form
                  onSubmit={handleSaveWorkspace}
                  className="p-5 bg-[#0B0B0C] border border-[#2A2A30] rounded-md space-y-4"
                >
                  <div className="flex items-center justify-between">
                    <h2 className="text-sm font-semibold text-white">
                      Modify Workspace: {editingWs.name} ({editingWs.ownerEmail || 'no owner email'})
                    </h2>
                    <button
                      type="button"
                      onClick={() => setEditingWs(null)}
                      className="text-xs text-[#A1A1AA] hover:text-white cursor-pointer"
                    >
                      Cancel
                    </button>
                  </div>
                  <div className="grid grid-cols-1 sm:grid-cols-3 gap-4">
                    <label className="block space-y-1.5 text-xs">
                      <span className="text-[#A1A1AA]">Status</span>
                      <select
                        value={wsStatus}
                        onChange={(e) => setWsStatus(e.target.value)}
                        className="w-full px-3 py-2 bg-[#111113] border border-[#242429] rounded-md text-white"
                      >
                        <option value="active">active</option>
                        <option value="throttled">throttled</option>
                        <option value="suspended">suspended</option>
                      </select>
                    </label>
                    <label className="block space-y-1.5 text-xs">
                      <span className="text-[#A1A1AA]">Plan</span>
                      <select
                        value={wsPlan}
                        onChange={(e) => setWsPlan(e.target.value)}
                        className="w-full px-3 py-2 bg-[#111113] border border-[#242429] rounded-md text-white"
                      >
                        {['free', 'starter', 'growth', 'pro', 'business', 'enterprise'].map((p) => (
                          <option key={p} value={p}>{p}</option>
                        ))}
                      </select>
                    </label>
                    <label className="block space-y-1.5 text-xs">
                      <span className="text-[#A1A1AA]">Monthly Quota</span>
                      <input
                        type="number"
                        min={0}
                        max={100000000}
                        value={wsQuota}
                        onChange={(e) => setWsQuota(e.target.value)}
                        className="w-full px-3 py-2 bg-[#111113] border border-[#242429] rounded-md text-white tabular-nums"
                      />
                    </label>
                  </div>
                  <label className="block space-y-1.5 text-xs">
                    <span className="text-[#A1A1AA]">Audit Reason (required)</span>
                    <input
                      type="text"
                      required
                      minLength={3}
                      value={wsReason}
                      onChange={(e) => setWsReason(e.target.value)}
                      placeholder="e.g., Approved enterprise trial quota increase per ticket #104"
                      className="w-full px-3 py-2 bg-[#111113] border border-[#242429] rounded-md text-white"
                    />
                  </label>
                  <button
                    type="submit"
                    disabled={busyKey === `ws-${editingWs.id}`}
                    className="px-4 py-2 text-xs font-semibold bg-white text-[#050505] rounded-md hover:bg-[#E4E4E7] cursor-pointer disabled:opacity-50"
                  >
                    {busyKey === `ws-${editingWs.id}` ? 'Saving...' : 'Save Audited Change'}
                  </button>
                </form>
              )}

              <div className="bg-[#0B0B0C] border border-[#1D1D21] rounded-md overflow-x-auto">
                <table className="w-full text-left text-xs">
                  <thead>
                    <tr className="border-b border-[#1D1D21] text-[#8B8B94]">
                      <th className="px-4 py-3 font-medium">Workspace</th>
                      <th className="px-4 py-3 font-medium">Owner</th>
                      <th className="px-4 py-3 font-medium">Plan</th>
                      <th className="px-4 py-3 font-medium">Quota</th>
                      <th className="px-4 py-3 font-medium">Region</th>
                      <th className="px-4 py-3 font-medium">Status</th>
                      <th className="px-4 py-3 font-medium">Created</th>
                      <th className="px-4 py-3 font-medium text-right">Action</th>
                    </tr>
                  </thead>
                  <tbody className="divide-y divide-[#1D1D21]">
                    {workspaces.map((ws) => (
                      <tr key={ws.id} className="hover:bg-[#111113]/60">
                        <td className="px-4 py-3">
                          <div className="font-medium text-white">{ws.name}</div>
                          <div className="font-mono text-[11px] text-[#71717A]">{ws.slug}</div>
                        </td>
                        <td className="px-4 py-3 text-[#A1A1AA]">{ws.ownerEmail || '—'}</td>
                        <td className="px-4 py-3 uppercase font-mono text-[11px] text-white">{ws.planId}</td>
                        <td className="px-4 py-3 font-mono tabular-nums text-[#D4D4D8]">{ws.monthlyQuota.toLocaleString()}</td>
                        <td className="px-4 py-3 font-mono text-[11px] text-[#A1A1AA]">{ws.region}</td>
                        <td className="px-4 py-3"><StatusLabel status={ws.status} /></td>
                        <td className="px-4 py-3 text-[#8B8B94] whitespace-nowrap">{formatDateTime(ws.createdAt)}</td>
                        <td className="px-4 py-3 text-right">
                          <button
                            type="button"
                            onClick={() => openWorkspaceEditor(ws)}
                            className="text-xs text-[#D4D4D8] hover:text-white border border-[#242429] hover:border-[#3F3F46] px-2.5 py-1 rounded-md cursor-pointer"
                          >
                            Edit
                          </button>
                        </td>
                      </tr>
                    ))}
                    {!loading && workspaces.length === 0 && (
                      <tr>
                        <td colSpan={8} className="px-4 py-8 text-center text-[#8B8B94]">No workspaces found.</td>
                      </tr>
                    )}
                  </tbody>
                </table>
              </div>
            </div>
          )}

          {/* DOMAINS */}
          {activeTab === 'domains' && (
            <div className="space-y-6">
              <div>
                <h1 className="font-display text-2xl font-semibold text-white">Domains</h1>
                <p className="mt-1 text-sm text-[#A1A1AA]">
                  Admins can suspend a domain or reset it to pending. Domains become verified only through real DNS lookups.
                </p>
              </div>

              <div className="bg-[#0B0B0C] border border-[#1D1D21] rounded-md overflow-x-auto">
                <table className="w-full text-left text-xs">
                  <thead>
                    <tr className="border-b border-[#1D1D21] text-[#8B8B94]">
                      <th className="px-4 py-3 font-medium">Domain</th>
                      <th className="px-4 py-3 font-medium">Workspace</th>
                      <th className="px-4 py-3 font-medium">Status</th>
                      <th className="px-4 py-3 font-medium">SPF / DKIM / DMARC</th>
                      <th className="px-4 py-3 font-medium">Last Checked</th>
                      <th className="px-4 py-3 font-medium">Audit Reason & Action</th>
                    </tr>
                  </thead>
                  <tbody className="divide-y divide-[#1D1D21]">
                    {domains.map((d) => (
                      <tr key={d.id}>
                        <td className="px-4 py-3">
                          <div className="font-mono text-white">{d.domain}</div>
                          <div className="text-[11px] text-[#71717A]">{d.purpose}</div>
                        </td>
                        <td className="px-4 py-3 text-[#A1A1AA]">{d.workspaceName || '—'}</td>
                        <td className="px-4 py-3"><StatusLabel status={d.status} /></td>
                        <td className="px-4 py-3 space-x-2 whitespace-nowrap">
                          <StatusLabel status={d.spfStatus} />
                          <span className="text-[#3F3F46]">/</span>
                          <StatusLabel status={d.dkimStatus} />
                          <span className="text-[#3F3F46]">/</span>
                          <StatusLabel status={d.dmarcStatus} />
                        </td>
                        <td className="px-4 py-3 text-[#8B8B94] whitespace-nowrap">{formatDateTime(d.lastCheckedAt)}</td>
                        <td className="px-4 py-3">
                          <div className="flex items-center gap-2">
                            <input
                              type="text"
                              value={domainReason[d.id] || ''}
                              onChange={(e) => setDomainReason((prev) => ({ ...prev, [d.id]: e.target.value }))}
                              placeholder="Audit reason..."
                              className="w-40 px-2.5 py-1 bg-[#111113] border border-[#242429] rounded-md text-xs text-white"
                            />
                            <button
                              type="button"
                              disabled={busyKey === `dom-${d.id}`}
                              onClick={() => handleDomainAction(d, 'pending')}
                              className="px-2 py-1 text-xs text-[#D4D4D8] border border-[#242429] hover:border-[#3F3F46] rounded-md cursor-pointer whitespace-nowrap"
                            >
                              Reset
                            </button>
                            <button
                              type="button"
                              disabled={busyKey === `dom-${d.id}` || d.status === 'suspended'}
                              onClick={() => handleDomainAction(d, 'suspended')}
                              className="px-2 py-1 text-xs text-red-300 border border-red-900/60 hover:bg-red-950/40 rounded-md cursor-pointer whitespace-nowrap disabled:opacity-40"
                            >
                              Suspend
                            </button>
                          </div>
                        </td>
                      </tr>
                    ))}
                    {!loading && domains.length === 0 && (
                      <tr>
                        <td colSpan={6} className="px-4 py-8 text-center text-[#8B8B94]">No domains registered yet.</td>
                      </tr>
                    )}
                  </tbody>
                </table>
              </div>
            </div>
          )}

          {/* QUEUE OPS */}
          {activeTab === 'queue' && (
            <div className="space-y-6">
              <div className="flex flex-wrap items-center justify-between gap-4">
                <div>
                  <h1 className="font-display text-2xl font-semibold text-white">Queue Operations</h1>
                  <p className="mt-1 text-sm text-[#A1A1AA]">
                    PostgreSQL-backed durable jobs with lease locking, exponential backoff, and dead-letter inspection.
                  </p>
                </div>
                <button
                  type="button"
                  onClick={handleDrainQueue}
                  disabled={busyKey === 'queue-drain'}
                  className="inline-flex items-center gap-2 px-4 py-2 text-xs font-semibold bg-white text-[#050505] rounded-md hover:bg-[#E4E4E7] cursor-pointer disabled:opacity-50"
                >
                  <Play className="w-3.5 h-3.5" />
                  <span>{busyKey === 'queue-drain' ? 'Draining...' : 'Run Worker Tick (15)'}</span>
                </button>
              </div>

              <div className="bg-[#0B0B0C] border border-[#1D1D21] rounded-md overflow-x-auto">
                <table className="w-full text-left text-xs">
                  <thead>
                    <tr className="border-b border-[#1D1D21] text-[#8B8B94]">
                      <th className="px-4 py-3 font-medium">Type / Ref</th>
                      <th className="px-4 py-3 font-medium">Status</th>
                      <th className="px-4 py-3 font-medium">Attempts</th>
                      <th className="px-4 py-3 font-medium">Run At</th>
                      <th className="px-4 py-3 font-medium">Last Error</th>
                      <th className="px-4 py-3 font-medium text-right">Actions</th>
                    </tr>
                  </thead>
                  <tbody className="divide-y divide-[#1D1D21]">
                    {jobs.map((j) => {
                      const replayable = ['dead_letter', 'retry_scheduled', 'cancelled'].includes(j.status);
                      const cancellable = ['pending', 'retry_scheduled'].includes(j.status);
                      return (
                        <tr key={j.id}>
                          <td className="px-4 py-3">
                            <div className="font-mono text-white">{j.jobType}</div>
                            <div className="font-mono text-[11px] text-[#71717A] truncate max-w-[200px]">{j.payloadRef}</div>
                          </td>
                          <td className="px-4 py-3"><StatusLabel status={j.status} /></td>
                          <td className="px-4 py-3 font-mono tabular-nums text-[#D4D4D8]">
                            {j.attempts} / {j.maxAttempts}
                          </td>
                          <td className="px-4 py-3 text-[#8B8B94] whitespace-nowrap">{formatDateTime(j.runAt)}</td>
                          <td className="px-4 py-3 text-red-300/90 max-w-xs truncate" title={j.lastError || ''}>
                            {j.lastError || '—'}
                          </td>
                          <td className="px-4 py-3 text-right space-x-2 whitespace-nowrap">
                            {replayable && (
                              <button
                                type="button"
                                disabled={busyKey === `job-replay-${j.id}`}
                                onClick={() => handleQueueJob(j.id, 'replay')}
                                className="inline-flex items-center gap-1 px-2 py-1 text-xs text-white border border-[#2A2A30] hover:border-white rounded-md cursor-pointer"
                              >
                                <RotateCcw className="w-3 h-3" />
                                Replay
                              </button>
                            )}
                            {cancellable && (
                              <button
                                type="button"
                                disabled={busyKey === `job-cancel-${j.id}`}
                                onClick={() => handleQueueJob(j.id, 'cancel')}
                                className="px-2 py-1 text-xs text-red-300 border border-red-900/60 hover:bg-red-950/40 rounded-md cursor-pointer"
                              >
                                Cancel
                              </button>
                            )}
                          </td>
                        </tr>
                      );
                    })}
                    {!loading && jobs.length === 0 && (
                      <tr>
                        <td colSpan={6} className="px-4 py-8 text-center text-[#8B8B94]">No queue jobs recorded.</td>
                      </tr>
                    )}
                  </tbody>
                </table>
              </div>
            </div>
          )}

          {/* PROVIDERS */}
          {activeTab === 'providers' && (
            <div className="space-y-6">
              <div>
                <h1 className="font-display text-2xl font-semibold text-white">Provider Routing & Kill Switch</h1>
                <p className="mt-1 text-sm text-[#A1A1AA]">
                  Lower priority numbers are selected first for eligible live sends. Credentials live strictly in server environment variables.
                </p>
              </div>

              <div className="space-y-4">
                {providerConfigs.map((cfg) => {
                  const health = providerHealth.find((h) => h.providerKey === cfg.providerKey);
                  const draft = providerDrafts[cfg.id] || { priority: String(cfg.priority), notes: cfg.notes || '' };
                  return (
                    <div key={cfg.id} className="p-5 bg-[#0B0B0C] border border-[#1D1D21] rounded-md space-y-4">
                      <div className="flex flex-wrap items-start justify-between gap-4">
                        <div>
                          <div className="flex items-center gap-3">
                            <h2 className="text-sm font-semibold text-white">{cfg.displayName}</h2>
                            <span className="font-mono text-[11px] text-[#71717A]">{cfg.providerKey}</span>
                            {health && (
                              <StatusLabel status={health.status === 'unconfigured' ? 'awaiting_configuration' : health.status} />
                            )}
                          </div>
                          {health && <p className="mt-1 text-xs text-[#A1A1AA]">{health.detail}</p>}
                          <p className="mt-1 text-[11px] font-mono text-[#71717A]">
                            Regions: {cfg.regions.join(', ')}
                          </p>
                        </div>

                        <div className="flex items-center gap-2">
                          <button
                            type="button"
                            disabled={busyKey === `prov-${cfg.id}`}
                            onClick={() =>
                              handleProviderPatch(
                                cfg.id,
                                { enabled: !cfg.enabled },
                                `${cfg.displayName} ${!cfg.enabled ? 'enabled' : 'disabled'}.`,
                              )
                            }
                            className={`px-3 py-1.5 text-xs font-medium border rounded-md cursor-pointer ${
                              cfg.enabled
                                ? 'text-white border-[#3F3F46] bg-[#18181B]'
                                : 'text-[#A1A1AA] border-[#242429]'
                            }`}
                          >
                            {cfg.enabled ? 'Enabled' : 'Disabled'}
                          </button>
                          <button
                            type="button"
                            disabled={busyKey === `prov-${cfg.id}`}
                            onClick={() =>
                              handleProviderPatch(
                                cfg.id,
                                { emergencyDisabled: !cfg.emergencyDisabled },
                                `${cfg.displayName} emergency kill switch ${!cfg.emergencyDisabled ? 'ACTIVATED' : 'cleared'}.`,
                              )
                            }
                            className={`px-3 py-1.5 text-xs font-medium border rounded-md cursor-pointer ${
                              cfg.emergencyDisabled
                                ? 'text-red-200 bg-red-950/60 border-red-800'
                                : 'text-red-300 border-red-900/50 hover:bg-red-950/30'
                            }`}
                          >
                            {cfg.emergencyDisabled ? 'Kill Switch Active' : 'Emergency Disable'}
                          </button>
                        </div>
                      </div>

                      <div className="grid grid-cols-1 sm:grid-cols-4 gap-3 pt-3 border-t border-[#1D1D21]">
                        <label className="block space-y-1 text-xs">
                          <span className="text-[#8B8B94]">Priority (1–999)</span>
                          <input
                            type="number"
                            min={1}
                            max={999}
                            value={draft.priority}
                            onChange={(e) =>
                              setProviderDrafts((prev) => ({
                                ...prev,
                                [cfg.id]: { ...draft, priority: e.target.value },
                              }))
                            }
                            className="w-full px-3 py-1.5 bg-[#111113] border border-[#242429] rounded-md text-white tabular-nums"
                          />
                        </label>
                        <label className="block sm:col-span-2 space-y-1 text-xs">
                          <span className="text-[#8B8B94]">Operator Notes</span>
                          <input
                            type="text"
                            maxLength={300}
                            value={draft.notes}
                            onChange={(e) =>
                              setProviderDrafts((prev) => ({
                                ...prev,
                                [cfg.id]: { ...draft, notes: e.target.value },
                              }))
                            }
                            className="w-full px-3 py-1.5 bg-[#111113] border border-[#242429] rounded-md text-white"
                          />
                        </label>
                        <div className="flex items-end">
                          <button
                            type="button"
                            disabled={busyKey === `prov-${cfg.id}`}
                            onClick={() =>
                              handleProviderPatch(
                                cfg.id,
                                { priority: Number(draft.priority), notes: draft.notes },
                                `Saved routing settings for ${cfg.displayName}.`,
                              )
                            }
                            className="w-full px-3 py-1.5 text-xs font-semibold bg-white text-[#050505] rounded-md hover:bg-[#E4E4E7] cursor-pointer"
                          >
                            Save Routing
                          </button>
                        </div>
                      </div>
                    </div>
                  );
                })}
              </div>
            </div>
          )}

          {/* ABUSE DESK */}
          {activeTab === 'abuse' && (
            <div className="space-y-6">
              <div>
                <h1 className="font-display text-2xl font-semibold text-white">Abuse Desk & Global Suppressions</h1>
                <p className="mt-1 text-sm text-[#A1A1AA]">
                  Monitor per-workspace bounce, complaint, and failure ratios and enforce platform-wide recipient blocks.
                </p>
              </div>

              <div className="bg-[#0B0B0C] border border-[#1D1D21] rounded-md overflow-x-auto">
                <table className="w-full text-left text-xs">
                  <thead>
                    <tr className="border-b border-[#1D1D21] text-[#8B8B94]">
                      <th className="px-4 py-3 font-medium">Workspace</th>
                      <th className="px-4 py-3 font-medium">Accepted / Delivered</th>
                      <th className="px-4 py-3 font-medium">Bounced</th>
                      <th className="px-4 py-3 font-medium">Complained</th>
                      <th className="px-4 py-3 font-medium">Failed</th>
                      <th className="px-4 py-3 font-medium">Bounce Rate</th>
                    </tr>
                  </thead>
                  <tbody className="divide-y divide-[#1D1D21]">
                    {workspaceRisk.map((r) => {
                      const denom = Math.max(1, r.total + r.bounced);
                      const rate = ((r.bounced / denom) * 100).toFixed(2);
                      return (
                        <tr key={r.workspaceId}>
                          <td className="px-4 py-3 font-medium text-white">{r.workspaceName}</td>
                          <td className="px-4 py-3 font-mono tabular-nums text-[#D4D4D8]">{r.total.toLocaleString()}</td>
                          <td className="px-4 py-3 font-mono tabular-nums text-amber-300">{r.bounced.toLocaleString()}</td>
                          <td className="px-4 py-3 font-mono tabular-nums text-red-300">{r.complained.toLocaleString()}</td>
                          <td className="px-4 py-3 font-mono tabular-nums text-[#A1A1AA]">{r.failed.toLocaleString()}</td>
                          <td className="px-4 py-3 font-mono tabular-nums text-white">{rate}%</td>
                        </tr>
                      );
                    })}
                    {!loading && workspaceRisk.length === 0 && (
                      <tr>
                        <td colSpan={6} className="px-4 py-8 text-center text-[#8B8B94]">No delivery risk signals yet.</td>
                      </tr>
                    )}
                  </tbody>
                </table>
              </div>

              <section className="p-5 bg-[#0B0B0C] border border-[#1D1D21] rounded-md space-y-4">
                <h2 className="text-sm font-semibold text-white">Add Global Suppression</h2>
                <form onSubmit={handleAddGlobalSuppression} className="flex flex-wrap gap-3">
                  <input
                    type="email"
                    required
                    value={suppEmail}
                    onChange={(e) => setSuppEmail(e.target.value)}
                    placeholder="recipient@domain.com"
                    className="flex-1 min-w-[220px] px-3 py-2 text-xs bg-[#111113] border border-[#242429] rounded-md text-white"
                  />
                  <select
                    value={suppReason}
                    onChange={(e) => setSuppReason(e.target.value)}
                    className="px-3 py-2 text-xs bg-[#111113] border border-[#242429] rounded-md text-white"
                  >
                    <option value="policy">policy</option>
                    <option value="abuse">abuse</option>
                    <option value="spam_trap">spam_trap</option>
                    <option value="hard_bounce">hard_bounce</option>
                    <option value="complaint">complaint</option>
                  </select>
                  <button
                    type="submit"
                    disabled={busyKey === 'global-supp'}
                    className="px-4 py-2 text-xs font-semibold bg-white text-[#050505] rounded-md hover:bg-[#E4E4E7] cursor-pointer"
                  >
                    Block Globally
                  </button>
                </form>

                <div className="divide-y divide-[#1D1D21]">
                  {globalSuppressions.map((s) => (
                    <div key={s.id} className="py-2.5 flex flex-wrap items-center justify-between gap-3 text-xs">
                      <span className="font-mono text-white">{s.email}</span>
                      <div className="flex items-center gap-4 text-[#8B8B94]">
                        <span>{s.reason}</span>
                        <span>{s.source}</span>
                        <span>{formatDateTime(s.createdAt)}</span>
                      </div>
                    </div>
                  ))}
                  {!loading && globalSuppressions.length === 0 && (
                    <p className="pt-2 text-xs text-[#8B8B94]">No global suppressions recorded.</p>
                  )}
                </div>
              </section>
            </div>
          )}

          {/* BILLING */}
          {activeTab === 'billing' && (
            <div className="space-y-6">
              <div>
                <h1 className="font-display text-2xl font-semibold text-white">Billing & Reconciliation</h1>
                <p className="mt-1 text-sm text-[#A1A1AA]">
                  Invoices and payments are only marked paid after verified server-side webhook reconciliation.
                </p>
              </div>

              <section className="space-y-3">
                <h2 className="text-sm font-semibold text-white">Invoices</h2>
                <div className="bg-[#0B0B0C] border border-[#1D1D21] rounded-md overflow-x-auto">
                  <table className="w-full text-left text-xs">
                    <thead>
                      <tr className="border-b border-[#1D1D21] text-[#8B8B94]">
                        <th className="px-4 py-3 font-medium">Plan</th>
                        <th className="px-4 py-3 font-medium">Provider</th>
                        <th className="px-4 py-3 font-medium">Reference</th>
                        <th className="px-4 py-3 font-medium">Amount</th>
                        <th className="px-4 py-3 font-medium">Status</th>
                        <th className="px-4 py-3 font-medium">Created</th>
                      </tr>
                    </thead>
                    <tbody className="divide-y divide-[#1D1D21]">
                      {invoices.map((inv) => (
                        <tr key={inv.id}>
                          <td className="px-4 py-3 uppercase font-mono text-white">{inv.planId}</td>
                          <td className="px-4 py-3 text-[#A1A1AA]">{inv.provider}</td>
                          <td className="px-4 py-3 font-mono text-[11px] text-[#8B8B94]">{inv.providerInvoiceId || inv.id.slice(0, 8)}</td>
                          <td className="px-4 py-3 font-mono tabular-nums text-white">{formatMinor(inv.amountMinor, inv.currency)}</td>
                          <td className="px-4 py-3"><StatusLabel status={inv.status} /></td>
                          <td className="px-4 py-3 text-[#8B8B94]">{formatDateTime(inv.createdAt)}</td>
                        </tr>
                      ))}
                      {!loading && invoices.length === 0 && (
                        <tr>
                          <td colSpan={6} className="px-4 py-6 text-center text-[#8B8B94]">No invoices yet.</td>
                        </tr>
                      )}
                    </tbody>
                  </table>
                </div>
              </section>

              <section className="space-y-3">
                <h2 className="text-sm font-semibold text-white">Payments</h2>
                <div className="bg-[#0B0B0C] border border-[#1D1D21] rounded-md overflow-x-auto">
                  <table className="w-full text-left text-xs">
                    <thead>
                      <tr className="border-b border-[#1D1D21] text-[#8B8B94]">
                        <th className="px-4 py-3 font-medium">Provider</th>
                        <th className="px-4 py-3 font-medium">Payment ID</th>
                        <th className="px-4 py-3 font-medium">Amount</th>
                        <th className="px-4 py-3 font-medium">Status</th>
                        <th className="px-4 py-3 font-medium">Verified At</th>
                      </tr>
                    </thead>
                    <tbody className="divide-y divide-[#1D1D21]">
                      {payments.map((p) => (
                        <tr key={p.id}>
                          <td className="px-4 py-3 text-[#A1A1AA]">{p.provider}</td>
                          <td className="px-4 py-3 font-mono text-[11px] text-[#8B8B94]">{p.providerPaymentId || '—'}</td>
                          <td className="px-4 py-3 font-mono tabular-nums text-white">{formatMinor(p.amountMinor, p.currency)}</td>
                          <td className="px-4 py-3"><StatusLabel status={p.status} /></td>
                          <td className="px-4 py-3 text-[#8B8B94]">{formatDateTime(p.verifiedAt)}</td>
                        </tr>
                      ))}
                      {!loading && payments.length === 0 && (
                        <tr>
                          <td colSpan={5} className="px-4 py-6 text-center text-[#8B8B94]">No payments recorded yet.</td>
                        </tr>
                      )}
                    </tbody>
                  </table>
                </div>
              </section>
            </div>
          )}

          {/* SUPPORT & INQUIRIES */}
          {activeTab === 'support' && (
            <div className="space-y-8">
              <div>
                <h1 className="font-display text-2xl font-semibold text-white">Support & Inquiries</h1>
                <p className="mt-1 text-sm text-[#A1A1AA]">
                  Respond to customer workspace tickets and triage public contact form submissions.
                </p>
              </div>

              <section className="space-y-3">
                <h2 className="text-sm font-semibold text-white">Support Tickets ({tickets.length})</h2>
                <div className="space-y-3">
                  {tickets.map((t) => (
                    <div key={t.id} className="p-4 bg-[#0B0B0C] border border-[#1D1D21] rounded-md space-y-3">
                      <div className="flex flex-wrap items-start justify-between gap-3">
                        <div>
                          <div className="text-sm font-medium text-white">{t.subject}</div>
                          <div className="text-xs text-[#8B8B94]">
                            {t.category} · priority {t.priority} · {formatDateTime(t.createdAt)}
                          </div>
                        </div>
                        <StatusLabel status={t.status} />
                      </div>
                      <p className="text-xs text-[#D4D4D8] whitespace-pre-wrap">{t.body}</p>
                      <div className="flex flex-wrap items-center gap-2 pt-2 border-t border-[#1D1D21]">
                        <input
                          type="text"
                          value={ticketNotes[t.id] ?? ''}
                          onChange={(e) => setTicketNotes((prev) => ({ ...prev, [t.id]: e.target.value }))}
                          placeholder="Internal / customer-visible operator note..."
                          className="flex-1 min-w-[220px] px-3 py-1.5 text-xs bg-[#111113] border border-[#242429] rounded-md text-white"
                        />
                        {(['open', 'in_progress', 'resolved', 'closed'] as const).map((st) => (
                          <button
                            key={st}
                            type="button"
                            disabled={busyKey === `ticket-${t.id}`}
                            onClick={() => handleTicketUpdate(t.id, st)}
                            className={`px-2.5 py-1.5 text-xs border rounded-md cursor-pointer ${
                              t.status === st
                                ? 'bg-white text-[#050505] border-white font-semibold'
                                : 'text-[#A1A1AA] border-[#242429] hover:text-white'
                            }`}
                          >
                            {st.replace('_', ' ')}
                          </button>
                        ))}
                      </div>
                    </div>
                  ))}
                  {!loading && tickets.length === 0 && (
                    <p className="text-xs text-[#8B8B94]">No support tickets yet.</p>
                  )}
                </div>
              </section>

              <section className="space-y-3">
                <h2 className="text-sm font-semibold text-white">Public Contact Inquiries ({inquiries.length})</h2>
                <div className="space-y-3">
                  {inquiries.map((inq) => (
                    <div key={inq.id} className="p-4 bg-[#0B0B0C] border border-[#1D1D21] rounded-md space-y-2">
                      <div className="flex flex-wrap items-start justify-between gap-3">
                        <div>
                          <div className="text-sm font-medium text-white">
                            {inq.name} <span className="font-mono text-xs text-[#8B8B94]">({inq.email})</span>
                          </div>
                          <div className="text-xs text-[#8B8B94]">
                            {inq.company ? `${inq.company} · ` : ''}{inq.topic} · {formatDateTime(inq.createdAt)}
                          </div>
                        </div>
                        <div className="flex items-center gap-2">
                          <StatusLabel status={inq.status} />
                          <select
                            value={inq.status}
                            disabled={busyKey === `inq-${inq.id}`}
                            onChange={(e) => handleInquiryUpdate(inq.id, e.target.value)}
                            aria-label={`Status for inquiry from ${inq.email}`}
                            className="px-2 py-1 text-xs bg-[#111113] border border-[#242429] rounded-md text-white"
                          >
                            <option value="new">new</option>
                            <option value="reviewed">reviewed</option>
                            <option value="replied">replied</option>
                            <option value="archived">archived</option>
                          </select>
                        </div>
                      </div>
                      <p className="text-xs text-[#D4D4D8] whitespace-pre-wrap">{inq.message}</p>
                    </div>
                  ))}
                  {!loading && inquiries.length === 0 && (
                    <p className="text-xs text-[#8B8B94]">No public contact inquiries yet.</p>
                  )}
                </div>
              </section>
            </div>
          )}

          {/* INCIDENTS */}
          {activeTab === 'incidents' && (
            <div className="space-y-6">
              <div>
                <h1 className="font-display text-2xl font-semibold text-white">Status Incidents</h1>
                <p className="mt-1 text-sm text-[#A1A1AA]">
                  Published incidents appear directly on the public <span className="font-mono text-[#D4D4D8]">/status</span> page.
                </p>
              </div>

              <form onSubmit={handleCreateIncident} className="p-5 bg-[#0B0B0C] border border-[#1D1D21] rounded-md space-y-4">
                <h2 className="text-sm font-semibold text-white">Publish Incident</h2>
                <div className="grid grid-cols-1 sm:grid-cols-2 lg:grid-cols-4 gap-3">
                  <input
                    type="text"
                    required
                    value={incTitle}
                    onChange={(e) => setIncTitle(e.target.value)}
                    placeholder="Incident title"
                    className="sm:col-span-2 px-3 py-2 text-xs bg-[#111113] border border-[#242429] rounded-md text-white"
                  />
                  <input
                    type="text"
                    required
                    value={incComponent}
                    onChange={(e) => setIncComponent(e.target.value)}
                    placeholder="Component (e.g., Email API)"
                    className="px-3 py-2 text-xs bg-[#111113] border border-[#242429] rounded-md text-white"
                  />
                  <select
                    value={incSeverity}
                    onChange={(e) => setIncSeverity(e.target.value)}
                    className="px-3 py-2 text-xs bg-[#111113] border border-[#242429] rounded-md text-white"
                  >
                    <option value="degraded">degraded</option>
                    <option value="partial_outage">partial_outage</option>
                    <option value="major_outage">major_outage</option>
                    <option value="maintenance">maintenance</option>
                  </select>
                </div>
                <textarea
                  required
                  rows={3}
                  value={incMessage}
                  onChange={(e) => setIncMessage(e.target.value)}
                  placeholder="Describe verified impact, affected scope, and next update time."
                  className="w-full px-3 py-2 text-xs bg-[#111113] border border-[#242429] rounded-md text-white"
                />
                <div className="flex items-center gap-3">
                  <select
                    value={incStatus}
                    onChange={(e) => setIncStatus(e.target.value)}
                    className="px-3 py-2 text-xs bg-[#111113] border border-[#242429] rounded-md text-white"
                  >
                    <option value="investigating">investigating</option>
                    <option value="identified">identified</option>
                    <option value="monitoring">monitoring</option>
                    <option value="resolved">resolved</option>
                  </select>
                  <button
                    type="submit"
                    disabled={busyKey === 'inc-create'}
                    className="px-4 py-2 text-xs font-semibold bg-white text-[#050505] rounded-md hover:bg-[#E4E4E7] cursor-pointer"
                  >
                    Publish Incident
                  </button>
                </div>
              </form>

              <div className="space-y-3">
                {incidents.map((inc) => (
                  <div key={inc.id} className="p-4 bg-[#0B0B0C] border border-[#1D1D21] rounded-md space-y-2">
                    <div className="flex flex-wrap items-center justify-between gap-3">
                      <div>
                        <div className="text-sm font-medium text-white">{inc.title}</div>
                        <div className="text-xs text-[#8B8B94]">
                          {inc.component} · {inc.severity} · {formatDateTime(inc.createdAt)}
                        </div>
                      </div>
                      <div className="flex items-center gap-2">
                        <StatusLabel status={inc.status} />
                        <select
                          value={inc.status}
                          disabled={busyKey === `inc-${inc.id}`}
                          onChange={(e) => handleIncidentStatus(inc.id, e.target.value)}
                          aria-label={`Status for incident ${inc.title}`}
                          className="px-2 py-1 text-xs bg-[#111113] border border-[#242429] rounded-md text-white"
                        >
                          <option value="investigating">investigating</option>
                          <option value="identified">identified</option>
                          <option value="monitoring">monitoring</option>
                          <option value="resolved">resolved</option>
                        </select>
                      </div>
                    </div>
                    <p className="text-xs text-[#D4D4D8] whitespace-pre-wrap">{inc.message}</p>
                  </div>
                ))}
                {!loading && incidents.length === 0 && (
                  <p className="text-xs text-[#8B8B94]">No incidents published.</p>
                )}
              </div>
            </div>
          )}

          {/* BACKUPS & RESTORE DRILLS */}
          {activeTab === 'backups' && (
            <div className="space-y-6">
              <div className="flex flex-wrap items-center justify-between gap-4">
                <div>
                  <h1 className="font-display text-2xl font-semibold text-white">Backup Engine & Restore Drills</h1>
                  <p className="mt-1 text-sm text-[#A1A1AA]">
                    AES-256-GCM encrypted logical snapshots across 20 canonical tables with SHA-256 checksums and timed restore drills.
                  </p>
                </div>
                <button
                  type="button"
                  onClick={handleCreateBackup}
                  disabled={busyKey === 'backup-create'}
                  className="inline-flex items-center gap-2 px-4 py-2 text-xs font-semibold bg-white text-[#050505] rounded-md hover:bg-[#E4E4E7] cursor-pointer disabled:opacity-50"
                >
                  <HardDrive className="w-3.5 h-3.5" />
                  <span>{busyKey === 'backup-create' ? 'Creating...' : 'Create Encrypted Snapshot'}</span>
                </button>
              </div>

              <div className="space-y-3">
                {backups.map((b) => {
                  const totalRows = Object.values(b.tableCounts || {}).reduce((acc, n) => acc + Number(n), 0);
                  const expanded = expandedBackupId === b.id;
                  return (
                    <div key={b.id} className="p-4 bg-[#0B0B0C] border border-[#1D1D21] rounded-md space-y-3">
                      <div className="flex flex-wrap items-start justify-between gap-4">
                        <div className="space-y-1">
                          <div className="flex flex-wrap items-center gap-3">
                            <span className="font-mono text-xs text-white">{b.storageFile || b.id}</span>
                            <StatusLabel status={b.status} />
                            <span className="text-[11px] font-mono text-[#8B8B94]">
                              {b.keyMode === 'configured_env' ? 'Env Key' : 'Ephemeral Session Key'}
                            </span>
                          </div>
                          <div className="text-xs text-[#8B8B94] tabular-nums">
                            {formatBytes(b.sizeBytes)} · {totalRows.toLocaleString()} rows across{' '}
                            {Object.keys(b.tableCounts || {}).length} tables · created {formatDateTime(b.createdAt)}
                            {b.rtoMs !== null ? ` · RTO ${b.rtoMs} ms` : ''}
                          </div>
                          <div className="flex items-center gap-2 pt-1">
                            <span className="font-mono text-[11px] text-[#71717A] truncate max-w-md">
                              SHA-256: {b.checksumSha256}
                            </span>
                            <CopyButton value={b.checksumSha256} label="Hash" />
                          </div>
                        </div>

                        <div className="flex items-center gap-2">
                          <button
                            type="button"
                            onClick={() => setExpandedBackupId(expanded ? null : b.id)}
                            className="px-3 py-1.5 text-xs text-[#D4D4D8] border border-[#242429] hover:border-[#3F3F46] rounded-md cursor-pointer"
                          >
                            {expanded ? 'Hide Tables' : 'Table Counts'}
                          </button>
                          <button
                            type="button"
                            disabled={busyKey === `drill-${b.id}`}
                            onClick={() => handleRestoreDrill(b.id)}
                            className="px-3 py-1.5 text-xs font-semibold bg-white text-[#050505] rounded-md hover:bg-[#E4E4E7] cursor-pointer disabled:opacity-50"
                          >
                            {busyKey === `drill-${b.id}` ? 'Verifying...' : 'Run Restore Drill'}
                          </button>
                        </div>
                      </div>

                      {b.rpoNote && <p className="text-xs text-[#A1A1AA]">{b.rpoNote}</p>}

                      {expanded && (
                        <div className="pt-3 border-t border-[#1D1D21] grid grid-cols-2 sm:grid-cols-4 lg:grid-cols-5 gap-2">
                          {Object.entries(b.tableCounts || {}).map(([table, cnt]) => (
                            <div key={table} className="px-2.5 py-1.5 bg-[#111113] border border-[#1D1D21] rounded-sm flex items-center justify-between text-[11px]">
                              <span className="font-mono text-[#A1A1AA] truncate mr-2">{table}</span>
                              <span className="font-mono text-white tabular-nums">{cnt}</span>
                            </div>
                          ))}
                        </div>
                      )}
                    </div>
                  );
                })}
                {!loading && backups.length === 0 && (
                  <div className="p-8 bg-[#0B0B0C] border border-[#1D1D21] rounded-md text-center text-xs text-[#8B8B94]">
                    No encrypted snapshots created yet. Create one above, then run a restore drill to verify integrity.
                  </div>
                )}
              </div>
            </div>
          )}

          {/* AUDIT LOGS */}
          {activeTab === 'audit' && (
            <div className="space-y-6">
              <div>
                <h1 className="font-display text-2xl font-semibold text-white">Global Audit Log</h1>
                <p className="mt-1 text-sm text-[#A1A1AA]">
                  Immutable trail of latest 150 platform and workspace events.
                </p>
              </div>

              <div className="bg-[#0B0B0C] border border-[#1D1D21] rounded-md overflow-x-auto">
                <table className="w-full text-left text-xs">
                  <thead>
                    <tr className="border-b border-[#1D1D21] text-[#8B8B94]">
                      <th className="px-4 py-3 font-medium">Time</th>
                      <th className="px-4 py-3 font-medium">Actor</th>
                      <th className="px-4 py-3 font-medium">Action</th>
                      <th className="px-4 py-3 font-medium">Resource</th>
                      <th className="px-4 py-3 font-medium">Reason</th>
                    </tr>
                  </thead>
                  <tbody className="divide-y divide-[#1D1D21]">
                    {auditLogs.map((l) => (
                      <tr key={l.id}>
                        <td className="px-4 py-3 text-[#8B8B94] whitespace-nowrap">{formatDateTime(l.createdAt)}</td>
                        <td className="px-4 py-3">
                          <div className="text-white">{l.actorEmail || l.actorType}</div>
                          <div className="text-[11px] text-[#71717A]">{l.actorType}</div>
                        </td>
                        <td className="px-4 py-3 font-mono text-[#D4D4D8] whitespace-nowrap">{l.action}</td>
                        <td className="px-4 py-3 font-mono text-[11px] text-[#A1A1AA]">
                          {l.resource}{l.resourceId ? `:${l.resourceId.slice(0, 12)}` : ''}
                        </td>
                        <td className="px-4 py-3 text-[#A1A1AA] max-w-sm truncate" title={l.reason || ''}>
                          {l.reason || '—'}
                        </td>
                      </tr>
                    ))}
                    {!loading && auditLogs.length === 0 && (
                      <tr>
                        <td colSpan={5} className="px-4 py-8 text-center text-[#8B8B94]">No audit log entries yet.</td>
                      </tr>
                    )}
                  </tbody>
                </table>
              </div>
            </div>
          )}
          {/* ARCHITECTURE & QUOTAS */}
          {activeTab === 'architecture' && <ArchitectureTab />}
        </main>
      </div>
    </div>
  );
}
