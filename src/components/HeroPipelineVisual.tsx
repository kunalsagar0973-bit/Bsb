import React, { useState } from 'react';
import {
  ArrowDown,
  ArrowRight,
  CheckCircle2,
  Database,
  KeyRound,
  Server,
  ShieldCheck,
  Webhook,
} from 'lucide-react';
import { SpotlightCard, type SpotlightAccent } from './SpotlightCard';

interface PipelineStage {
  id: string;
  step: string;
  title: string;
  short: string;
  summary: string;
  accent: Exclude<SpotlightAccent, 'multi'>;
  textTone: string;
  borderActive: string;
  bgActive: string;
  Icon: React.ComponentType<{ className?: string }>;
}

const STAGES: PipelineStage[] = [
  {
    id: 'auth',
    step: '01',
    title: 'API Auth & Scope',
    short: 'Bearer key · Rate limit',
    summary: 'Validates SHA-256 hashed API key, workspace isolation, test/live scope, and durable rate-limit bucket.',
    accent: 'cyan',
    textTone: 'text-cyan-300',
    borderActive: 'border-cyan-400/70',
    bgActive: 'bg-cyan-950/20',
    Icon: KeyRound,
  },
  {
    id: 'policy',
    step: '02',
    title: 'Validation & Policy',
    short: 'DNS · Quota · Idempotency',
    summary: 'Checks recipient syntax, suppression lists, verified sender domain, monthly quota, and Idempotency-Key replay.',
    accent: 'blue',
    textTone: 'text-blue-400',
    borderActive: 'border-blue-400/70',
    bgActive: 'bg-blue-950/20',
    Icon: ShieldCheck,
  },
  {
    id: 'outbox',
    step: '03',
    title: 'PostgreSQL Transactional Outbox',
    short: 'messages · queue_jobs · idempotency_key',
    summary: 'Commits the message, usage reservation, and durable queue job in a single PostgreSQL transaction before returning HTTP 202.',
    accent: 'purple',
    textTone: 'text-purple-400',
    borderActive: 'border-purple-400/70',
    bgActive: 'bg-purple-950/20',
    Icon: Database,
  },
  {
    id: 'provider',
    step: '04',
    title: 'Provider Adapter',
    short: 'Resend · SMTP · Sandbox',
    summary: 'Leased worker routes to Resend HTTPS, authenticated SMTP/DKIM relay, or the isolated Test Sandbox with exponential retry.',
    accent: 'purple',
    textTone: 'text-purple-400',
    borderActive: 'border-purple-400/70',
    bgActive: 'bg-purple-950/20',
    Icon: Server,
  },
  {
    id: 'webhook',
    step: '05',
    title: 'Signed Webhook',
    short: 'HMAC-SHA256 · Replay check',
    summary: 'Verifies provider webhook signature and timestamp window, deduplicates events, and signs outbound customer callbacks.',
    accent: 'cyan',
    textTone: 'text-cyan-300',
    borderActive: 'border-cyan-400/70',
    bgActive: 'bg-cyan-950/20',
    Icon: Webhook,
  },
  {
    id: 'log',
    step: '06',
    title: 'Truthful Event Log',
    short: 'queued → provider_accepted → delivered | bounced',
    summary: 'Records monotonic delivery states separately without inflating acceptance into delivery, updating suppressions automatically.',
    accent: 'emerald',
    textTone: 'text-emerald-400',
    borderActive: 'border-emerald-400/70',
    bgActive: 'bg-emerald-950/20',
    Icon: CheckCircle2,
  },
];

