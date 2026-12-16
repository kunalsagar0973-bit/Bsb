import crypto from 'node:crypto';
import nodemailer from 'nodemailer';
import { decryptString, hmacSha256Hex, timingSafeEqualHex } from './crypto.ts';

export interface OutboundEmailPayload {
  messageId: string;
  idempotencyKey?: string | null;
  from: string;
  to: string[];
  cc?: string[];
  bcc?: string[];
  replyTo?: string | null;
  subject: string;
  html?: string | null;
  text?: string | null;
  headers?: Record<string, string>;
  dkim?: {
    domainName: string;
    keySelector: string;
    privateKeyEnc: string;
  } | null;
}

export interface ProviderSendResult {
  outcome: 'accepted' | 'retryable_error' | 'permanent_error';
  providerName: string;
  providerMessageId?: string;
  providerRequestId?: string;
  safeErrorCode?: string;
  diagnostic: string;
  retryAfterSeconds?: number;
}

export interface NormalizedDeliveryEvent {
  providerEventId: string;
  providerMessageId?: string;
  recipient?: string;
  eventType: 'provider_accepted' | 'delivered' | 'deferred' | 'bounced' | 'complained' | 'failed';
  diagnostic: string;
  occurredAt: Date;
}

export interface ProviderHealth {
  providerKey: 'smtp' | 'resend' | 'sandbox';
  displayName: string;
  configured: boolean;
  liveCapable: boolean;
  status: 'ready' | 'unconfigured' | 'sandbox_only';
  detail: string;
  requiredEnvVars: string[];
}

export interface EmailProvider {
  key: 'smtp' | 'resend' | 'sandbox';
  send(message: OutboundEmailPayload): Promise<ProviderSendResult>;
  verifyWebhook(headers: Record<string, string | string[] | undefined>, rawBody: string): boolean;
  parseWebhook(payload: unknown): NormalizedDeliveryEvent[];
  getHealth(): ProviderHealth;
}

class SmtpEmailProvider implements EmailProvider {
  key = 'smtp' as const;

  private isConfigured(): boolean {
    return Boolean(process.env['SMTP_HOST']?.trim());
  }

  private createTransport() {
    const host = process.env['SMTP_HOST']!.trim();
    const port = Number(process.env['SMTP_PORT'] || 587);
    const secure = process.env['SMTP_SECURE'] === 'true' || port === 465;
    const user = process.env['SMTP_USER']?.trim();
    const pass = process.env['SMTP_PASS']?.trim();
    return nodemailer.createTransport({
      host,
      port,
      secure,
      name: process.env['SMTP_HELO_DOMAIN']?.trim() || undefined,
      auth: user && pass ? { user, pass } : undefined,
      connectionTimeout: 10_000,
      greetingTimeout: 10_000,
      socketTimeout: 15_000,
    });
  }

  async verifyConnection(): Promise<{ ok: boolean; detail: string }> {
    if (!this.isConfigured()) {
      return {
        ok: false,
        detail: 'SMTP_HOST is not configured in server environment variables.',
      };
    }
    try {
      const transport = this.createTransport();
      await transport.verify();
      return {
        ok: true,
        detail: `SMTP handshake succeeded with ${process.env['SMTP_HOST']}:${process.env['SMTP_PORT'] || 587}.`,
      };
    } catch (err: unknown) {
      return {
        ok: false,
        detail: err instanceof Error ? err.message : 'SMTP verification failed.',
      };
    }
  }

  async send(message: OutboundEmailPayload): Promise<ProviderSendResult> {
    if (!this.isConfigured()) {
      return {
        outcome: 'permanent_error',
        providerName: 'smtp',
        safeErrorCode: 'SMTP_NOT_CONFIGURED',
        diagnostic: 'SMTP relay credentials (SMTP_HOST/SMTP_USER/SMTP_PASS) are not configured on the server.',
      };
    }
    try {
      const transport = this.createTransport();
      let dkimConfig: { domainName: string; keySelector: string; privateKey: string } | undefined;
      if (message.dkim) {
        try {
          dkimConfig = {
            domainName: message.dkim.domainName,
            keySelector: message.dkim.keySelector,
            privateKey: decryptString(message.dkim.privateKeyEnc),
          };
        } catch {
          // If server encryption key rotated, omit DKIM signing rather than crashing.
        }
      }
      const info = await transport.sendMail({
        from: message.from,
        to: message.to.join(', '),
        cc: message.cc?.length ? message.cc.join(', ') : undefined,
        bcc: message.bcc?.length ? message.bcc.join(', ') : undefined,
        replyTo: message.replyTo || undefined,
        subject: message.subject,
        html: message.html || undefined,
        text: message.text || undefined,
        headers: {
          'X-Varkyro-Message-Id': message.messageId,
          ...(message.headers ?? {}),
        },
        dkim: dkimConfig,
      });
      return {
        outcome: 'accepted',
        providerName: 'smtp',
        providerMessageId: info.messageId,
        diagnostic: `Upstream SMTP accepted submission (${info.response || '250 OK'}). Recipient mailbox delivery is tracked separately.`,
      };
    } catch (err: unknown) {
      const smtpErr = err as { responseCode?: number; code?: string; message?: string };
      const code = smtpErr.responseCode;
      const isRetryable =
        smtpErr.code === 'ETIMEDOUT' ||
        smtpErr.code === 'ECONNECTION' ||
        smtpErr.code === 'ESOCKET' ||
        (typeof code === 'number' && code >= 400 && code < 500);
      return {
        outcome: isRetryable ? 'retryable_error' : 'permanent_error',
        providerName: 'smtp',
        safeErrorCode: code ? `SMTP_${code}` : smtpErr.code || 'SMTP_ERROR',
        diagnostic: smtpErr.message || 'Upstream SMTP server rejected or failed the send request.',
        retryAfterSeconds: isRetryable ? 30 : undefined,
      };
    }
  }

