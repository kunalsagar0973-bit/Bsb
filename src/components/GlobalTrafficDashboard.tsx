import React, { useCallback, useEffect, useRef, useState } from 'react';
import { ArrowRight, Eye, Info, RefreshCw } from 'lucide-react';
import { GLOBAL_DATA_ROUTES, TRAFFIC_RANGES, type TrafficRange } from '../shared/geo-data';
import { getPreviewTraffic } from '../shared/preview-data';
import { fetchJsonWithTimeout } from '../lib/http';
import { StatusLabel, formatBytes } from './BrandMark';
import { SpotlightCard, type SpotlightAccent } from './SpotlightCard';

interface CorridorMetric {
  id: string;
  label: string;
  regionCode: string;
  featured: boolean;
  messages: number;
  bytesTransferred: number;
  success: number;
  failure: number;
  status: 'active' | 'ready' | 'awaiting_provider' | 'preview';
}

interface TrafficPayload {
  source: string;
  databaseConnected?: boolean;
  range: TrafficRange;
  generatedAt: string;
  liveProviderConfigured: boolean;
  totals: {
    dataTransferBytes: number;
    messages: number;
    inboundMessages: number;
    attachments: number;
    messagesAndFiles: number;
    activeRoutes: number;
    configuredRoutes: number;
    success: number;
    delivered: number;
    providerAccepted: number;
    failure: number;
    bounced: number;
    failed: number;
    complained: number;
  };
  corridors: CorridorMetric[];
}

interface GlobalTrafficDashboardProps {
  activeRouteId: string | null;
  onSelectRoute: (routeId: string | null) => void;
}

const CORRIDOR_DOT_TONE: Record<string, string> = {
  'IN-US': 'bg-sky-400',
  'IN-SA': 'bg-emerald-400',
  'IN-JP': 'bg-purple-400',
  'IN-GB': 'bg-blue-400',
  'IN-AE': 'bg-cyan-400',
  'IN-PK': 'bg-teal-400',
  'IN-SG': 'bg-indigo-400',
  'IN-DE': 'bg-violet-400',
};