function StageTile({
  stage,
  active,
  onSelect,
  children,
}: {
  stage: PipelineStage;
  active: boolean;
  onSelect: () => void;
  children?: React.ReactNode;
}) {
  const { Icon } = stage;
  return (
    <SpotlightCard
      as="button"
      accent={stage.accent}
      onMouseEnter={onSelect}
      onFocus={onSelect}
      onClick={onSelect}
      aria-pressed={active}
      className={`w-full text-left rounded-lg border px-3.5 py-3 transition-colors cursor-pointer min-w-0 ${
        active
          ? `${stage.borderActive} ${stage.bgActive}`
          : 'border-[#1F1F29] bg-[#0B0B11]/95 hover:bg-[#0F0F17]'
      }`}
    >
      <div className="flex items-center justify-between gap-2 mb-1">
        <span className={`inline-flex items-center gap-1.5 font-mono text-[10.5px] font-semibold tabular-nums ${stage.textTone}`}>
          <Icon className="w-3.5 h-3.5 shrink-0" />
          <span>{stage.step}</span>
        </span>
        <span className="font-mono text-[10px] text-[#6E6E7D] truncate">{active ? 'Selected' : 'Stage'}</span>
      </div>
      <div className="text-xs sm:text-[13px] font-semibold text-white leading-snug truncate">{stage.title}</div>
      {children ? (
        children
      ) : (
        <div className="text-[11px] font-mono text-[#8B8B9B] mt-0.5 truncate">{stage.short}</div>
      )}
    </SpotlightCard>
  );
}

function VerticalConnector({
  toneClass,
  delayClass = '',
}: {
  toneClass: string;
  delayClass?: string;
}) {
  return (
    <div className="relative h-6 flex items-center justify-center" aria-hidden="true">
      <div className="relative w-px h-full bg-[#242430] overflow-hidden">
        <div className={`w-px h-3 pipeline-rail-sheen ${delayClass} ${toneClass}`} />
      </div>
      <ArrowDown className="w-3 h-3 text-[#4A4A5B] absolute -bottom-1" />
    </div>
  );
}