  verifyWebhook(): boolean {
    return false;
  }

  parseWebhook(): NormalizedDeliveryEvent[] {
    return [];
  }

  getHealth(): ProviderHealth {
    const configured = this.isConfigured();
    return {
      providerKey: 'smtp',
      displayName: 'SMTP / TLS Relay',
      configured,
      liveCapable: configured,
      status: configured ? 'ready' : 'unconfigured',
      detail: configured
        ? `Configured host ${process.env['SMTP_HOST']}:${process.env['SMTP_PORT'] || 587}.`
        : 'Awaiting SMTP_HOST, SMTP_PORT, SMTP_USER, and SMTP_PASS server secrets.',
      requiredEnvVars: ['SMTP_HOST', 'SMTP_PORT', 'SMTP_USER', 'SMTP_PASS'],
    };
  }
}

class ResendEmailProvider implements EmailProvider {
  key = 'resend' as const;

  private isConfigured(): boolean {
    return Boolean(process.env['RESEND_API_KEY']?.trim());
  }

  async send(message: OutboundEmailPayload): Promise<ProviderSendResult> {
    const apiKey = process.env['RESEND_API_KEY']?.trim();
    if (!apiKey) {
      return {
        outcome: 'permanent_error',
        providerName: 'resend',
        safeErrorCode: 'RESEND_NOT_CONFIGURED',
        diagnostic: 'RESEND_API_KEY is not configured in server environment variables.',
      };
    }
    const controller = new AbortController();
    const timer = setTimeout(() => controller.abort(), 12_000);
    try {
      const res = await fetch('https://api.resend.com/emails', {
        method: 'POST',
        headers: {
          Authorization: `Bearer ${apiKey}`,
          'Content-Type': 'application/json',
          ...(message.idempotencyKey ? { 'Idempotency-Key': message.idempotencyKey } : {}),
        },
        body: JSON.stringify({
          from: message.from,
          to: message.to,
          cc: message.cc?.length ? message.cc : undefined,
          bcc: message.bcc?.length ? message.bcc : undefined,
          reply_to: message.replyTo || undefined,
          subject: message.subject,
          html: message.html || undefined,
          text: message.text || undefined,
          headers: {
            'X-Varkyro-Message-Id': message.messageId,
            ...(message.headers ?? {}),
          },
        }),
        signal: controller.signal,
      });
      const json = (await res.json().catch(() => ({}))) as { id?: string; message?: string; name?: string };
      if (res.ok && json.id) {
        return {
          outcome: 'accepted',
          providerName: 'resend',
          providerMessageId: json.id,
          providerRequestId: res.headers.get('x-request-id') ?? undefined,
          diagnostic: 'Resend API accepted submission. Awaiting signed provider webhook for delivery confirmation.',
        };
      }
      const retryable = res.status === 429 || res.status >= 500;
      const retryAfter = Number(res.headers.get('retry-after') || 0) || undefined;
      return {
        outcome: retryable ? 'retryable_error' : 'permanent_error',
        providerName: 'resend',
        safeErrorCode: json.name || `HTTP_${res.status}`,
        diagnostic: json.message || `Resend API returned HTTP ${res.status}.`,
        retryAfterSeconds: retryable ? retryAfter ?? 20 : undefined,
      };
    } catch (err: unknown) {
      return {
        outcome: 'retryable_error',
        providerName: 'resend',
        safeErrorCode: 'PROVIDER_NETWORK_ERROR',
        diagnostic: err instanceof Error ? err.message : 'Network error calling Resend API.',
        retryAfterSeconds: 20,
      };
    } finally {
      clearTimeout(timer);
    }
  }

