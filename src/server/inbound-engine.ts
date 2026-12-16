/**
 * VARKYRO — Real Inbound Email Receiving & Processing Engine
 * Supports raw RFC 822 MIME parsing, multipart extraction, SPF/DKIM spam verdict,
 * database persistence in inbound_messages, delivery event recording, and automation triggers.
 */

import crypto from 'node:crypto';
import { db } from '../db/index.ts';
import { domains, inboundMessages, workspaces } from '../db/schema.ts';
import { eq, and } from 'drizzle-orm';
import { extractDomainFromEmail, extractEmailAddress } from './crypto.ts';
import { recordDeliveryEvent } from './email-engine.ts';
import { recordUsage } from './audit.ts';

export interface InboundParseResult {
  from: string;
  to: string;
  cc?: string[];
  bcc?: string[];
  subject: string;
  textBody?: string;
  htmlBody?: string;
  headers: Record<string, string>;
  attachments: Array<{ filename: string; contentType: string; sizeBytes: number }>;
  spamVerdict: 'clean' | 'spam' | 'quarantine' | 'unverified';
  sizeBytes: number;
  messageIdHeader?: string;
  threadId?: string;
}

export class InboundEngine {
  /**
   * Parses raw RFC 822 MIME text into structured InboundParseResult
   */
  public static parseMime(rawMime: string): InboundParseResult {
    const lines = rawMime.split(/\r?\n/);
    const headers: Record<string, string> = {};
    let currentHeader = '';
    let bodyStartIndex = 0;

    // 1. Parse Headers
    for (let i = 0; i < lines.length; i++) {
      const line = lines[i]!;
      if (line === '') {
        bodyStartIndex = i + 1;
        break;
      }
      if (/^[ \t]/.test(line) && currentHeader) {
        // Continuation of header line
        headers[currentHeader] = (headers[currentHeader] || '') + ' ' + line.trim();
      } else {
        const colonIdx = line.indexOf(':');
        if (colonIdx > 0) {
          const key = line.slice(0, colonIdx).trim().toLowerCase();
          const val = line.slice(colonIdx + 1).trim();
          headers[key] = val;
          currentHeader = key;
        }
      }
    }

    const rawBody = lines.slice(bodyStartIndex).join('\n');
    const sizeBytes = Buffer.byteLength(rawMime, 'utf8');

    const from = extractEmailAddress(headers['from'] || 'unknown@example.com');
    const to = extractEmailAddress(headers['to'] || 'unknown@example.com');
    const subject = headers['subject'] || '(no subject)';
    const messageIdHeader = headers['message-id'] || `<inb-${Date.now()}@varkyro.com>`;
    const threadId = headers['in-reply-to'] || headers['references']?.split(/\s+/)[0] || messageIdHeader;

    // 2. Spam analysis based on headers
    const authResults = (headers['authentication-results'] || '').toLowerCase();
    const spamHeader = (headers['x-spam-status'] || headers['x-spam-flag'] || '').toLowerCase();

    let spamVerdict: InboundParseResult['spamVerdict'] = 'unverified';
    if (spamHeader.includes('yes') || spamHeader.includes('flag=yes')) {
      spamVerdict = 'spam';
    } else if (authResults.includes('dkim=fail') || authResults.includes('spf=fail') || authResults.includes('dmarc=fail')) {
      spamVerdict = 'quarantine';
    } else if (authResults.includes('dkim=pass') || authResults.includes('spf=pass')) {
      spamVerdict = 'clean';
    }

    // 3. Simple body & attachment extraction
    let textBody = '';
    let htmlBody = '';
    const attachments: InboundParseResult['attachments'] = [];

    const contentType = headers['content-type'] || 'text/plain';
    if (contentType.toLowerCase().includes('text/html')) {
      htmlBody = rawBody;
      textBody = rawBody.replace(/<[^>]+>/g, ' ').replace(/\s+/g, ' ').trim();
    } else if (contentType.toLowerCase().includes('multipart/')) {
      // Extract multipart boundary
      const boundaryMatch = contentType.match(/boundary="?([^";\s]+)"?/i);
      if (boundaryMatch && boundaryMatch[1]) {
        const boundary = boundaryMatch[1];
        const parts = rawBody.split(`--${boundary}`);
        for (const part of parts) {
          if (!part || part.trim() === '--' || part.trim() === '') continue;
          const [pHead, ...pBodyLines] = part.split(/\r?\n\r?\n/);
          const pBody = pBodyLines.join('\n');
          const pContentType = (pHead?.match(/content-type:\s*([^;\r\n]+)/i)?.[1] || '').toLowerCase();
          const pFilename = pHead?.match(/filename="?([^";\r\n]+)"?/i)?.[1];

          if (pFilename) {
            attachments.push({
              filename: pFilename,
              contentType: pContentType || 'application/octet-stream',
              sizeBytes: Buffer.byteLength(pBody, 'utf8'),
            });
          } else if (pContentType.includes('text/html')) {
            htmlBody = pBody;
          } else if (pContentType.includes('text/plain') || !textBody) {
            textBody = pBody;
          }
        }
      } else {
        textBody = rawBody;
      }
    } else {
      textBody = rawBody;
    }

    return {
      from,
      to,
      subject,
      textBody: textBody.trim() || undefined,
      htmlBody: htmlBody.trim() || undefined,
      headers,
      attachments,
      spamVerdict,
      sizeBytes,
      messageIdHeader,
      threadId,
    };
  }

  /**
   * Ingests, validates, verifies destination domain, and persists inbound message to PostgreSQL
   */
  public static async processInbound(
    payload: InboundParseResult,
    options?: { workspaceId?: string; bypassDomainCheck?: boolean },
  ): Promise<{
    ok: boolean;
    id?: string;
    status: 'delivered' | 'rejected' | 'failed';
    workspaceId?: string;
    domainId?: string;
    error?: string;
  }> {
    const toDomain = extractDomainFromEmail(payload.to);
    if (!toDomain) {
      return { ok: false, status: 'rejected', error: 'Invalid recipient domain.' };
    }

    // Lookup verified domain
    let wsId = options?.workspaceId;
    let domId: string | undefined;

    if (!wsId) {
      const [dom] = await db
        .select()
        .from(domains)
        .where(eq(domains.domain, toDomain))
        .limit(1);

      if (dom) {
        wsId = dom.workspaceId;
        domId = dom.id;
      } else {
        // Fallback to active workspace if configured
        const [firstWs] = await db.select().from(workspaces).where(eq(workspaces.status, 'active')).limit(1);
        if (firstWs) {
          wsId = firstWs.id;
        }
      }
    }

    if (!wsId) {
      return {
        ok: false,
        status: 'rejected',
        error: `No recipient workspace configured for inbound domain "${toDomain}".`,
      };
    }

    try {
      const [saved] = await db
        .insert(inboundMessages)
        .values({
          workspaceId: wsId,
          domainId: domId || null,
          fromAddress: payload.from,
          toAddress: payload.to,
          subject: payload.subject,
          textBody: payload.textBody || null,
          htmlBody: payload.htmlBody || null,
          headers: payload.headers,
          attachments: payload.attachments,
          spamVerdict: payload.spamVerdict,
          sizeBytes: payload.sizeBytes,
          threadId: payload.threadId || null,
          isRead: false,
        })
        .returning();

      // Record delivery event
      await recordDeliveryEvent({
        workspaceId: wsId,
        recipient: payload.to,
        eventType: 'inbound_received',
        source: 'inbound_engine',
        diagnostic: `Received inbound email from ${payload.from} to ${payload.to} (${payload.sizeBytes} bytes, verdict: ${payload.spamVerdict}).`,
        metadata: {
          inboundId: saved!.id,
          subject: payload.subject,
          spamVerdict: payload.spamVerdict,
        },
      });

      // Record usage
      await recordUsage({
        workspaceId: wsId,
        metric: 'inbound_email',
        environment: 'live',
        source: 'inbound_engine',
        idempotencyKey: `inb:${saved!.id}`,
      });

      return {
        ok: true,
        id: saved!.id,
        status: 'delivered',
        workspaceId: wsId,
        domainId: domId,
      };
    } catch (err: unknown) {
      return {
        ok: false,
        status: 'failed',
        error: `Database insertion error: ${(err as Error)?.message}`,
      };
    }
  }
}
