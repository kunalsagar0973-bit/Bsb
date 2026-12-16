import React, { useMemo, useState } from 'react';
import DOMPurify from 'dompurify';
import { Check, Copy } from 'lucide-react';

// Brand mark: strictly a single white diagonal slash "/" — never a full V symbol.
export function BrandMark({ className = 'w-4 h-5' }: { className?: string }) {
  return (
    <svg
      viewBox="0 0 16 20"
      fill="none"
      aria-hidden="true"
      className={className}
    >
      <line
        x1="4.5"
        y1="17.5"
        x2="11.5"
        y2="2.5"
        stroke="currentColor"
        strokeWidth="2.1"
        strokeLinecap="round"
      />
    </svg>
  );
}

export function BrandLockup({ className = '' }: { className?: string }) {
  return (
    <span className={`inline-flex items-center gap-2 font-display font-bold tracking-[0.14em] text-[#FAFAFA] whitespace-nowrap shrink-0 ${className}`}>
      <BrandMark className="w-3.5 h-5 text-white shrink-0" />
      <span>VARKYRO</span>
    </span>
  );
}

// Accessible, zero-pill semantic status text (color paired with explicit label)
export function StatusLabel({ status, className = '' }: { status: string; className?: string }) {
  const normalized = status.toLowerCase();
  let tone = 'text-[#A1A1AA]';
  if (
    [
      'verified',
      'pass',
      'delivered',
      'succeeded',
      'completed',
      'operational',
      'active',
      'paid',
      'published',
      'subscribed',
      'implemented',
      'ready',
      'low',
      'resolved',
      'verified compatibility',
    ].includes(normalized)
  ) {
    tone = 'text-emerald-400';
  } else if (['preview', 'demo', 'sample', 'preview_data'].includes(normalized)) {
    tone = 'text-cyan-300';
  } else if (
    [
      'pending',
      'queued',
      'processing',
      'provider_accepted',
      'deferred',
      'warning',
      'scheduled',
      'retry_scheduled',
      'paused',
      'draft',
      'beta',
      'degraded',
      'awaiting_configuration',
      'not_configured',
      'awaiting external setup',
      'awaiting credentials',
      'awaiting_provider',
      'sandbox_only',
      'medium',
      'sending',
      'investigating',
      'identified',
      'monitoring',
      'invited',
      'verified_ephemeral',
      'maintenance',
    ].includes(normalized)
  ) {
    tone = 'text-amber-400';
  } else if (
    [
      'failed',
      'fail',
      'bounced',
      'complained',
      'dead_letter',
      'revoked',
      'suspended',
      'major_outage',
      'partial_outage',
      'unsubscribed',
      'high',
      'error',
      'refunded',
      'disputed',
      'unavailable',
    ].includes(normalized)
  ) {
    tone = 'text-red-400';
  }

  const label = status
    .replace(/_/g, ' ')
    .replace(/\b\w/g, (ch) => ch.toUpperCase());

  return (
    <span className={`text-xs font-medium whitespace-nowrap ${tone} ${className}`}>
      {label}
    </span>
  );
}

export function CopyButton({ value, label = 'Copy', className = '' }: { value: string; label?: string; className?: string }) {
  const [copied, setCopied] = useState(false);
  const handleCopy = async () => {
    try {
      await navigator.clipboard.writeText(value);
      setCopied(true);
      setTimeout(() => setCopied(false), 1800);
    } catch {
      // Fallback ignored if clipboard blocked
    }
  };
  return (
    <button
      type="button"
      onClick={handleCopy}
      className={`inline-flex items-center gap-1.5 text-xs text-[#A1A1AA] hover:text-white border border-[#242429] hover:border-[#3F3F46] px-2.5 py-1.5 rounded-md transition-colors whitespace-nowrap shrink-0 cursor-pointer ${className}`}
      aria-label={`Copy ${label}`}
    >
      {copied ? <Check className="w-3.5 h-3.5 text-emerald-400" /> : <Copy className="w-3.5 h-3.5" />}
      <span>{copied ? 'Copied' : label}</span>
    </button>
  );
}

// Sandboxed iframe for untrusted HTML emails (scripts/forms/same-origin completely disabled)
export function SafeHtmlFrame({ html, className = 'w-full h-80' }: { html: string; className?: string }) {
  const srcDoc = useMemo(() => {
    const clean = DOMPurify.sanitize(html, {
      USE_PROFILES: { html: true },
      FORBID_TAGS: ['script', 'iframe', 'object', 'embed', 'form', 'input', 'button', 'style'],
      FORBID_ATTR: ['onerror', 'onload', 'onclick', 'onmouseover', 'srcset'],
    });
    return `<!doctype html><html><head><meta charset="utf-8" /><style>body{margin:0;padding:20px;font-family:-apple-system,BlinkMacSystemFont,'Segoe UI',sans-serif;font-size:14px;line-height:1.6;color:#111113;background:#ffffff;word-break:break-word;}img{max-width:100%;height:auto;}a{color:#050505;}</style></head><body>${clean}</body></html>`;
  }, [html]);

  return (
    <iframe
      title="Email preview"
      sandbox=""
      srcDoc={srcDoc}
      className={`bg-white border border-[#222226] rounded-md ${className}`}
    />
  );
}

export function formatDateTime(value?: string | Date | null): string {
  if (!value) return '—';
  const d = typeof value === 'string' ? new Date(value) : value;
  if (Number.isNaN(d.getTime())) return '—';
  return d.toLocaleString(undefined, {
    year: 'numeric',
    month: 'short',
    day: '2-digit',
    hour: '2-digit',
    minute: '2-digit',
  });
}

export function formatBytes(bytes: number): string {
  if (bytes < 1024) return `${bytes} B`;
  if (bytes < 1024 * 1024) return `${(bytes / 1024).toFixed(1)} KB`;
  return `${(bytes / (1024 * 1024)).toFixed(2)} MB`;
}