export function GlobalTrafficDashboard({ activeRouteId, onSelectRoute }: GlobalTrafficDashboardProps) {
  const [range, setRange] = useState<TrafficRange>('24h');
  const [data, setData] = useState<TrafficPayload | null>(null);
  const [loading, setLoading] = useState(true);
  const [dbUnavailable, setDbUnavailable] = useState(false);
  const [manualPreview, setManualPreview] = useState(false);
  const controllerRef = useRef<AbortController | null>(null);

  const loadTraffic = useCallback(async (targetRange: TrafficRange) => {
    controllerRef.current?.abort();
    const controller = new AbortController();
    controllerRef.current = controller;
    setLoading(true);

    const res = await fetchJsonWithTimeout<TrafficPayload>(
      `/api/public/traffic?range=${encodeURIComponent(targetRange)}`,
      { signal: controller.signal },
      8_000,
    );

    if (controller.signal.aborted) return;

    const isLive =
      res.ok &&
      res.data !== null &&
      res.data.source !== 'unavailable' &&
      res.data.databaseConnected !== false &&
      Boolean(res.data.totals) &&
      Array.isArray(res.data.corridors);

    if (isLive && res.data) {
      setData(res.data);
      setDbUnavailable(false);
    } else {
      setData(null);
      setDbUnavailable(true);
    }
    setLoading(false);
  }, []);

  useEffect(() => {
    void loadTraffic(range);
    return () => controllerRef.current?.abort();
  }, [range, loadTraffic]);

  const isPreview = !loading && (dbUnavailable || manualPreview);
  const displayData: TrafficPayload | null = isPreview ? getPreviewTraffic(range) : data;
  const totals = displayData?.totals;

  const corridors: CorridorMetric[] =
    displayData?.corridors ??
    GLOBAL_DATA_ROUTES.map((r) => ({
      id: r.id,
      label: r.label,
      regionCode: r.regionCode,
      featured: r.featured,
      messages: 0,
      bytesTransferred: 0,
      success: 0,
      failure: 0,
      status: 'awaiting_provider',
    }));

  const failureCount = totals?.failure ?? 0;
  const successCount = totals?.success ?? 0;
  const isEmptyConnected = !loading && !dbUnavailable && (data?.totals?.messagesAndFiles ?? 0) === 0;

  const cards: Array<{ label: string; value: string; sub: string; tone: string; accent: SpotlightAccent }> = [
    {
      label: 'Data Transfer',
      value: formatBytes(totals?.dataTransferBytes ?? 0),
      sub: isPreview ? 'Illustrative sample bytes' : 'Measured payload bytes',
      tone: 'text-white',
      accent: 'cyan',
    },
    {
      label: 'Messages / Files',
      value: (totals?.messagesAndFiles ?? 0).toLocaleString(),
      sub: `${(totals?.messages ?? 0).toLocaleString()} outbound · ${(totals?.inboundMessages ?? 0).toLocaleString()} inbound · ${(totals?.attachments ?? 0).toLocaleString()} files`,
      tone: 'text-white',
      accent: 'blue',
    },
    {
      label: 'Routes',
      value: `${totals?.activeRoutes ?? 0} / ${totals?.configuredRoutes ?? GLOBAL_DATA_ROUTES.length}`,
      sub: isPreview ? 'Illustrative sample corridors' : 'Corridors with live events',
      tone: 'text-cyan-300',
      accent: 'purple',
    },
    {
      label: 'Success',
      value: successCount.toLocaleString(),
      sub: `${(totals?.delivered ?? 0).toLocaleString()} delivered · ${(totals?.providerAccepted ?? 0).toLocaleString()} accepted`,
      tone: successCount > 0 ? 'text-emerald-400' : 'text-white',
      accent: 'emerald',
    },
    {
      label: 'Failure',
      value: failureCount.toLocaleString(),
      sub: `${(totals?.bounced ?? 0).toLocaleString()} bounced · ${(totals?.failed ?? 0).toLocaleString()} failed · ${(totals?.complained ?? 0).toLocaleString()} complained`,
      tone: failureCount > 0 ? 'text-rose-400' : 'text-white',
      accent: 'blue',
    },
  ];

  return (
    <div className="space-y-4">
      <div className="flex flex-wrap items-center justify-between gap-3">
        <div className="space-y-0.5">
          <h3 className="text-base font-semibold text-white">
            {isPreview ? 'Traffic Dashboard (Preview Data)' : 'Real Traffic Dashboard'}
          </h3>
          <p className="text-xs text-[#8B8B94]">
            {isPreview
              ? 'Illustrative demo data shown for layout preview — not live or real production traffic.'
              : 'Direct PostgreSQL aggregates for the selected time window — never synthetic counters or hardcoded caps.'}
          </p>
        </div>

        <div className="flex flex-wrap items-center gap-2">
          {isEmptyConnected && (
            <button
              type="button"
              onClick={() => setManualPreview((prev) => !prev)}
              className="inline-flex items-center gap-1.5 px-3 py-1.5 min-h-[32px] text-xs font-medium rounded-md bg-[#0E0E14] border border-cyan-500/35 text-cyan-200 hover:border-cyan-400/70 hover:text-white transition-colors cursor-pointer"
            >
              <Eye className="w-3.5 h-3.5" />
              <span>{manualPreview ? 'Show live (0)' : 'View sample preview'}</span>
            </button>
          )}
          <div
            role="tablist"
            aria-label="Traffic time range"
            className="inline-flex items-center p-0.5 rounded-md bg-[#0E0E12] border border-[#222229]"
          >
            {TRAFFIC_RANGES.map((item) => (
              <button
                key={item.id}
                type="button"
                role="tab"
                aria-selected={range === item.id}
                onClick={() => setRange(item.id)}
                className={`px-2.5 py-1 text-xs font-mono rounded-sm transition-colors cursor-pointer ${
                  range === item.id ? 'bg-white text-[#050505] font-semibold' : 'text-[#A1A1AA] hover:text-white'
                }`}
              >
                {item.label}
              </button>
            ))}
          </div>
          <button
            type="button"
            onClick={() => void loadTraffic(range)}
            disabled={loading}
            aria-label="Refresh traffic metrics"
            className="w-8 h-8 inline-flex items-center justify-center rounded-md bg-[#0E0E12] border border-[#222229] text-[#A1A1AA] hover:text-white disabled:opacity-50 cursor-pointer"
          >
            <RefreshCw className={`w-3.5 h-3.5 ${loading ? 'animate-spin' : ''}`} />
          </button>
        </div>
      </div>

      {isPreview && (
        <div
          role="status"
          className="px-4 py-3 text-xs text-cyan-100 bg-cyan-950/20 border border-cyan-500/35 rounded-lg flex flex-wrap items-center justify-between gap-3"
        >
          <div className="flex items-start gap-2.5 min-w-0 flex-1">
            <Info className="w-4 h-4 text-cyan-300 shrink-0 mt-0.5" aria-hidden="true" />
            <p className="leading-relaxed">
              <strong className="font-semibold text-white">Preview / Demo Data</strong> —{' '}
              {dbUnavailable
                ? 'Database or API is currently not connected. Showing illustrative sample figures only (not live traffic). Real data loads automatically once PostgreSQL is connected.'
                : 'You are viewing illustrative sample figures (not live traffic). Your connected PostgreSQL database currently has 0 events in this window.'}
            </p>
          </div>
          {dbUnavailable ? (
            <button
              type="button"
              onClick={() => void loadTraffic(range)}
              className="px-3 py-1.5 text-xs font-medium text-white bg-cyan-500/15 border border-cyan-400/50 hover:bg-cyan-500/25 rounded-md whitespace-nowrap shrink-0 cursor-pointer"
            >
              Retry live connection
            </button>
          ) : (
            <button
              type="button"
              onClick={() => setManualPreview(false)}
              className="px-3 py-1.5 text-xs font-medium text-white bg-cyan-500/15 border border-cyan-400/50 hover:bg-cyan-500/25 rounded-md whitespace-nowrap shrink-0 cursor-pointer"
            >
              Back to live data
            </button>
          )}
        </div>
      )}

      <div className="grid grid-cols-2 md:grid-cols-3 lg:grid-cols-5 gap-3.5">
        {cards.map((card) => (
          <SpotlightCard
            key={card.label}
            accent={card.accent}
            className="p-4 sm:p-5 rounded-xl bg-[#09090D] border border-[#1E1E26] flex flex-col justify-between gap-2 min-w-0"
          >
            <div className="flex items-center justify-between gap-2">
              <span className="text-xs text-[#90909C]">{card.label}</span>
              {isPreview && <span className="font-mono text-[10px] text-cyan-300/85">Demo</span>}
            </div>
            {loading ? (
              <div className="h-7 w-20 rounded-md skeleton-shimmer my-0.5" aria-hidden="true" />
            ) : (
              <div className={`font-mono text-xl sm:text-2xl font-semibold tabular-nums truncate ${card.tone}`}>
                {card.value}
              </div>
            )}
            <div className="text-[11px] text-[#747482] leading-snug" title={loading ? 'Loading metrics' : card.sub}>
              {loading ? 'Querying PostgreSQL…' : card.sub}
            </div>
          </SpotlightCard>
        ))}
      </div>

      <div className="rgb-card rounded-lg bg-[#0A0A0C] border border-[#1E1E24] overflow-hidden">
        <div className="px-4 py-3 border-b border-[#1A1A20] flex flex-wrap items-center justify-between gap-2">
          <div className="flex items-center gap-2.5">
            <span className="text-xs font-medium text-white">
              Global Data Corridors (click a route to focus on globe)
            </span>
            {isPreview && (
              <span className="font-mono text-[10px] text-cyan-300">Preview / Demo</span>
            )}
          </div>
          {activeRouteId && (
            <button
              type="button"
              onClick={() => onSelectRoute(null)}
              className="text-xs text-cyan-300 hover:text-white cursor-pointer"
            >
              Clear selection
            </button>
          )}
        </div>
        <div className="overflow-x-auto">
          <table className="w-full text-left text-xs">
            <thead className="bg-[#0D0D10] text-[#8B8B94] border-b border-[#1A1A20]">
              <tr>
                <th className="px-4 py-2.5 font-medium">Route</th>
                <th className="px-4 py-2.5 font-medium hidden sm:table-cell">Regions</th>
                <th className="px-4 py-2.5 font-medium text-right">Messages</th>
                <th className="px-4 py-2.5 font-medium text-right">Transfer</th>
                <th className="px-4 py-2.5 font-medium text-right">Success</th>
                <th className="px-4 py-2.5 font-medium text-right">Failure</th>
                <th className="px-4 py-2.5 font-medium text-right">Status</th>
              </tr>
            </thead>
            <tbody className="divide-y divide-[#16161C]">
              {corridors.map((c) => {
                const selected = activeRouteId === c.id;
                return (
                  <tr
                    key={c.id}
                    onClick={() => onSelectRoute(selected ? null : c.id)}
                    className={`cursor-pointer transition-colors ${
                      selected ? 'bg-[#161822]' : 'hover:bg-[#101015]'
                    }`}
                  >
                    <td className="px-4 py-2.5 font-medium text-white whitespace-nowrap">
                      <span className="inline-flex items-center gap-2">
                        <span
                          className={`w-2 h-2 rounded-full shrink-0 ${CORRIDOR_DOT_TONE[c.id] ?? 'bg-cyan-400'}`}
                          aria-hidden="true"
                        />
                        <span>{c.label}</span>
                        {selected && <ArrowRight className="w-3 h-3 text-cyan-300" />}
                      </span>
                    </td>
                    <td className="px-4 py-2.5 font-mono text-[11px] text-[#7A7A86] hidden sm:table-cell whitespace-nowrap">
                      {c.regionCode}
                    </td>
                    <td className="px-4 py-2.5 font-mono text-right text-[#D4D4D8] tabular-nums">
                      {loading ? '—' : c.messages.toLocaleString()}
                    </td>
                    <td className="px-4 py-2.5 font-mono text-right text-[#D4D4D8] tabular-nums whitespace-nowrap">
                      {loading ? '—' : formatBytes(c.bytesTransferred)}
                    </td>
                    <td
                      className={`px-4 py-2.5 font-mono text-right tabular-nums ${
                        c.success > 0 ? 'text-emerald-400' : 'text-[#7A7A86]'
                      }`}
                    >
                      {loading ? '—' : c.success.toLocaleString()}
                    </td>
                    <td
                      className={`px-4 py-2.5 font-mono text-right tabular-nums ${
                        c.failure > 0 ? 'text-rose-400' : 'text-[#7A7A86]'
                      }`}
                    >
                      {loading ? '—' : c.failure.toLocaleString()}
                    </td>
                    <td className="px-4 py-2.5 text-right">
                      <StatusLabel status={c.status} />
                    </td>
                  </tr>
                );
              })}
            </tbody>
          </table>
        </div>
        <div className="px-4 py-2.5 border-t border-[#16161C] bg-[#08080A] flex flex-wrap items-center justify-between gap-2 text-[11px] text-[#71717A]">
          <span>
            {isPreview
              ? dbUnavailable
                ? `Source: Preview / Demo Data (${range} window) — waiting for PostgreSQL connection.`
                : `Source: Preview / Demo Data (${range} window) — not live traffic.`
              : !loading && (totals?.messagesAndFiles ?? 0) === 0
                ? 'Connected to PostgreSQL · No events recorded in this window yet.'
                : `Source: PostgreSQL live aggregates (GET /api/public/traffic?range=${range}).`}
          </span>
          <span>
            {isPreview
              ? 'Demo preview only'
              : data?.liveProviderConfigured
                ? 'Live provider configured'
                : 'Sandbox mode · configure SMTP or Resend for live external delivery'}
          </span>
        </div>
      </div>
    </div>
  );
}
