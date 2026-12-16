import React, { useCallback, useEffect, useRef, useState } from 'react';
import {
  ArrowRight,
  ArrowUpRight,
  Check,
  ChevronDown,
  ChevronUp,
  Database,
  Eye,
  Globe2,
  Info,
  KeyRound,
  Lock,
  RefreshCw,
  Server,
  ShieldCheck,
  Webhook,
} from 'lucide-react';
import { useApp } from '../context/AppContext';
import {
  ADDITIONAL_SERVICES,
  CORE_SERVICES,
  CURRENCY_MARKETS,
  DEVELOPER_LANGUAGES,
  INTEGRATIONS,
  PLANS,
  type IntegrationItem,
} from '../shared/catalog';
import { getPreviewStats } from '../shared/preview-data';
import { fetchJsonWithTimeout } from '../lib/http';
import { StatusLabel } from '../components/BrandMark';
import { HeroPipelineVisual } from '../components/HeroPipelineVisual';
import { NetworkGlobe } from '../components/NetworkGlobe';
import { GlobalTrafficDashboard } from '../components/GlobalTrafficDashboard';
import { CodeWindow, type CodeLanguage } from '../components/CodeWindow';
import { AnimatedCodeEditor } from '../components/AnimatedCodeEditor';
import { IntegrationMark } from '../components/IntegrationMark';
import {
  ACCENT_TEXT_MAP,
  SpotlightCard,
  type SpotlightAccent,
} from '../components/SpotlightCard';

interface PublicStats {
  source: string;
  databaseConnected?: boolean;
  users: number;
  workspaces: number;
  verifiedDomains: number;
  totalMessages: number;
  byState: Record<string, number>;
}

const EXTRA_SNIPPETS: Record<string, { code: string; lang: CodeLanguage; file: string }> = {
  curl: {
    lang: 'bash',
    file: 'send-email.sh',
    code: `curl -i --max-time 10 -X POST "\${VARKYRO_BASE_URL:-https://your-varkyro-host}/v1/emails" \\
  -H "Authorization: Bearer \${VARKYRO_API_KEY}" \\
  -H "Idempotency-Key: order-94821-receipt" \\
  -H "Content-Type: application/json" \\
  -d '{
    "from": "VARKYRO <noreply@yourdomain.com>",
    "to": ["customer@example.com"],
    "subject": "Order #94821 confirmed",
    "html": "<p>Your receipt is ready.</p>"
  }'`,
  },
  rust: {
    lang: 'generic',
    file: 'main.rs',
    code: `let res = client
    .post(format!("{}/v1/emails", std::env::var("VARKYRO_BASE_URL")?))
    .timeout(std::time::Duration::from_secs(10))
    .bearer_auth(std::env::var("VARKYRO_API_KEY")?)
    .header("Idempotency-Key", "order-94821-receipt")
    .json(&serde_json::json!({
        "from": "noreply@yourdomain.com",
        "to": ["customer@example.com"],
        "subject": "Order confirmed",
        "text": "Your receipt is ready."
    }))
    .send()
    .await?;`,
  },
  dotnet: {
    lang: 'generic',
    file: 'Program.cs',
    code: `client.Timeout = TimeSpan.FromSeconds(10);
client.DefaultRequestHeaders.Authorization =
    new AuthenticationHeaderValue("Bearer", Environment.GetEnvironmentVariable("VARKYRO_API_KEY"));
client.DefaultRequestHeaders.Add("Idempotency-Key", "order-94821-receipt");
var res = await client.PostAsJsonAsync(baseUrl + "/v1/emails", new {
    from = "noreply@yourdomain.com",
    to = new[] { "customer@example.com" },
    subject = "Order confirmed",
    text = "Your receipt is ready."
});`,
  },
  smtp: {
    lang: 'bash',
    file: 'smtp-relay.env',
    code: `# SMTP relay configuration (TLS / STARTTLS required)
SMTP_HOST=smtp.mail.varkyro.com   # or your configured upstream SMTP_HOST
SMTP_PORT=587                     # 587 STARTTLS · 465 Implicit TLS
SMTP_USER=vrk_smtp_live_...       # created in Dashboard -> SMTP Relay
SMTP_PASS=<revealed_once>         # scrypt-hashed at rest

# Note: Live outbound SMTP requires configuring upstream SMTP_HOST,
# SMTP_PORT, SMTP_USER, and SMTP_PASS on the VARKYRO server.`,
  },
};

const RESPONSE_PREVIEW = `{
  "id": "8f2e4c90-7b1a-4d3e-9a0b-51c2d8e4f901",
  "status": "queued",
  "environment": "test",
  "recipientCount": 1,
  "suppressedRecipients": [],
  "idempotentReplay": false,
  "requestId": "3a91c0f7-8e4b-4c21-9b12-0c5a77d812ef"
}`;

const HERO_PILLARS: Array<{
  title: string;
  detail: string;
  accent: Exclude<SpotlightAccent, 'multi'>;
  Icon: React.ComponentType<{ className?: string }>;
}> = [
  {
    title: 'REST & SMTP',
    detail: 'Versioned HTTP API and TLS relay credentials',
    accent: 'cyan',
    Icon: Server,
  },
  {
    title: 'Live DNS Checks',
    detail: 'SPF, DKIM, DMARC, and MX via public DNS & DoH',
    accent: 'blue',
    Icon: Globe2,
  },
  {
    title: 'Durable Queue',
    detail: 'PostgreSQL outbox with leased retries',
    accent: 'purple',
    Icon: Database,
  },
  {
    title: 'Signed Webhooks',
    detail: 'HMAC-SHA256 verification and replay guards',
    accent: 'emerald',
    Icon: Webhook,
  },
];

const GLOBE_REGIONS = ['ap-south-1', 'me-central-1', 'eu-central-1', 'us-east-1', 'ap-northeast-1'];

const CORE_ACCENTS: Array<Exclude<SpotlightAccent, 'multi'>> = [
  'cyan',
  'blue',
  'purple',
  'emerald',
  'cyan',
  'blue',
  'purple',
  'emerald',
  'cyan',
];

