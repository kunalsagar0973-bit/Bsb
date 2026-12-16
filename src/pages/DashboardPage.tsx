import React, { useState } from 'react';
import {
  Activity,
  BarChart3,
  CreditCard,
  FileCode2,
  GitBranch,
  Globe,
  Inbox,
  KeyRound,
  LayoutDashboard,
  LogOut,
  Mail,
  Menu,
  Megaphone,
  Server,
  Settings,
  Shield,
  ShieldBan,
  Users,
  X,
} from 'lucide-react';
import { useApp } from '../context/AppContext';
import { resendEmailVerification } from '../lib/auth-client';
import { mapFirebaseAuthError } from '../shared/auth-validation';
import { BrandLockup } from '../components/BrandMark';
import {
  ApiKeysTab,
  DomainsTab,
  EmailsTab,
  OverviewTab,
  SmtpTab,
} from '../components/dashboard/DashboardCoreTabs';
import {
  AutomationsTab,
  CampaignsTab,
  ContactsTab,
  InboundTab,
  TemplatesTab,
} from '../components/dashboard/DashboardGrowthTabs';
import {
  AnalyticsTab,
  BillingTab,
  SettingsTab,
  SuppressionsTab,
  TeamTab,
  WebhooksLogsTab,
} from '../components/dashboard/DashboardOpsTabs';

const SIDEBAR_ITEMS = [
  { id: 'overview', label: 'Overview', icon: LayoutDashboard },
  { id: 'emails', label: 'Emails', icon: Mail },
  { id: 'domains', label: 'Domains', icon: Globe },
  { id: 'api-keys', label: 'API Keys', icon: KeyRound },
  { id: 'smtp', label: 'SMTP Relay', icon: Server },
  { id: 'templates', label: 'Templates', icon: FileCode2 },
  { id: 'campaigns', label: 'Campaigns', icon: Megaphone },
  { id: 'automations', label: 'Automations', icon: GitBranch },
  { id: 'inbound', label: 'Inbound', icon: Inbox },
  { id: 'contacts', label: 'Contacts', icon: Users },
  { id: 'suppressions', label: 'Suppressions', icon: ShieldBan },
  { id: 'analytics', label: 'Analytics', icon: BarChart3 },
  { id: 'webhooks', label: 'Logs & Webhooks', icon: Activity },
  { id: 'billing', label: 'Billing', icon: CreditCard },
  { id: 'team', label: 'Team', icon: Users },
  { id: 'settings', label: 'Settings', icon: Settings },
] as const;

