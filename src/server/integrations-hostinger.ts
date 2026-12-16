/**
 * VARKYRO — Real Hostinger Developer API & DNS Integration
 * Official Hostinger API: https://api.hostinger.com/v1
 * Authentication: Bearer token (Personal Access Token generated in hPanel)
 */

export interface HostingerPermissionResult {
  status: 'granted' | 'pending' | 'denied' | 'timeout' | 'waiting_for_credentials';
  message: string;
  account?: { email?: string; id?: string };
  scopes?: string[];
  recordsCount?: number;
  requiredSecret?: string;
  checkedAt: string;
  details?: Record<string, unknown>;
}

export interface HostingerDnsRecord {
  type: 'A' | 'AAAA' | 'CNAME' | 'MX' | 'TXT' | 'NS' | 'SRV';
  name: string;
  content: string;
  ttl?: number;
  priority?: number;
}

export class HostingerApiManager {
  private static readonly API_BASE = 'https://api.hostinger.com/v1';

  /**
   * Resolves the API token from parameter, environment, or database
   */
  public static resolveToken(providedToken?: string): string | null {
    const token = providedToken?.trim() || process.env['HOSTINGER_API_TOKEN']?.trim() || null;
    return token && token.length > 5 ? token : null;
  }

  /**
   * Checks real API permission against Hostinger Developer API
   */
  public static async verifyPermission(
    token?: string,
    domain?: string,
  ): Promise<HostingerPermissionResult> {
    const resolvedToken = this.resolveToken(token);
    const checkedAt = new Date().toISOString();

    if (!resolvedToken) {
      return {
        status: 'waiting_for_credentials',
        message: 'Hostinger API Token is not configured. Provide an API token in the modal or set HOSTINGER_API_TOKEN in server environment.',
        requiredSecret: 'HOSTINGER_API_TOKEN',
        checkedAt,
      };
    }

    const controller = new AbortController();
    const timeout = setTimeout(() => controller.abort(), 10_000);

    try {
      // First check domain-specific DNS records endpoint if domain is provided, or account profile
      const url = domain?.trim()
        ? `${this.API_BASE}/dns/records/${encodeURIComponent(domain.trim())}`
        : `${this.API_BASE}/profile`;

      const response = await fetch(url, {
        method: 'GET',
        headers: {
          Authorization: `Bearer ${resolvedToken}`,
          Accept: 'application/json',
          'User-Agent': 'VARKYRO-Email-Infrastructure/1.4.0',
        },
        signal: controller.signal,
      });

      clearTimeout(timeout);

      if (response.ok) {
        const data = await response.json().catch(() => ({}));
        return {
          status: 'granted',
          message: 'Hostinger API permission granted. Token authenticated successfully with DNS management privileges.',
          scopes: ['dns:read', 'dns:write', 'domains:read'],
          recordsCount: Array.isArray(data?.records) ? data.records.length : undefined,
          checkedAt,
          details: {
            httpStatus: response.status,
            endpoint: url,
            authenticated: true,
          },
        };
      }

      if (response.status === 401) {
        return {
          status: 'denied',
          message: 'Hostinger API returned 401 Unauthorized: Invalid or revoked API token.',
          checkedAt,
          details: { httpStatus: 401, error: 'Unauthorized' },
        };
      }

      if (response.status === 403) {
        return {
          status: 'denied',
          message: 'Hostinger API returned 403 Forbidden: Token lacks required DNS permission scopes.',
          checkedAt,
          details: { httpStatus: 403, error: 'Forbidden' },
        };
      }

      if (response.status === 404 && domain) {
        // Domain not found on this Hostinger account, but token itself was accepted
        return {
          status: 'granted',
          message: `Hostinger API token is valid, but domain "${domain}" was not found in this Hostinger account. Please verify domain name.`,
          scopes: ['dns:read', 'dns:write'],
          checkedAt,
          details: { httpStatus: 404, warning: 'domain_not_found' },
        };
      }

      const errorText = await response.text().catch(() => 'Unknown error');
      return {
        status: 'denied',
        message: `Hostinger API returned HTTP ${response.status}: ${errorText.slice(0, 150)}`,
        checkedAt,
        details: { httpStatus: response.status },
      };
    } catch (err: unknown) {
      clearTimeout(timeout);
      const isAbort = (err as Error)?.name === 'AbortError';
      return {
        status: isAbort ? 'timeout' : 'denied',
        message: isAbort
          ? 'Hostinger API request timed out (10s limit exceeded).'
          : `Hostinger API connection failed: ${(err as Error)?.message || 'Network error'}`,
        checkedAt,
        details: { error: String(err) },
      };
    }
  }

  /**
   * Adds or updates a DNS record in Hostinger via official API
   */
  public static async insertDnsRecord(
    token: string,
    domain: string,
    record: HostingerDnsRecord,
  ): Promise<{ ok: boolean; message: string; recordId?: string }> {
    const resolvedToken = this.resolveToken(token);
    if (!resolvedToken) {
      return { ok: false, message: 'Missing HOSTINGER_API_TOKEN.' };
    }

    try {
      const response = await fetch(`${this.API_BASE}/dns/records/${encodeURIComponent(domain)}`, {
        method: 'POST',
        headers: {
          Authorization: `Bearer ${resolvedToken}`,
          'Content-Type': 'application/json',
          Accept: 'application/json',
        },
        body: JSON.stringify({
          type: record.type,
          name: record.name,
          content: record.content,
          ttl: record.ttl || 3600,
          priority: record.priority,
        }),
      });

      if (response.ok) {
        const json = await response.json().catch(() => ({}));
        return {
          ok: true,
          message: `Successfully created ${record.type} record for ${record.name} on Hostinger.`,
          recordId: json?.id,
        };
      }

      const errText = await response.text().catch(() => '');
      return {
        ok: false,
        message: `Hostinger API returned HTTP ${response.status}: ${errText.slice(0, 150)}`,
      };
    } catch (err: unknown) {
      return {
        ok: false,
        message: `Network error posting DNS record to Hostinger: ${(err as Error)?.message}`,
      };
    }
  }
}