const ADDITIONAL_ACCENTS: Array<Exclude<SpotlightAccent, 'multi'>> = [
  'blue',
  'cyan',
  'purple',
  'emerald',
  'blue',
  'cyan',
  'purple',
  'emerald',
  'blue',
  'cyan',
  'purple',
  'emerald',
  'blue',
  'cyan',
  'purple',
];

const PLAN_ACCENTS: Array<Exclude<SpotlightAccent, 'multi'>> = [
  'cyan',
  'blue',
  'purple',
  'emerald',
  'cyan',
  'blue',
];

// Split all 50 integrations cleanly across 3 continuous opposing marquee rows (17 + 17 + 16 = 50)
const MARQUEE_ROW_1 = INTEGRATIONS.slice(0, 17);
const MARQUEE_ROW_2 = INTEGRATIONS.slice(17, 34);
const MARQUEE_ROW_3 = INTEGRATIONS.slice(34, 50);

// Primary 6 languages (Node.js, Python, PHP, Go, Java, Ruby) live inside AnimatedCodeEditor
const PRIMARY_EDITOR_IDS = new Set(['nodejs', 'python', 'php', 'go', 'java', 'ruby']);
const SECONDARY_LANGUAGES = DEVELOPER_LANGUAGES.filter((l) => !PRIMARY_EDITOR_IDS.has(l.id));

function MarqueeCard({
  item,
  accent,
  onSelect,
}: {
  item: IntegrationItem;
  accent: Exclude<SpotlightAccent, 'multi'>;
  onSelect: (slug: string) => void;
}) {
  return (
    <SpotlightCard
      as="button"
      accent={accent}
      onClick={() => onSelect(item.slug)}
      className="group w-[224px] sm:w-[248px] shrink-0 mx-1.5 text-left p-4 bg-[#09090D] border border-[#1E1E26] hover:bg-[#0E0E14] rounded-xl flex flex-col justify-between gap-3.5 cursor-pointer"
    >
      <div className="flex items-center gap-3 min-w-0">
        <IntegrationMark slug={item.slug} name={item.name} category={item.category} compact />
        <div className="min-w-0 flex-1">
          <div className="text-sm font-medium text-white truncate">{item.name}</div>
          <div className="text-[11px] text-[#7D7D8B] truncate">{item.category}</div>
        </div>
        <ArrowUpRight className="w-3.5 h-3.5 text-[#52525E] group-hover:text-white transition-colors shrink-0" />
      </div>
      <div className="pt-2.5 border-t border-[#17171E] flex items-center justify-between gap-2">
        <StatusLabel status={item.status} className="text-[11px]" />
      </div>
    </SpotlightCard>
  );
}