  verifyWebhook(headers: Record<string, string | string[] | undefined>, rawBody: string): boolean {
    const secret = process.env['RESEND_WEBHOOK_SECRET']?.trim();
    if (!secret) return false;
    const sigHeader = String(headers['svix-signature'] ?? headers['x-resend-signature'] ?? '');
    const svixId = String(headers['svix-id'] ?? '');
    const svixTs = String(headers['svix-timestamp'] ?? '');
    if (!sigHeader) return false;
    if (svixId && svixTs && secret.startsWith('whsec_')) {
      const tsSeconds = Number(svixTs);
      const nowSeconds = Math.floor(Date.now() / 1000);
      if (!Number.isFinite(tsSeconds) || Math.abs(nowSeconds - tsSeconds) > 300) {
        return false;
      }
      const keyBytes = Buffer.from(secret.slice(6), 'base64');
      const expected = crypto
        .createHmac('sha256', keyBytes)
        .update(`${svixId}.${svixTs}.${rawBody}`)
        .digest('base64');
      return sigHeader
        .split(' ')
        .map((part) => part.replace(/^v1,/, ''))
        .some((candidate) => {
          const a = Buffer.from(candidate, 'utf8');
          const b = Buffer.from(expected, 'utf8');
          return a.length === b.length && crypto.timingSafeEqual(a, b);
        });
    }
    const expectedHex = hmacSha256Hex(secret, rawBody);
    return timingSafeEqualHex(sigHeader.replace(/^sha256=/, ''), expectedHex);
  }

  parseWebhook(payload: unknown): NormalizedDeliveryEvent[] {
    if (!payload || typeof payload !== 'object') return [];
    const body = payload as {
      type?: string;
      created_at?: string;
      data?: { email_id?: string; to?: string[]; bounce?: { message?: string } };
    };
    const typeMap: Record<string, NormalizedDeliveryEvent['eventType']> = {
      'email.sent': 'provider_accepted',
      'email.delivered': 'delivered',
      'email.delivery_delayed': 'deferred',
      'email.bounced': 'bounced',
      'email.complained': 'complained',
      'email.failed': 'failed',
    };
    const mapped = body.type ? typeMap[body.type] : undefined;
    if (!mapped || !body.data?.email_id) return [];
    return [
      {
        providerEventId: `${body.data.email_id}:${body.type}:${body.created_at ?? Date.now()}`,
        providerMessageId: body.data.email_id,
        recipient: body.data.to?.[0],
        eventType: mapped,
        diagnostic: body.data.bounce?.message || `Normalized from Resend event ${body.type}.`,
        occurredAt: body.created_at ? new Date(body.created_at) : new Date(),
      },
    ];
  }

  getHealth(): ProviderHealth {
    const configured = this.isConfigured();
    return {
      providerKey: 'resend',
      displayName: 'Resend HTTPS API',
      configured,
      liveCapable: configured,
      status: configured ? 'ready' : 'unconfigured',
      detail: configured
        ? 'API key configured on server.'
        : 'Awaiting RESEND_API_KEY (and optional RESEND_WEBHOOK_SECRET) server secrets.',
      requiredEnvVars: ['RESEND_API_KEY', 'RESEND_WEBHOOK_SECRET'],
    };
  }
}

class SandboxEmailProvider implements EmailProvider {
  key = 'sandbox' as const;

  async send(message: OutboundEmailPayload): Promise<ProviderSendResult> {
    return {
      outcome: 'accepted',
      providerName: 'sandbox',
      providerMessageId: `sbx_${crypto.randomUUID().replace(/-/g, '')}`,
      diagnostic:
        'Captured by VARKYRO local sandbox (test environment). No external SMTP connection or recipient MX delivery was attempted.',
    };
  }

  verifyWebhook(): boolean {
    return false;
  }

  parseWebhook(): NormalizedDeliveryEvent[] {
    return [];
  }

  getHealth(): ProviderHealth {
    return {
      providerKey: 'sandbox',
      displayName: 'VARKYRO Test Sandbox',
      configured: true,
      liveCapable: false,
      status: 'sandbox_only',
      detail: 'Captures test-environment submissions locally without sending external mail or claiming inbox delivery.',
      requiredEnvVars: [],
    };
  }
}

export const smtpProvider = new SmtpEmailProvider();
export const resendProvider = new ResendEmailProvider();
export const sandboxProvider = new SandboxEmailProvider();

export const providerRegistry: Record<'smtp' | 'resend' | 'sandbox', EmailProvider> = {
  smtp: smtpProvider,
  resend: resendProvider,
  sandbox: sandboxProvider,
};

export function getAllProviderHealth(): ProviderHealth[] {
  return [smtpProvider.getHealth(), resendProvider.getHealth(), sandboxProvider.getHealth()];
}

export function selectDeliveryProvider(
  environment: 'test' | 'live',
  disabledKeys: Set<string>,
  preferredOrder: Array<'smtp' | 'resend'> = ['resend', 'smtp'],
): EmailProvider | null {
  if (environment === 'test') {
    return disabledKeys.has('sandbox') ? null : sandboxProvider;
  }
  for (const key of preferredOrder) {
    if (disabledKeys.has(key)) continue;
    const provider = providerRegistry[key];
    if (provider.getHealth().configured) {
      return provider;
    }
  }
  return null;
}