export function HeroPipelineVisual() {
  const [activeId, setActiveId] = useState<string>('outbox');
  const activeStage = STAGES.find((s) => s.id === activeId) ?? STAGES[2]!;

  return (
    <div className="relative">
      {/* Subtle architectural corner ticks framing the diagram */}
      <span
        className="pointer-events-none hidden sm:block absolute -top-2 -left-2 w-3 h-3 border-t border-l border-[#363646]"
        aria-hidden="true"
      />
      <span
        className="pointer-events-none hidden sm:block absolute -top-2 -right-2 w-3 h-3 border-t border-r border-[#363646]"
        aria-hidden="true"
      />
      <span
        className="pointer-events-none hidden sm:block absolute -bottom-2 -left-2 w-3 h-3 border-b border-l border-[#363646]"
        aria-hidden="true"
      />
      <span
        className="pointer-events-none hidden sm:block absolute -bottom-2 -right-2 w-3 h-3 border-b border-r border-[#363646]"
        aria-hidden="true"
      />

      <SpotlightCard
        accent="multi"
        className="rounded-xl border border-[#23232F] bg-[#08080D]/95 overflow-hidden shadow-[0_28px_80px_-34px_rgba(34,211,238,0.28)]"
      >
        {/* Header bar */}
        <div className="px-4 sm:px-5 py-3 border-b border-[#1B1B25] bg-[#0B0B12] flex items-center justify-between gap-3">
          <div className="flex items-center gap-2 min-w-0">
            <span className="font-mono text-xs font-semibold text-white whitespace-nowrap">Message Delivery Flow</span>
          </div>
          <span className="font-mono text-[11px] text-cyan-300/85 whitespace-nowrap shrink-0">
            <span className="hidden sm:inline">REST · SMTP · PostgreSQL</span>
            <span className="sm:hidden">v1 · PostgreSQL</span>
          </span>
        </div>

        {/* Connected architectural topology diagram */}
        <div className="relative p-4 sm:p-5 bg-[#06060B] architectural-grid">
          <div className="relative z-10 flex flex-col">
            {/* Tier 1: Ingress (2 balanced tiles) */}
            <div className="grid grid-cols-1 sm:grid-cols-[1fr_auto_1fr] items-center gap-2">
              <StageTile
                stage={STAGES[0]!}
                active={activeId === STAGES[0]!.id}
                onSelect={() => setActiveId(STAGES[0]!.id)}
              />
              <div className="hidden sm:flex items-center justify-center text-[#454556]" aria-hidden="true">
                <ArrowRight className="w-3.5 h-3.5" />
              </div>
              <StageTile
                stage={STAGES[1]!}
                active={activeId === STAGES[1]!.id}
                onSelect={() => setActiveId(STAGES[1]!.id)}
              />
            </div>

            <VerticalConnector toneClass="bg-gradient-to-b from-transparent via-cyan-400 to-transparent" />

            {/* Tier 2: Core durable PostgreSQL outbox */}
            <StageTile
              stage={STAGES[2]!}
              active={activeId === STAGES[2]!.id}
              onSelect={() => setActiveId(STAGES[2]!.id)}
            >
              <div className="mt-2 grid grid-cols-3 gap-1.5 font-mono text-[10px] text-[#9A9AAA]">
                <span className="px-2 py-1 rounded bg-[#07070C] border border-[#1E1E28] truncate">messages</span>
                <span className="px-2 py-1 rounded bg-[#07070C] border border-[#1E1E28] truncate">queue_jobs</span>
                <span className="px-2 py-1 rounded bg-[#07070C] border border-[#1E1E28] truncate">idempotent</span>
              </div>
            </StageTile>

            {/* Dual vertical rails branching to Tier 3 */}
            <div className="grid grid-cols-2 px-8" aria-hidden="true">
              <VerticalConnector
                toneClass="bg-gradient-to-b from-transparent via-purple-400 to-transparent"
                delayClass="pipeline-rail-sheen-delay-1"
              />
              <VerticalConnector
                toneClass="bg-gradient-to-b from-transparent via-blue-400 to-transparent"
                delayClass="pipeline-rail-sheen-delay-1"
              />
            </div>

            {/* Tier 3: Delivery & Webhook verification */}
            <div className="grid grid-cols-1 sm:grid-cols-[1fr_auto_1fr] items-center gap-2">
              <StageTile
                stage={STAGES[3]!}
                active={activeId === STAGES[3]!.id}
                onSelect={() => setActiveId(STAGES[3]!.id)}
              />
              <div className="hidden sm:flex items-center justify-center text-[#454556]" aria-hidden="true">
                <ArrowRight className="w-3.5 h-3.5" />
              </div>
              <StageTile
                stage={STAGES[4]!}
                active={activeId === STAGES[4]!.id}
                onSelect={() => setActiveId(STAGES[4]!.id)}
              />
            </div>

            <VerticalConnector
              toneClass="bg-gradient-to-b from-transparent via-emerald-400 to-transparent"
              delayClass="pipeline-rail-sheen-delay-2"
            />

            {/* Tier 4: Final truthful state bar */}
            <StageTile
              stage={STAGES[5]!}
              active={activeId === STAGES[5]!.id}
              onSelect={() => setActiveId(STAGES[5]!.id)}
            >
              <div className="mt-2 flex flex-wrap items-center gap-1.5 font-mono text-[10px]">
                <span className="px-1.5 py-0.5 rounded bg-[#07070C] border border-[#1E1E28] text-[#A1A1B0]">queued</span>
                <span className="text-[#4B4B5B]" aria-hidden="true">→</span>
                <span className="px-1.5 py-0.5 rounded bg-[#07070C] border border-[#1E1E28] text-cyan-300">provider_accepted</span>
                <span className="text-[#4B4B5B]" aria-hidden="true">→</span>
                <span className="px-1.5 py-0.5 rounded bg-[#07070C] border border-emerald-800/60 text-emerald-400">delivered</span>
              </div>
            </StageTile>
          </div>
        </div>

        {/* Interactive detail footer */}
        <div className="px-4 sm:px-5 py-3 border-t border-[#1B1B25] bg-[#0A0A10] min-h-[60px] flex flex-col justify-center">
          <div className="flex items-center gap-2 text-[11px] font-mono">
            <span className={`font-semibold tabular-nums ${activeStage.textTone}`}>{activeStage.step}</span>
            <span className="text-white font-medium">{activeStage.title}</span>
          </div>
          <p className="text-[11.5px] text-[#9494A3] leading-snug mt-0.5">
            {activeStage.summary}
          </p>
        </div>
      </SpotlightCard>
    </div>
  );
}
