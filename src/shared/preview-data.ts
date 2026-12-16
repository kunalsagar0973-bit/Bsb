import { GLOBAL_DATA_ROUTES, type TrafficRange } from './geo-data.ts';

export interface PreviewCorridorMetric {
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

export interface PreviewTrafficPayload {
  source: 'preview_demo';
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
  corridors: PreviewCorridorMetric[];
}

export interface PreviewStatsPayload {
  source: 'preview_demo';
  users: number;
  workspaces: number;
  verifiedDomains: number;
  totalMessages: number;
  byState: Record<string, number>;
}

const RANGE_MULTIPLIER: Record<TrafficRange, number> = {
  '1h': 1,
  '24h': 14,
  '7d': 82,
  '30d': 310,
  all: 1180,
};

const BASE_CORRIDOR_WEIGHTS: Record<string, { messages: number; avgBytes: number; failRate: number }> = {
  'IN-US': { messages: 420, avgBytes: 18_400, failRate: 0.008 },
  'IN-SA': { messages: 210, avgBytes: 15_200, failRate: 0.011 },
  'IN-JP': { messages: 185, avgBytes: 16_900, failRate: 0.006 },
  'IN-GB': { messages: 290, avgBytes: 17_600, failRate: 0.007 },
  'IN-AE': { messages: 260, avgBytes: 14_800, failRate: 0.009 },
  'IN-PK': { messages: 140, avgBytes: 13_400, failRate: 0.014 },
  'IN-SG': { messages: 245, avgBytes: 16_100, failRate: 0.005 },
  'IN-DE': { messages: 195, avgBytes: 17_200, failRate: 0.006 },
};

/**
 * Deterministic, clearly labeled illustrative sample dataset used ONLY when
 * PostgreSQL/API connectivity is unavailable or when a visitor explicitly opens
 * the sample preview on an empty deployment. Never represent as live/real data.
 */
export function getPreviewTraffic(range: TrafficRange): PreviewTrafficPayload {
  const mult = RANGE_MULTIPLIER[range] ?? 14;
  let totalMessages = 0;
  let totalBytes = 0;
  let totalSuccess = 0;
  let totalFailure = 0;

  const corridors: PreviewCorridorMetric[] = GLOBAL_DATA_ROUTES.map((route) => {
    const w = BASE_CORRIDOR_WEIGHTS[route.id] ?? { messages: 120, avgBytes: 15_000, failRate: 0.01 };
    const messages = Math.round(w.messages * mult);
    const failure = Math.max(0, Math.round(messages * w.failRate));
    const success = Math.max(0, messages - failure);
    const bytesTransferred = messages * w.avgBytes;

    totalMessages += messages;
    totalBytes += bytesTransferred;
    totalSuccess += success;
    totalFailure += failure;

    return {
      id: route.id,
      label: route.label,
      regionCode: route.regionCode,
      featured: route.featured,
      messages,
      bytesTransferred,
      success,
      failure,
      status: 'preview',
    };
  });

  const inboundMessages = Math.round(totalMessages * 0.06);
  const attachments = Math.round(inboundMessages * 0.35);
  const delivered = Math.round(totalSuccess * 0.91);
  const providerAccepted = Math.max(0, totalSuccess - delivered);
  const bounced = Math.round(totalFailure * 0.62);
  const complained = Math.max(0, Math.round(totalFailure * 0.06));
  const failed = Math.max(0, totalFailure - bounced - complained);

  return {
    source: 'preview_demo',
    range,
    generatedAt: new Date().toISOString(),
    liveProviderConfigured: false,
    totals: {
      dataTransferBytes: totalBytes + inboundMessages * 24_000,
      messages: totalMessages,
      inboundMessages,
      attachments,
      messagesAndFiles: totalMessages + inboundMessages + attachments,
      activeRoutes: corridors.length,
      configuredRoutes: GLOBAL_DATA_ROUTES.length,
      success: totalSuccess,
      delivered,
      providerAccepted,
      failure: totalFailure,
      bounced,
      failed,
      complained,
    },
    corridors,
  };
}

export function getPreviewStats(): PreviewStatsPayload {
  return {
    source: 'preview_demo',
    users: 1240,
    workspaces: 486,
    verifiedDomains: 312,
    totalMessages: 2_295_100,
    byState: {
      accepted_by_api: 420,
      queued: 1_180,
      processing: 340,
      provider_accepted: 184_600,
      delivered: 2_090_420,
      deferred: 2_190,
      bounced: 9_840,
      complained: 410,
      failed: 5_700,
      cancelled: 0,
    },
  };
}