export function DashboardPage() {
  const {
    search,
    navigate,
    firebaseUser,
    profile,
    workspaces,
    activeWorkspace,
    setActiveWorkspaceId,
    environment,
    setEnvironment,
    profileLoading,
    profileError,
    refreshMe,
    signOutUser,
  } = useApp();

  const urlTab = new URLSearchParams(search).get('tab') || 'overview';
  const activeTab = SIDEBAR_ITEMS.some((i) => i.id === urlTab) ? urlTab : 'overview';
  const [sidebarOpen, setSidebarOpen] = useState(false);
  const [verifyDismissed, setVerifyDismissed] = useState(false);
  const [verifySending, setVerifySending] = useState(false);
  const [verifyNotice, setVerifyNotice] = useState<string | null>(null);
  const [verifyError, setVerifyError] = useState<string | null>(null);

  const isUnverifiedPasswordUser =
    Boolean(firebaseUser) &&
    !firebaseUser!.emailVerified &&
    firebaseUser!.authBackend !== 'local' &&
    firebaseUser!.providerData.some((p) => p.providerId === 'password');

  const handleResendVerification = async () => {
    setVerifySending(true);
    setVerifyNotice(null);
    setVerifyError(null);
    try {
      await resendEmailVerification();
      setVerifyNotice(`Verification email sent to ${firebaseUser?.email}. Check your inbox and reload once confirmed.`);
    } catch (err) {
      setVerifyError(mapFirebaseAuthError(err).message);
    } finally {
      setVerifySending(false);
    }
  };

  const selectTab = (id: string) => {
    setSidebarOpen(false);
    navigate(id === 'overview' ? '/dashboard' : `/dashboard?tab=${id}`);
  };

  if (profileLoading && !profile) {
    return (
      <div className="min-h-screen bg-[#050505] text-[#A1A1AA] flex items-center justify-center text-sm">
        Loading workspace...
      </div>
    );
  }

  if (profileError && !profile) {
    return (
      <div className="min-h-screen bg-[#050505] text-[#FAFAFA] flex flex-col items-center justify-center gap-4 px-6">
        <p className="text-sm text-red-300">{profileError}</p>
        <div className="flex gap-3">
          <button type="button" onClick={() => void refreshMe()} className="px-4 py-2 text-xs font-semibold bg-white text-[#050505] rounded-md cursor-pointer">
            Retry
          </button>
          <button type="button" onClick={() => void signOutUser()} className="px-4 py-2 text-xs text-[#D4D4D8] border border-[#2A2A30] rounded-md cursor-pointer">
            Sign out
          </button>
        </div>
      </div>
    );
  }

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
        <button type="button" onClick={() => setSidebarOpen(false)} className="lg:hidden p-1 text-[#A1A1AA] hover:text-white cursor-pointer" aria-label="Close sidebar">
          <X className="w-4 h-4" />
        </button>
      </div>

      <div className="p-3 border-b border-[#1D1D21]">
        <label htmlFor="ws-switch" className="sr-only">Active workspace</label>
        <select
          id="ws-switch"
          value={activeWorkspace?.id || ''}
          onChange={(e) => setActiveWorkspaceId(e.target.value)}
          className="w-full px-2.5 py-2 text-xs font-medium bg-[#111113] border border-[#242429] rounded-md text-white truncate"
        >
          {workspaces.map((w) => (
            <option key={w.id} value={w.id}>
              {w.name} ({w.role})
            </option>
          ))}
        </select>
      </div>

      <nav className="flex-1 overflow-y-auto p-2 space-y-0.5" aria-label="Dashboard">
        {SIDEBAR_ITEMS.map((item) => {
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
        {profile?.isPlatformAdmin && (
          <button
            type="button"
            onClick={() => navigate('/admin')}
            className="w-full flex items-center gap-2.5 px-3 py-2 text-xs font-medium text-amber-300 hover:bg-[#141417] rounded-md cursor-pointer"
          >
            <Shield className="w-3.5 h-3.5 shrink-0" />
            <span>Admin Panel</span>
          </button>
        )}
        <button
          type="button"
          onClick={() => void signOutUser()}
          className="w-full flex items-center gap-2.5 px-3 py-2 text-xs text-[#A1A1AA] hover:text-white hover:bg-[#141417] rounded-md cursor-pointer"
        >
          <LogOut className="w-3.5 h-3.5 shrink-0" />
          <span className="truncate">Sign out</span>
        </button>
      </div>
    </div>
  );

  return (
    <div className="min-h-screen bg-[#050505] text-[#FAFAFA] flex">
      {/* Desktop sidebar */}
      <aside className="hidden lg:block w-60 shrink-0 sticky top-0 h-screen">{sidebarContent}</aside>

      {/* Mobile sidebar overlay */}
      {sidebarOpen && (
        <div className="fixed inset-0 z-50 lg:hidden flex">
          <div className="w-64 h-full">{sidebarContent}</div>
          <div className="flex-1 bg-black/70" onClick={() => setSidebarOpen(false)} />
        </div>
      )}

      <div className="flex-1 min-w-0 flex flex-col">
        <header className="sticky top-0 z-30 h-14 px-4 lg:px-8 bg-[#050505]/95 backdrop-blur-sm border-b border-[#1D1D21] flex items-center justify-between gap-4">
          <div className="flex items-center gap-3 min-w-0">
            <button type="button" onClick={() => setSidebarOpen(true)} className="lg:hidden p-1.5 text-[#D4D4D8] hover:text-white cursor-pointer" aria-label="Open sidebar">
              <Menu className="w-5 h-5" />
            </button>
            <span className="text-xs text-[#8B8B94] truncate">
              {activeWorkspace?.name} <span className="mx-1.5 text-[#3F3F46]">/</span>{' '}
              <span className="text-white">{SIDEBAR_ITEMS.find((i) => i.id === activeTab)?.label}</span>
            </span>
          </div>

          <div className="flex items-center gap-2.5 sm:gap-3 shrink-0">
            <div className="flex items-center p-0.5 bg-[#111113] border border-[#242429] rounded-md" role="group" aria-label="Environment">
              <button
                type="button"
                onClick={() => setEnvironment('test')}
                className={`px-2.5 py-1 text-[11px] font-medium rounded-sm cursor-pointer whitespace-nowrap ${
                  environment === 'test' ? 'bg-white text-[#050505]' : 'text-[#A1A1AA] hover:text-white'
                }`}
              >
                Test
              </button>
              <button
                type="button"
                onClick={() => setEnvironment('live')}
                className={`px-2.5 py-1 text-[11px] font-medium rounded-sm cursor-pointer whitespace-nowrap ${
                  environment === 'live' ? 'bg-white text-[#050505]' : 'text-[#A1A1AA] hover:text-white'
                }`}
              >
                Live
              </button>
            </div>
            <span className="hidden sm:inline text-xs text-[#A1A1AA] truncate max-w-[180px]">{profile?.email}</span>
          </div>
        </header>

        <main className="flex-1 p-4 lg:p-8 max-w-[1280px] w-full mx-auto">
          {isUnverifiedPasswordUser && !verifyDismissed && (
            <div className="mb-6 p-4 bg-amber-950/20 border border-amber-800/50 rounded-md flex flex-col sm:flex-row sm:items-center justify-between gap-3 text-xs">
              <div className="space-y-1 min-w-0">
                <p className="font-medium text-amber-200">
                  Verify your email address ({firebaseUser?.email}) to secure account recovery.
                </p>
                {verifyNotice && <p className="text-emerald-300">{verifyNotice}</p>}
                {verifyError && <p className="text-red-300">{verifyError}</p>}
              </div>
              <div className="flex items-center gap-2.5 shrink-0">
                <button
                  type="button"
                  disabled={verifySending}
                  onClick={() => void handleResendVerification()}
                  className="px-3 py-1.5 font-medium text-[#050505] bg-amber-200 hover:bg-amber-100 disabled:opacity-60 rounded-md whitespace-nowrap cursor-pointer"
                >
                  {verifySending ? 'Sending...' : 'Resend verification email'}
                </button>
                <button
                  type="button"
                  onClick={() => setVerifyDismissed(true)}
                  className="p-1 text-[#A1A1AA] hover:text-white cursor-pointer"
                  aria-label="Dismiss verification notice"
                >
                  <X className="w-3.5 h-3.5" />
                </button>
              </div>
            </div>
          )}
          {activeTab === 'overview' && <OverviewTab onJump={selectTab} />}
          {activeTab === 'emails' && <EmailsTab />}
          {activeTab === 'domains' && <DomainsTab />}
          {activeTab === 'api-keys' && <ApiKeysTab />}
          {activeTab === 'smtp' && <SmtpTab />}
          {activeTab === 'templates' && <TemplatesTab />}
          {activeTab === 'campaigns' && <CampaignsTab />}
          {activeTab === 'automations' && <AutomationsTab />}
          {activeTab === 'inbound' && <InboundTab />}
          {activeTab === 'contacts' && <ContactsTab />}
          {activeTab === 'suppressions' && <SuppressionsTab />}
          {activeTab === 'analytics' && <AnalyticsTab />}
          {activeTab === 'webhooks' && <WebhooksLogsTab />}
          {activeTab === 'billing' && <BillingTab />}
          {activeTab === 'team' && <TeamTab />}
          {activeTab === 'settings' && <SettingsTab />}
        </main>
      </div>
    </div>
  );
}