export function HomePage() {
  const { navigate, firebaseUser } = useApp();
  const [stats, setStats] = useState<PublicStats | null>(null);
  const [statsLoading, setStatsLoading] = useState(true);
  const [statsUnavailable, setStatsUnavailable] = useState(false);
  const [statsPreview, setStatsPreview] = useState(false);
  const [extraLang, setExtraLang] = useState<string>('curl');
  const [demoMode, setDemoMode] = useState<'curl' | 'smtp'>('curl');
  const [currency, setCurrency] = useState<string>('INR');
  const [showAllGrid, setShowAllGrid] = useState(false);
  const [activeRouteId, setActiveRouteId] = useState<string | null>(null);
  const statsControllerRef = useRef<AbortController | null>(null);

  const loadStats = useCallback(async () => {
    statsControllerRef.current?.abort();
    const controller = new AbortController();
    statsControllerRef.current = controller;
    setStatsLoading(true);

    const res = await fetchJsonWithTimeout<PublicStats>('/api/public/stats', { signal: controller.signal }, 8_000);
    if (controller.signal.aborted) return;

    const isLive =
      res.ok &&
      res.data !== null &&
      res.data.source !== 'unavailable' &&
      res.data.databaseConnected !== false &&
      typeof res.data.totalMessages === 'number';

    if (isLive && res.data) {
      setStats(res.data);
      setStatsUnavailable(false);
    } else {
      setStats(null);
      setStatsUnavailable(true);
    }
    setStatsLoading(false);
  }, []);

  useEffect(() => {
    void loadStats();
    return () => statsControllerRef.current?.abort();
  }, [loadStats]);

  const isStatsPreview = !statsLoading && (statsUnavailable || statsPreview);
  const displayStats: PublicStats | null = isStatsPreview ? getPreviewStats() : stats;
  const isStatsEmptyConnected = !statsLoading && !statsUnavailable && (stats?.totalMessages ?? 0) === 0;
  const providerAcceptedCount = displayStats?.byState?.['provider_accepted'] ?? 0;
  const deliveredCount = displayStats?.byState?.['delivered'] ?? 0;
  const bouncedFailedCount =
    (displayStats?.byState?.['bounced'] ?? 0) + (displayStats?.byState?.['failed'] ?? 0);

  const openIntegration = (slug: string) => navigate(`/integrations/${slug}`);
  const activeExtraSnippet = EXTRA_SNIPPETS[extraLang] ?? EXTRA_SNIPPETS['curl']!;
  const activeExtraMeta = SECONDARY_LANGUAGES.find((l) => l.id === extraLang) ?? SECONDARY_LANGUAGES[0]!;

  return (
    <div className="overflow-x-clip">
      {/* 2. Hero */}
      <section className="relative border-b border-[#1A1A22] bg-[#050507] overflow-hidden">
        <div className="pointer-events-none absolute inset-0 architectural-grid-fade" aria-hidden="true" />
        <div className="pointer-events-none absolute inset-0 designer-box-field" aria-hidden="true" />
        <div className="pointer-events-none absolute inset-0 bg-hero-mesh" aria-hidden="true" />
        <div className="relative z-10 max-w-[1200px] mx-auto px-4 sm:px-6 pt-12 pb-14 md:pt-16 md:pb-18 lg:pt-16 lg:pb-20">
          <div className="grid lg:grid-cols-12 gap-10 lg:gap-12 items-center">
            <div className="lg:col-span-6 space-y-6 min-w-0">
              <h1 className="font-display font-bold text-[#FAFAFA] leading-[1.03] tracking-[-0.036em] text-[clamp(2.45rem,4.9vw,4.35rem)]">
                Email Infrastructure.{' '}
                <span className="bg-gradient-to-r from-white via-cyan-100 to-blue-200 bg-clip-text text-transparent">
                  Built for the World.
                </span>
              </h1>
              <p className="text-base md:text-[17px] text-[#A4A4B2] max-w-xl leading-[1.68]">
                Send transactional email, manage SMTP relay credentials, verify SPF/DKIM/DMARC against live DNS, run consent-enforced broadcasts, and inspect every delivery event in one durable PostgreSQL-backed platform.
              </p>
              <div className="flex flex-wrap items-center gap-3.5 pt-1">
                <button
                  type="button"
                  onClick={() => navigate(firebaseUser ? '/dashboard' : '/signup')}
                  className="btn-primary-glow inline-flex items-center justify-center gap-2 px-6 py-3 min-h-[46px] text-sm font-semibold bg-white text-[#050505] rounded-lg hover:bg-[#F1F1F5] whitespace-nowrap shrink-0 cursor-pointer"
                >
                  <span>{firebaseUser ? 'Open Console' : 'Start Free'}</span>
                  <ArrowRight className="w-4 h-4" />
                </button>
                <button
                  type="button"
                  onClick={() => navigate('/docs')}
                  className="inline-flex items-center justify-center gap-2 px-5 py-3 min-h-[46px] text-sm font-medium text-[#FAFAFA] bg-[#0B0B10]/90 border border-[#282834] hover:border-cyan-400/50 hover:bg-[#101018] rounded-lg transition-colors whitespace-nowrap shrink-0 cursor-pointer"
                >
                  API Docs
                </button>
                {!firebaseUser && (
                  <a
                    href="/login"
                    onClick={(e) => {
                      e.preventDefault();
                      navigate('/login');
                    }}
                    className="text-sm text-[#9E9EAB] hover:text-white px-2.5 py-2.5 transition-colors whitespace-nowrap shrink-0"
                  >
                    Log in
                  </a>
                )}
              </div>
              <div className="pt-4 border-t border-[#1D1D25]/90 flex flex-wrap items-center gap-x-4 gap-y-2 text-xs text-[#90909E]">
                <span>1,000 free monthly sends</span>
                <span className="text-[#3E3E4B]" aria-hidden="true">·</span>
                <span>Isolated test &amp; live environments</span>
                <span className="text-[#3E3E4B]" aria-hidden="true">·</span>
                <span>Zero fabricated delivery states</span>
              </div>
            </div>

            <div className="lg:col-span-6 min-w-0">
              <HeroPipelineVisual />
            </div>
          </div>

          <div className="mt-10 lg:mt-12 grid grid-cols-1 sm:grid-cols-2 lg:grid-cols-4 gap-3.5">
            {HERO_PILLARS.map(({ title, detail, accent, Icon }) => (
              <SpotlightCard
                key={title}
                accent={accent}
                className="p-4 rounded-xl bg-[#08080D]/90 border border-[#1E1E28] flex items-start gap-3 min-w-0"
              >
                <div className="w-8 h-8 rounded-lg bg-[#0D0D15] border border-[#232330] flex items-center justify-center shrink-0">
                  <Icon className={`w-4 h-4 ${ACCENT_TEXT_MAP[accent]}`} />
                </div>
                <div className="min-w-0">
                  <div className="text-xs font-semibold text-white">{title}</div>
                  <p className="text-[11.5px] text-[#8E8E9E] leading-snug mt-0.5">{detail}</p>
                </div>
              </SpotlightCard>
            ))}
          </div>
        </div>
      </section>

      {/* 3. Global 3D Earth & Real Traffic Dashboard */}
      <section className="relative overflow-hidden border-b border-[#1A1A22] bg-[#060609] bg-ambient-globe">
        <div className="pointer-events-none absolute inset-0 designer-section-boxes opacity-65" aria-hidden="true" />
        <div className="relative z-10 max-w-[1200px] mx-auto px-4 sm:px-6 py-20 lg:py-24 space-y-8">
          <div className="flex flex-col lg:flex-row lg:items-end justify-between gap-5">
            <div className="space-y-2.5 max-w-2xl">
              <p className="text-xs font-medium text-cyan-300/90">Global Earth &amp; data transfer topology</p>
              <h2 className="text-3xl md:text-4xl font-semibold text-white leading-[1.12]">
                Every country on Earth, live India corridors, real telemetry.
              </h2>
              <p className="text-sm md:text-base text-[#A1A1AF] leading-relaxed">
                Hover, search, or zoom into any country to reveal its name without clutter. Select or zoom into India to explore all 28 states and 8 union territories alongside animated routes linking India with the USA, Saudi Arabia, Japan, the UK, UAE/Dubai, and Pakistan.
              </p>
            </div>
            <p className="text-[11.5px] font-mono text-[#848494] shrink-0">
              {GLOBE_REGIONS.join(' · ')}
            </p>
          </div>

          <NetworkGlobe activeRouteId={activeRouteId} onSelectRoute={setActiveRouteId} />

          <GlobalTrafficDashboard activeRouteId={activeRouteId} onSelectRoute={setActiveRouteId} />

          <p className="text-[11.5px] text-[#767684] leading-relaxed">
            Actual external email delivery depends on configured live provider credentials (Resend or SMTP) and approved accounts. Animated arcs represent configured routing corridors; all live counts above are queried directly from PostgreSQL (or shown as clearly labeled preview data when disconnected).
          </p>
        </div>
      </section>

      {/* 4. Sequential Live Code Editor (6 Languages) + Additional Runtimes */}
      <section className="relative border-b border-[#1A1A22] bg-[#050507] bg-ambient-editor">
        <div className="max-w-[1200px] mx-auto px-4 sm:px-6 py-20 lg:py-24 space-y-10">
          <div className="flex flex-col md:flex-row md:items-end justify-between gap-4">
            <div className="space-y-2.5 max-w-2xl">
              <p className="text-xs font-medium text-violet-300/90">Developer experience</p>
              <h2 className="text-3xl md:text-4xl font-semibold text-white leading-[1.12]">
                One clean REST contract across every stack.
              </h2>
              <p className="text-sm md:text-base text-[#A1A1AF] leading-relaxed">
                Watch the same <code className="text-sky-200">POST /v1/emails</code> request cycle sequentially across Node.js, Python, PHP, Go, Java, and Ruby — complete with environment-variable auth, idempotency protection, timeouts, and error guards.
              </p>
            </div>
            <button
              type="button"
              onClick={() => navigate('/developers')}
              className="inline-flex items-center gap-1.5 text-sm text-white hover:text-sky-200 hover:underline underline-offset-4 whitespace-nowrap shrink-0 transition-colors cursor-pointer"
            >
              <span>SDK roadmap &amp; OpenAPI</span>
              <ArrowUpRight className="w-4 h-4" />
            </button>
          </div>

          <AnimatedCodeEditor />

          {/* Additional CLI / SMTP / SDK references */}
          <div className="pt-2 space-y-4">
            <div className="flex flex-wrap items-center justify-between gap-3 border-b border-[#1B1B24] pb-3">
              <div
                className="flex items-center gap-1.5 overflow-x-auto max-w-full pb-1 sm:pb-0"
                role="tablist"
                aria-label="Additional runtime examples"
              >
                {SECONDARY_LANGUAGES.map((item) => (
                  <button
                    key={item.id}
                    type="button"
                    role="tab"
                    aria-selected={extraLang === item.id}
                    onClick={() => setExtraLang(item.id)}
                    className={`px-3 py-1.5 min-h-[36px] text-xs font-medium rounded-md transition-colors whitespace-nowrap shrink-0 cursor-pointer ${
                      extraLang === item.id
                        ? 'bg-white text-[#050505]'
                        : 'text-[#A1A1AF] hover:text-white hover:bg-[#14141B]'
                    }`}
                  >
                    {item.name}
                  </button>
                ))}
              </div>
              <span className="text-xs text-[#787886] font-mono">
                {activeExtraMeta.name} · {activeExtraMeta.status}
              </span>
            </div>

            <CodeWindow
              code={activeExtraSnippet.code}
              language={activeExtraSnippet.lang}
              title={activeExtraSnippet.file}
              subtitle={`${activeExtraMeta.name} · ${activeExtraMeta.status}`}
              copyLabel="Copy"
            />
          </div>
        </div>
      </section>

      {/* 5. Live Platform Metrics */}
      <section className="relative overflow-hidden border-b border-[#1A1A22] bg-[#07070A]">
        <div className="pointer-events-none absolute inset-0 designer-section-boxes opacity-65" aria-hidden="true" />
        <div className="relative z-10 max-w-[1200px] mx-auto px-4 sm:px-6 py-20 space-y-8">
          <div className="flex flex-col md:flex-row md:items-end justify-between gap-4">
            <div className="space-y-2 max-w-2xl">
              <p className="text-xs font-medium text-cyan-300/90">
                {isStatsPreview ? 'Preview / Demo Metrics' : 'Live platform metrics'}
              </p>
              <h2 className="text-3xl font-semibold text-white">
                {isStatsPreview
                  ? 'Illustrative sample counts (not live data).'
                  : 'Truthful counts, never inflated counters.'}
              </h2>
              <p className="text-sm text-[#A1A1AF]">
                {isStatsPreview
                  ? 'Showing sample preview figures only so the layout stays informative while offline or empty. Live PostgreSQL totals replace these automatically when connected.'
                  : "Every figure is queried directly from this deployment's PostgreSQL database. Provider acceptance and verified recipient delivery remain strictly separate states."}
              </p>
            </div>
            <div className="flex flex-wrap items-center gap-3 shrink-0">
              {isStatsEmptyConnected && (
                <button
                  type="button"
                  onClick={() => setStatsPreview((prev) => !prev)}
                  className="inline-flex items-center gap-1.5 px-3 py-1.5 min-h-[34px] text-xs font-medium rounded-md bg-[#0E0E14] border border-cyan-500/35 text-cyan-200 hover:border-cyan-400/70 hover:text-white transition-colors cursor-pointer"
                >
                  <Eye className="w-3.5 h-3.5" />
                  <span>{statsPreview ? 'Back to live' : 'View sample preview'}</span>
                </button>
              )}
              <button
                type="button"
                onClick={() => navigate('/status')}
                className="inline-flex items-center gap-1.5 text-sm text-white hover:text-cyan-200 hover:underline underline-offset-4 whitespace-nowrap shrink-0 transition-colors cursor-pointer"
              >
                <span>Inspect live health</span>
                <ArrowUpRight className="w-4 h-4" />
              </button>
            </div>
          </div>

          {isStatsPreview && (
            <div
              role="status"
              className="px-4 py-3 text-xs text-cyan-100 bg-cyan-950/20 border border-cyan-500/35 rounded-lg flex flex-wrap items-center justify-between gap-3"
            >
              <div className="flex items-start gap-2.5 min-w-0 flex-1">
                <Info className="w-4 h-4 text-cyan-300 shrink-0 mt-0.5" aria-hidden="true" />
                <p className="leading-relaxed">
                  <strong className="font-semibold text-white">Preview / Demo Data</strong> —{' '}
                  {statsUnavailable
                    ? 'Database or API is currently unavailable. Displaying illustrative sample metrics (not live counts). Real data returns automatically once PostgreSQL is reachable.'
                    : 'Displaying illustrative sample metrics (not live counts). Your connected PostgreSQL database currently has 0 messages.'}
                </p>
              </div>
              {statsUnavailable ? (
                <button
                  type="button"
                  onClick={() => void loadStats()}
                  className="inline-flex items-center gap-1.5 px-3 py-1.5 text-xs font-medium text-white bg-cyan-500/15 border border-cyan-400/50 hover:bg-cyan-500/25 rounded-md whitespace-nowrap shrink-0 cursor-pointer"
                >
                  <RefreshCw className="w-3.5 h-3.5" />
                  <span>Retry live connection</span>
                </button>
              ) : (
                <button
                  type="button"
                  onClick={() => setStatsPreview(false)}
                  className="px-3 py-1.5 text-xs font-medium text-white bg-cyan-500/15 border border-cyan-400/50 hover:bg-cyan-500/25 rounded-md whitespace-nowrap shrink-0 cursor-pointer"
                >
                  Back to live data
                </button>
              )}
            </div>
          )}

          <div className="grid grid-cols-2 md:grid-cols-3 lg:grid-cols-6 gap-3.5">
            {(
              [
                { label: 'Registered users', value: displayStats?.users ?? 0, tone: 'text-white', accent: 'blue' },
                { label: 'Verified domains', value: displayStats?.verifiedDomains ?? 0, tone: 'text-white', accent: 'cyan' },
                { label: 'Messages submitted', value: displayStats?.totalMessages ?? 0, tone: 'text-white', accent: 'purple' },
                {
                  label: 'Provider accepted',
                  value: providerAcceptedCount,
                  tone: providerAcceptedCount > 0 ? 'text-cyan-300' : 'text-white',
                  accent: 'blue',
                },
                {
                  label: 'Delivered (verified)',
                  value: deliveredCount,
                  tone: deliveredCount > 0 ? 'text-emerald-400' : 'text-white',
                  accent: 'emerald',
                },
                {
                  label: 'Bounced / failed',
                  value: bouncedFailedCount,
                  tone: bouncedFailedCount > 0 ? 'text-rose-400' : 'text-white',
                  accent: 'cyan',
                },
              ] as Array<{ label: string; value: number; tone: string; accent: SpotlightAccent }>
            ).map((metric) => (
              <SpotlightCard
                key={metric.label}
                accent={metric.accent}
                className="p-5 rounded-xl border border-[#1E1E26] bg-[#0A0A0E]"
              >
                <div className="flex items-start justify-between gap-2">
                  <span className="text-xs text-[#90909E] leading-snug">{metric.label}</span>
                  {isStatsPreview && <span className="font-mono text-[10px] text-cyan-300/85 shrink-0">Demo</span>}
                </div>
                {statsLoading ? (
                  <div className="mt-3 h-7 w-14 rounded-md skeleton-shimmer" aria-hidden="true" />
                ) : (
                  <div className={`mt-2.5 text-2xl font-mono font-semibold tabular-nums ${metric.tone}`}>
                    {metric.value.toLocaleString()}
                  </div>
                )}
              </SpotlightCard>
            ))}
          </div>

          <p className="text-xs text-[#767684]">
            {isStatsPreview
              ? statsUnavailable
                ? 'Source: Preview / Demo Data — waiting for PostgreSQL connection.'
                : 'Source: Preview / Demo Data — not live platform totals.'
              : !statsLoading && (stats?.totalMessages ?? 0) === 0
                ? 'No data yet on this fresh installation. Send a test email from the console to populate these live aggregates.'
                : 'Source: PostgreSQL live aggregates (GET /api/public/stats).'}
          </p>
        </div>
      </section>

      {/* 6. 50 Animated Integration Cards */}
      <section className="border-b border-[#1A1A22] bg-[#050507] py-20 lg:py-24 space-y-10 overflow-hidden">
        <div className="max-w-[1200px] mx-auto px-4 sm:px-6 flex flex-col md:flex-row md:items-end justify-between gap-4">
          <div className="space-y-2.5 max-w-2xl">
            <p className="text-xs font-medium text-indigo-300/90">Ecosystem directory</p>
            <h2 className="text-3xl md:text-4xl font-semibold text-white">50 integration pathways</h2>
            <p className="text-sm text-[#A1A1AF] leading-relaxed">
              Each card reflects honest readiness status — never an official partnership endorsement or live connected state. Google and GitHub are the only login providers; all other platforms are integrations only.
            </p>
          </div>
          <button
            type="button"
            onClick={() => navigate('/integrations')}
            className="inline-flex items-center gap-1.5 text-sm text-white hover:text-indigo-200 hover:underline underline-offset-4 whitespace-nowrap shrink-0 transition-colors cursor-pointer"
          >
            <span>Browse full directory</span>
            <ArrowUpRight className="w-4 h-4" />
          </button>
        </div>

        {/* Continuous opposing-direction animated marquee rows (no stop/pause control) */}
        <div className="space-y-1 marquee-mask" aria-label="50 animated integration cards">
          <div className="marquee-row overflow-hidden py-2">
            <div className="animate-marquee-left">
              {[...MARQUEE_ROW_1, ...MARQUEE_ROW_1].map((item, idx) => (
                <MarqueeCard
                  key={`r1-${item.slug}-${idx}`}
                  item={item}
                  accent={CORE_ACCENTS[idx % CORE_ACCENTS.length]!}
                  onSelect={openIntegration}
                />
              ))}
            </div>
          </div>
          <div className="marquee-row overflow-hidden py-2">
            <div className="animate-marquee-right">
              {[...MARQUEE_ROW_2, ...MARQUEE_ROW_2].map((item, idx) => (
                <MarqueeCard
                  key={`r2-${item.slug}-${idx}`}
                  item={item}
                  accent={CORE_ACCENTS[(idx + 2) % CORE_ACCENTS.length]!}
                  onSelect={openIntegration}
                />
              ))}
            </div>
          </div>
          <div className="marquee-row overflow-hidden py-2">
            <div className="animate-marquee-slow">
              {[...MARQUEE_ROW_3, ...MARQUEE_ROW_3].map((item, idx) => (
                <MarqueeCard
                  key={`r3-${item.slug}-${idx}`}
                  item={item}
                  accent={CORE_ACCENTS[(idx + 4) % CORE_ACCENTS.length]!}
                  onSelect={openIntegration}
                />
              ))}
            </div>
          </div>
        </div>

        <div className="max-w-[1200px] mx-auto px-4 sm:px-6 space-y-6">
          <div className="flex justify-center">
            <button
              type="button"
              onClick={() => setShowAllGrid((v) => !v)}
              className="inline-flex items-center gap-2 px-4 py-2.5 min-h-[40px] text-xs font-medium text-[#D4D4DC] border border-[#262630] hover:border-indigo-400/50 hover:text-white rounded-lg transition-colors cursor-pointer"
            >
              <span>{showAllGrid ? 'Hide full 50-card grid' : `Show all ${INTEGRATIONS.length} in static grid`}</span>
              {showAllGrid ? <ChevronUp className="w-3.5 h-3.5" /> : <ChevronDown className="w-3.5 h-3.5" />}
            </button>
          </div>

          {showAllGrid && (
            <div className="grid grid-cols-1 sm:grid-cols-2 md:grid-cols-4 lg:grid-cols-5 gap-3">
              {INTEGRATIONS.map((item, idx) => (
                <SpotlightCard
                  as="button"
                  key={item.slug}
                  accent={CORE_ACCENTS[idx % CORE_ACCENTS.length]!}
                  onClick={() => openIntegration(item.slug)}
                  className="text-left p-4 rounded-xl bg-[#09090D] border border-[#1E1E26] hover:bg-[#0E0E14] flex flex-col justify-between gap-3 cursor-pointer"
                >
                  <div className="flex items-center gap-2.5 min-w-0">
                    <IntegrationMark slug={item.slug} name={item.name} category={item.category} compact />
                    <div className="min-w-0">
                      <div className="text-sm font-medium text-white truncate">{item.name}</div>
                      <div className="text-[11px] text-[#7D7D8B] truncate">{item.category}</div>
                    </div>
                  </div>
                  <StatusLabel status={item.status} className="text-[11px]" />
                </SpotlightCard>
              ))}
            </div>
          )}
        </div>
      </section>

      {/* 7. Nine Core Service Areas */}
      <section className="relative overflow-hidden border-b border-[#1A1A22] bg-[#06060A] bg-ambient-services">
        <div className="pointer-events-none absolute inset-0 designer-section-boxes opacity-65" aria-hidden="true" />
        <div className="relative z-10 max-w-[1200px] mx-auto px-4 sm:px-6 py-20 lg:py-24 space-y-10">
          <div className="space-y-2.5 max-w-2xl">
            <p className="text-xs font-medium text-blue-300/90">Core platform</p>
            <h2 className="text-3xl md:text-4xl font-semibold text-white">Nine core service areas</h2>
            <p className="text-sm md:text-base text-[#A1A1AF]">
              Every module links to a complete engineering specification with API routes, data flow, metering, and current implementation status.
            </p>
          </div>

          <div className="grid md:grid-cols-3 gap-4">
            {CORE_SERVICES.map((svc, idx) => {
              const accent = CORE_ACCENTS[idx % CORE_ACCENTS.length]!;
              return (
                <SpotlightCard
                  as="button"
                  key={svc.slug}
                  accent={accent}
                  onClick={() => navigate(`/products/${svc.slug}`)}
                  className="group text-left p-6 rounded-xl border border-[#1E1E26] bg-[#09090D]/95 hover:bg-[#0D0D14] flex flex-col justify-between gap-6 cursor-pointer"
                >
                  <div className="space-y-3">
                    <div className="flex items-center justify-between gap-2 text-xs">
                      <span className={`font-mono font-semibold tabular-nums ${ACCENT_TEXT_MAP[accent]}`}>
                        {String(svc.index).padStart(2, '0')}
                      </span>
                      <StatusLabel status={svc.status} />
                    </div>
                    <h3 className="text-lg font-semibold text-white">{svc.name}</h3>
                    <p className="text-sm text-[#A1A1AF] leading-relaxed">{svc.shortDescription}</p>
                  </div>
                  <span className="inline-flex items-center gap-1.5 text-xs text-[#D4D4DC] group-hover:text-white">
                    <span>View specification</span>
                    <ArrowRight className="w-3.5 h-3.5 transition-transform group-hover:translate-x-1" />
                  </span>
                </SpotlightCard>
              );
            })}
          </div>
        </div>
      </section>

      {/* 8. Fifteen Additional VARKYRO Services */}
      <section className="border-b border-[#1A1A22] bg-[#050507]">
        <div className="max-w-[1200px] mx-auto px-4 sm:px-6 py-20 space-y-10">
          <div className="space-y-2 max-w-2xl">
            <p className="text-xs font-medium text-emerald-300/90">Extended modules</p>
            <h2 className="text-3xl font-semibold text-white">Fifteen additional VARKYRO services</h2>
            <p className="text-sm text-[#A1A1AF]">
              Purpose-built operational engines covering OTP delivery, passive MX risk checks, batching, scheduling, suppressions, webhooks, and access control.
            </p>
          </div>

          <div className="grid sm:grid-cols-2 md:grid-cols-3 gap-3.5">
            {ADDITIONAL_SERVICES.map((svc, idx) => {
              const accent = ADDITIONAL_ACCENTS[idx % ADDITIONAL_ACCENTS.length]!;
              return (
                <SpotlightCard
                  as="button"
                  key={svc.slug}
                  accent={accent}
                  onClick={() => navigate(`/products/${svc.slug}`)}
                  className="text-left p-4 rounded-xl bg-[#09090D] border border-[#1E1E26] hover:bg-[#0E0E14] flex items-start justify-between gap-4 cursor-pointer min-w-0"
                >
                  <div className="space-y-1 min-w-0">
                    <div className="flex items-center gap-2 text-sm font-medium text-white">
                      <span className={`font-mono text-xs tabular-nums shrink-0 ${ACCENT_TEXT_MAP[accent]}`}>
                        {String(svc.index).padStart(2, '0')}.
                      </span>
                      <span className="truncate">{svc.name}</span>
                    </div>
                    <p className="text-xs text-[#9C9CAA] leading-relaxed line-clamp-2">{svc.shortDescription}</p>
                  </div>
                  <StatusLabel status={svc.status} className="text-[11px] shrink-0 mt-0.5" />
                </SpotlightCard>
              );
            })}
          </div>
        </div>
      </section>

      {/* 9. API / SMTP Demo */}
      <section className="border-b border-[#1A1A22] bg-[#07070A]">
        <div className="max-w-[1200px] mx-auto px-4 sm:px-6 py-20 space-y-8">
          <div className="flex flex-col md:flex-row md:items-end justify-between gap-4">
            <div className="space-y-2 max-w-2xl">
              <p className="text-xs font-medium text-sky-300/90">API &amp; SMTP contract</p>
              <h2 className="text-3xl font-semibold text-white">Honest HTTP 202 acceptance, verified webhook finality.</h2>
              <p className="text-sm text-[#A1A1AF]">
                An API <code className="text-sky-200">202 Accepted</code> response confirms durable persistence and queueing — never inbox placement. Delivery moves to <code className="text-emerald-300">delivered</code> only after a verified provider event.
              </p>
            </div>
            <div className="inline-flex items-center p-0.5 bg-[#0F0F15] border border-[#24242E] rounded-lg self-start md:self-auto">
              <button
                type="button"
                onClick={() => setDemoMode('curl')}
                className={`px-3 py-1.5 text-xs font-medium rounded-md transition-colors cursor-pointer ${
                  demoMode === 'curl' ? 'bg-white text-[#050505]' : 'text-[#A1A1AF] hover:text-white'
                }`}
              >
                REST (cURL)
              </button>
              <button
                type="button"
                onClick={() => setDemoMode('smtp')}
                className={`px-3 py-1.5 text-xs font-medium rounded-md transition-colors cursor-pointer ${
                  demoMode === 'smtp' ? 'bg-white text-[#050505]' : 'text-[#A1A1AF] hover:text-white'
                }`}
              >
                SMTP Relay
              </button>
            </div>
          </div>

          <div className="grid lg:grid-cols-12 gap-6 items-stretch">
            <div className="lg:col-span-7 min-w-0">
              <CodeWindow
                code={EXTRA_SNIPPETS[demoMode]!.code}
                language="bash"
                title={demoMode === 'curl' ? 'POST /v1/emails' : 'SMTP / TLS Credentials'}
                subtitle={demoMode === 'curl' ? 'Request' : 'STARTTLS 587 / TLS 465'}
                className="h-full"
              />
            </div>
            <div className="lg:col-span-5 min-w-0">
              <CodeWindow
                code={RESPONSE_PREVIEW}
                language="json"
                title="HTTP 202 Accepted"
                subtitle="Response"
                showLineNumbers={false}
                className="h-full"
                footer={
                  <span>
                    Includes <code className="text-[#D4D4DC]">Idempotency-Key</code> replay safety and{' '}
                    <code className="text-[#D4D4DC]">X-RateLimit-*</code> headers backed by PostgreSQL.
                  </span>
                }
              />
            </div>
          </div>
        </div>
      </section>

      {/* 10. Security & DNS */}
      <section className="relative overflow-hidden border-b border-[#1A1A22] bg-[#050507]">
        <div className="pointer-events-none absolute inset-0 designer-section-boxes opacity-65" aria-hidden="true" />
        <div className="relative z-10 max-w-[1200px] mx-auto px-4 sm:px-6 py-20 lg:py-24 grid lg:grid-cols-12 gap-12 items-start">
          <div className="lg:col-span-5 space-y-4">
            <p className="text-xs font-medium text-emerald-300/90">Security &amp; authentication</p>
            <h2 className="text-3xl font-semibold text-white">Built for strict tenant isolation and real DNS truth.</h2>
            <p className="text-sm text-[#A1A1AF] leading-relaxed">
              VARKYRO never marks a domain verified with a fake timer, never stores plaintext API keys, and never silently upgrades a billing plan when quota runs out.
            </p>
            <button
              type="button"
              onClick={() => navigate('/security')}
              className="inline-flex items-center gap-1.5 text-sm text-white hover:text-emerald-200 hover:underline underline-offset-4 pt-2 transition-colors cursor-pointer"
            >
              <span>Read security architecture</span>
              <ArrowUpRight className="w-4 h-4" />
            </button>
          </div>
          <div className="lg:col-span-7 grid sm:grid-cols-2 gap-4">
            {(
              [
                {
                  title: 'Real DNS resolution',
                  body: 'Generates unique TXT ownership tokens and RSA-2048 DKIM keypairs per workspace. Queries public DNS with Cloudflare DoH fallback and stores exact observed vs. expected values.',
                  accent: 'cyan',
                  Icon: Globe2,
                },
                {
                  title: 'Hashed keys & encrypted secrets',
                  body: 'API keys are SHA-256 hashed with atomic rotation, SMTP passwords use scrypt, and webhook secrets plus DKIM private keys are encrypted at rest with AES-256-GCM.',
                  accent: 'purple',
                  Icon: KeyRound,
                },
                {
                  title: 'Signed webhooks & replay checks',
                  body: 'Outbound webhooks carry HMAC-SHA256 signatures and deduplication IDs. Inbound provider webhooks verify timestamp windows and refuse private or internal network targets.',
                  accent: 'blue',
                  Icon: Webhook,
                },
                {
                  title: 'Encrypted backup & restore drills',
                  body: 'Platform admins can generate AES-256-GCM encrypted logical snapshots and execute automated checksum and row-count restore drills with measured recovery time.',
                  accent: 'emerald',
                  Icon: ShieldCheck,
                },
              ] as Array<{
                title: string;
                body: string;
                accent: Exclude<SpotlightAccent, 'multi'>;
                Icon: React.ComponentType<{ className?: string }>;
              }>
            ).map(({ title, body, accent, Icon }) => (
              <SpotlightCard
                key={title}
                accent={accent}
                className="space-y-3 rounded-xl border border-[#1E1E26] bg-[#09090D] p-5"
              >
                <Icon className={`w-4 h-4 ${ACCENT_TEXT_MAP[accent]}`} />
                <h3 className="text-base font-semibold text-white">{title}</h3>
                <p className="text-sm text-[#A1A1AF] leading-relaxed">{body}</p>
              </SpotlightCard>
            ))}
          </div>
        </div>
      </section>

      {/* 11. Pricing Preview */}
      <section className="relative overflow-hidden border-b border-[#1A1A22] bg-[#07070A]">
        <div className="pointer-events-none absolute inset-0 designer-section-boxes opacity-65" aria-hidden="true" />
        <div className="relative z-10 max-w-[1200px] mx-auto px-4 sm:px-6 py-20 lg:py-24 space-y-10">
          <div className="flex flex-col md:flex-row md:items-end justify-between gap-4">
            <div className="space-y-2 max-w-2xl">
              <p className="text-xs font-medium text-cyan-300/90">Proposed transparent pricing</p>
              <h2 className="text-3xl md:text-4xl font-semibold text-white">Predictable tiers, zero silent overages</h2>
              <p className="text-sm text-[#A1A1AF]">
                Indicative plan proposals from the VARKYRO blueprint (excluding applicable taxes such as GST). Paid checkouts activate only after payment-provider approval and signed webhook verification.
              </p>
            </div>
            <div className="flex items-center gap-2 shrink-0">
              <label htmlFor="home-currency" className="text-xs text-[#90909E]">
                Market
              </label>
              <select
                id="home-currency"
                value={currency}
                onChange={(e) => setCurrency(e.target.value)}
                className="bg-[#0F0F15] border border-[#262630] text-sm text-white rounded-lg px-3 py-2 min-h-[40px]"
              >
                {CURRENCY_MARKETS.map((m) => (
                  <option key={m.code} value={m.code}>
                    {m.label}
                  </option>
                ))}
              </select>
            </div>
          </div>

          <div className="grid sm:grid-cols-2 lg:grid-cols-3 gap-4">
            {PLANS.map((plan, idx) => {
              const accent = PLAN_ACCENTS[idx % PLAN_ACCENTS.length]!;
              const highlighted = plan.id === 'growth';
              return (
                <SpotlightCard
                  key={plan.id}
                  accent={accent}
                  className={`p-6 rounded-xl border flex flex-col justify-between gap-6 ${
                    highlighted
                      ? 'bg-[#0C0B14] border-purple-400/40 shadow-[0_20px_50px_-28px_rgba(168,85,247,0.45)]'
                      : 'bg-[#09090D] border-[#1E1E26]'
                  }`}
                >
                  <div className="space-y-3">
                    <div className="flex items-baseline justify-between gap-2">
                      <h3 className="text-lg font-semibold text-white">{plan.name}</h3>
                      <span className={`text-xs font-mono tabular-nums ${ACCENT_TEXT_MAP[accent]}`}>
                        {plan.monthlyQuota.toLocaleString()} / mo
                      </span>
                    </div>
                    <p className="text-xs text-[#A1A1AF]">{plan.audience}</p>
                    <div className="pt-2 font-mono text-2xl font-semibold text-white tabular-nums">
                      {plan.prices[currency] ?? plan.prices['INR']}
                      {!plan.custom && <span className="text-xs font-sans font-normal text-[#8E8E9C]"> / month</span>}
                    </div>
                    <ul className="space-y-2 text-xs text-[#D4D4DC] border-t border-[#1C1C24] pt-4">
                      {plan.highlights.map((h) => (
                        <li key={h} className="flex items-start gap-2">
                          <Check className={`w-3.5 h-3.5 mt-0.5 shrink-0 ${ACCENT_TEXT_MAP[accent]}`} />
                          <span>{h}</span>
                        </li>
                      ))}
                    </ul>
                  </div>
                  <button
                    type="button"
                    onClick={() => navigate(plan.custom ? '/contact' : firebaseUser ? '/dashboard?tab=billing' : '/signup')}
                    className={`w-full py-2.5 px-4 text-xs font-semibold rounded-lg transition-colors cursor-pointer ${
                      highlighted
                        ? 'bg-white text-[#050505] hover:bg-[#EFEFF4]'
                        : 'bg-[#12121A] text-white border border-[#262632] hover:border-[#4A4A5A]'
                    }`}
                  >
                    {plan.custom ? 'Contact Sales' : plan.id === 'free' ? 'Start Free' : `Select ${plan.name}`}
                  </button>
                </SpotlightCard>
              );
            })}
          </div>

          <div className="flex items-center justify-between flex-wrap gap-4 text-xs text-[#8E8E9C]">
            <span className="inline-flex items-center gap-2">
              <Lock className="w-3.5 h-3.5 text-[#767684]" />
              At quota exhaustion, sends pause or reject cleanly — never billed automatically without consent.
            </span>
            <button
              type="button"
              onClick={() => navigate('/pricing')}
              className="text-sm text-white hover:text-cyan-200 hover:underline underline-offset-4 transition-colors cursor-pointer"
            >
              Compare limits, overages &amp; add-ons →
            </button>
          </div>
        </div>
      </section>

      {/* 12. Docs / Status / Final CTA */}
      <section className="relative bg-[#050507] bg-ambient-cta overflow-hidden">
        <div className="pointer-events-none absolute inset-0 architectural-grid-fade opacity-70" aria-hidden="true" />
        <div className="relative max-w-[1200px] mx-auto px-4 sm:px-6 py-24 flex flex-col md:flex-row md:items-center justify-between gap-8">
          <div className="space-y-3 max-w-xl">
            <h2 className="text-3xl md:text-4xl font-semibold text-white">
              Start in the sandbox in minutes.
            </h2>
            <p className="text-sm md:text-base text-[#A8A8B6] leading-relaxed">
              Create a workspace, inspect generated DNS records, generate a scoped test API key, and verify every email state transition before enabling live traffic.
            </p>
            <p className="inline-flex items-center gap-2 text-xs text-[#828290] pt-1">
              <Database className="w-3.5 h-3.5 text-sky-300/80" />
              Portable PostgreSQL + optional Firebase Firestore Engine · Ready for Railway &amp; Render
            </p>
          </div>
          <div className="flex flex-wrap items-center gap-3.5 shrink-0">
            <button
              type="button"
              onClick={() => navigate(firebaseUser ? '/dashboard' : '/signup')}
              className="btn-primary-glow px-6 py-3 min-h-[46px] text-sm font-semibold bg-white text-[#050505] rounded-lg hover:bg-[#F1F1F5] whitespace-nowrap cursor-pointer"
            >
              {firebaseUser ? 'Open Console' : 'Create Free Workspace'}
            </button>
            <button
              type="button"
              onClick={() => navigate('/docs')}
              className="px-5 py-3 min-h-[46px] text-sm font-medium text-[#E4E4EC] bg-[#0B0B10]/90 border border-[#282834] hover:border-sky-400/50 rounded-lg transition-colors whitespace-nowrap cursor-pointer"
            >
              Read Docs
            </button>
            <button
              type="button"
              onClick={() => navigate('/status')}
              className="px-5 py-3 min-h-[46px] text-sm font-medium text-[#A4A4B2] hover:text-white transition-colors whitespace-nowrap cursor-pointer"
            >
              System Status
            </button>
          </div>
        </div>
      </section>
    </div>
  );
}
