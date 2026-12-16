import dns from 'node:dns/promises';
import { isPrivateIp, validatePublicDomain } from './crypto.ts';

export interface DnsCheckOutcome {
  recordType: 'TXT_OWNERSHIP' | 'TXT_DKIM' | 'TXT_SPF' | 'TXT_DMARC' | 'MX' | 'CNAME';
  host: string;
  expectedValue: string;
  observedValue: string | null;
  resolver: string;
  result: 'pass' | 'fail' | 'warning';
  diagnostic: string;
  durationMs: number;
}

interface DohAnswer {
  data?: string;
}

async function queryDoh(
  host: string,
  type: 'TXT' | 'MX' | 'CNAME',
): Promise<{ values: string[]; resolver: string } | null> {
  const controller = new AbortController();
  const timeout = setTimeout(() => controller.abort(), 5000);
  try {
    const url = `https://cloudflare-dns.com/dns-query?name=${encodeURIComponent(host)}&type=${type}`;
    const res = await fetch(url, {
      headers: { Accept: 'application/dns-json' },
      signal: controller.signal,
    });
    if (!res.ok) return null;
    const json = (await res.json()) as { Answer?: DohAnswer[] };
    const answers = Array.isArray(json.Answer) ? json.Answer : [];
    const values = answers
      .map((a) => String(a.data ?? '').replace(/^"|"$/g, '').replace(/"\s*"/g, ''))
      .filter(Boolean);
    return { values, resolver: 'cloudflare-doh' };
  } catch {
    return null;
  } finally {
    clearTimeout(timeout);
  }
}

async function resolveTxt(host: string): Promise<{ values: string[]; resolver: string; error?: string }> {
  try {
    const records = await Promise.race([
      dns.resolveTxt(host),
      new Promise<never>((_, reject) => setTimeout(() => reject(new Error('DNS timeout')), 4500)),
    ]);
    return {
      values: records.map((chunks) => chunks.join('')).filter(Boolean),
      resolver: 'node-dns',
    };
  } catch (err: unknown) {
    const code = (err as NodeJS.ErrnoException)?.code;
    if (code === 'ENOTFOUND' || code === 'ENODATA') {
      const doh = await queryDoh(host, 'TXT');
      if (doh) return doh;
      return { values: [], resolver: 'node-dns', error: code };
    }
    const doh = await queryDoh(host, 'TXT');
    if (doh) return doh;
    return {
      values: [],
      resolver: 'node-dns',
      error: err instanceof Error ? err.message : 'DNS query failed',
    };
  }
}

async function resolveMx(host: string): Promise<{ values: string[]; resolver: string; error?: string }> {
  try {
    const records = await Promise.race([
      dns.resolveMx(host),
      new Promise<never>((_, reject) => setTimeout(() => reject(new Error('DNS timeout')), 4500)),
    ]);
    const sorted = [...records].sort((a, b) => a.priority - b.priority);
    return {
      values: sorted.map((r) => `${r.priority} ${r.exchange.replace(/\.$/, '').toLowerCase()}`),
      resolver: 'node-dns',
    };
  } catch (err: unknown) {
    const code = (err as NodeJS.ErrnoException)?.code;
    const doh = await queryDoh(host, 'MX');
    if (doh) {
      return {
        values: doh.values.map((v) => v.replace(/\.$/, '').toLowerCase()),
        resolver: doh.resolver,
      };
    }
    return {
      values: [],
      resolver: 'node-dns',
      error: code || (err instanceof Error ? err.message : 'DNS query failed'),
    };
  }
}

export async function resolveCname(host: string): Promise<{ values: string[]; resolver: string; error?: string }> {
  try {
    const records = await Promise.race([
      dns.resolveCname(host),
      new Promise<never>((_, reject) => setTimeout(() => reject(new Error('DNS timeout')), 4500)),
    ]);
    return {
      values: records.map((r) => r.replace(/\.$/, '').toLowerCase()).filter(Boolean),
      resolver: 'node-dns',
    };
  } catch (err: unknown) {
    const code = (err as NodeJS.ErrnoException)?.code;
    const doh = await queryDoh(host, 'CNAME');
    if (doh) {
      return {
        values: doh.values.map((v) => v.replace(/\.$/, '').toLowerCase()),
        resolver: doh.resolver,
      };
    }
    return {
      values: [],
      resolver: 'node-dns',
      error: code || (err instanceof Error ? err.message : 'DNS query failed'),
    };
  }
}

export async function verifyHostnameNotPrivate(hostname: string): Promise<boolean> {
  try {
    const addresses = await Promise.race([
      dns.lookup(hostname, { all: true }),
      new Promise<never>((_, reject) => setTimeout(() => reject(new Error('lookup timeout')), 3000)),
    ]);
    if (!addresses.length) return false;
    return addresses.every((addr) => !isPrivateIp(addr.address));
  } catch {
    return false;
  }
}

export async function verifyDomainDns(params: {
  domain: string;
  purpose: string;
  ownershipToken: string;
  dkimSelector: string;
  dkimPublicKey: string;
  spfExpected: string;
  dmarcExpected: string;
  mxExpected: string;
}): Promise<{
  checks: DnsCheckOutcome[];
  ownershipStatus: string;
  dkimStatus: string;
  spfStatus: string;
  dmarcStatus: string;
  mxStatus: string;
  overallStatus: 'verified' | 'pending' | 'failed';
}> {
  const safeDomain = validatePublicDomain(params.domain);
  if (!safeDomain) {
    throw new Error('Domain hostname is not eligible for public DNS verification.');
  }

  const ownershipHost = `_varkyro-verification.${safeDomain}`;
  const dkimHost = `${params.dkimSelector}._domainkey.${safeDomain}`;
  const dmarcHost = `_dmarc.${safeDomain}`;

  const [ownStart, dkimStart, spfStart, dmarcStart, mxStart] = [
    Date.now(),
    Date.now(),
    Date.now(),
    Date.now(),
    Date.now(),
  ];

  const [ownRes, dkimRes, spfRes, dmarcRes, mxRes] = await Promise.all([
    resolveTxt(ownershipHost),
    resolveTxt(dkimHost),
    resolveTxt(safeDomain),
    resolveTxt(dmarcHost),
    resolveMx(safeDomain),
  ]);

  const ownMatch = ownRes.values.some((v) => v.trim() === params.ownershipToken.trim());
  const ownCheck: DnsCheckOutcome = {
    recordType: 'TXT_OWNERSHIP',
    host: ownershipHost,
    expectedValue: params.ownershipToken,
    observedValue: ownRes.values.length ? ownRes.values.join(' | ') : null,
    resolver: ownRes.resolver,
    result: ownMatch ? 'pass' : 'fail',
    diagnostic: ownMatch
      ? 'Ownership verification token matches exact expected TXT value.'
      : ownRes.values.length
      ? 'TXT records exist at host, but none match the workspace ownership token.'
      : `No TXT record found (${ownRes.error ?? 'NXDOMAIN'}). Publish the exact TXT token and retry after DNS propagation.`,
    durationMs: Date.now() - ownStart,
  };

  const normalizeDkim = (v: string) => v.replace(/\s+/g, '').replace(/;+/g, ';').toLowerCase();
  const dkimExpectedNorm = normalizeDkim(params.dkimPublicKey);
  const dkimMatch = dkimRes.values.some((v) => normalizeDkim(v) === dkimExpectedNorm);
  const dkimCheck: DnsCheckOutcome = {
    recordType: 'TXT_DKIM',
    host: dkimHost,
    expectedValue: params.dkimPublicKey,
    observedValue: dkimRes.values.length ? dkimRes.values.join(' | ') : null,
    resolver: dkimRes.resolver,
    result: dkimMatch ? 'pass' : 'fail',
    diagnostic: dkimMatch
      ? 'DKIM public key record matches generated RSA-2048 selector.'
      : dkimRes.values.length
      ? 'DKIM TXT record observed, but value does not match expected public key.'
      : `No DKIM TXT record found at ${dkimHost} (${dkimRes.error ?? 'NXDOMAIN'}).`,
    durationMs: Date.now() - dkimStart,
  };

  const spfRecords = spfRes.values.filter((v) => v.trim().toLowerCase().startsWith('v=spf1'));
  const includeMatch = params.spfExpected.match(/include:([^\s]+)/i);
  const requiredInclude = includeMatch ? `include:${includeMatch[1]!.toLowerCase()}` : null;
  let spfResult: 'pass' | 'fail' | 'warning' = 'fail';
  let spfDiag = 'No SPF TXT record (v=spf1) found at root domain.';
  if (spfRecords.length > 1) {
    spfResult = 'warning';
    spfDiag = 'Multiple SPF records detected. RFC 7208 permits only one v=spf1 TXT record per hostname; merge them.';
  } else if (spfRecords.length === 1) {
    const rec = spfRecords[0]!.toLowerCase();
    if (!requiredInclude || rec.includes(requiredInclude)) {
      spfResult = 'pass';
      spfDiag = 'Valid single SPF record authorizing the configured sending mechanism.';
    } else {
      spfResult = 'warning';
      spfDiag = `SPF record exists, but does not include ${requiredInclude}. Merge it into your existing SPF record.`;
    }
  }
  const spfCheck: DnsCheckOutcome = {
    recordType: 'TXT_SPF',
    host: safeDomain,
    expectedValue: params.spfExpected,
    observedValue: spfRecords.length ? spfRecords.join(' | ') : null,
    resolver: spfRes.resolver,
    result: spfResult,
    diagnostic: spfDiag,
    durationMs: Date.now() - spfStart,
  };

  const dmarcRecords = dmarcRes.values.filter((v) => v.trim().toLowerCase().startsWith('v=dmarc1'));
  let dmarcResult: 'pass' | 'fail' | 'warning' = 'warning';
  let dmarcDiag = 'No DMARC policy found at _dmarc. Recommended staged rollout starting with p=none.';
  if (dmarcRecords.length === 1) {
    const policy = dmarcRecords[0]!.match(/p=([a-z]+)/i)?.[1]?.toLowerCase();
    if (policy === 'none' || policy === 'quarantine' || policy === 'reject') {
      dmarcResult = 'pass';
      dmarcDiag = `Valid DMARC record detected with policy p=${policy}.`;
    } else {
      dmarcResult = 'warning';
      dmarcDiag = 'DMARC record found, but missing a valid p= policy tag (none, quarantine, or reject).';
    }
  } else if (dmarcRecords.length > 1) {
    dmarcResult = 'warning';
    dmarcDiag = 'Multiple DMARC records found; keep only one v=DMARC1 record.';
  }
  const dmarcCheck: DnsCheckOutcome = {
    recordType: 'TXT_DMARC',
    host: dmarcHost,
    expectedValue: params.dmarcExpected,
    observedValue: dmarcRecords.length ? dmarcRecords.join(' | ') : null,
    resolver: dmarcRes.resolver,
    result: dmarcResult,
    diagnostic: dmarcDiag,
    durationMs: Date.now() - dmarcStart,
  };

  const expectedMxHost = params.mxExpected.split(/\s+/).pop()?.toLowerCase() ?? '';
  const mxMatch = mxRes.values.some((v) => v.toLowerCase().includes(expectedMxHost));
  const requiresMx = params.purpose === 'inbound' || params.purpose === 'both';
  const mxCheck: DnsCheckOutcome = {
    recordType: 'MX',
    host: safeDomain,
    expectedValue: params.mxExpected,
    observedValue: mxRes.values.length ? mxRes.values.join(' | ') : null,
    resolver: mxRes.resolver,
    result: mxMatch ? 'pass' : requiresMx ? 'fail' : 'warning',
    diagnostic: mxMatch
      ? 'MX record routes inbound mail to the expected host.'
      : requiresMx
      ? `Expected MX target ${expectedMxHost} not found (${mxRes.error ?? 'missing'}). Required for inbound receiving.`
      : 'MX record is optional for sending-only domains.',
    durationMs: Date.now() - mxStart,
  };

  const checks = [ownCheck, dkimCheck, spfCheck, dmarcCheck, mxCheck];
  const sendingPassed = ownCheck.result === 'pass' && dkimCheck.result === 'pass' && spfCheck.result === 'pass';
  const inboundPassed = ownCheck.result === 'pass' && mxCheck.result === 'pass';

  let overallStatus: 'verified' | 'pending' | 'failed' = 'pending';
  if (params.purpose === 'sending') {
    overallStatus = sendingPassed ? 'verified' : 'failed';
  } else if (params.purpose === 'inbound') {
    overallStatus = inboundPassed ? 'verified' : 'failed';
  } else {
    overallStatus = sendingPassed && mxCheck.result === 'pass' ? 'verified' : 'failed';
  }

  return {
    checks,
    ownershipStatus: ownCheck.result,
    dkimStatus: dkimCheck.result,
    spfStatus: spfCheck.result,
    dmarcStatus: dmarcCheck.result,
    mxStatus: mxCheck.result,
    overallStatus,
  };
}

const DISPOSABLE_DOMAINS = new Set([
  'mailinator.com',
  'guerrillamail.com',
  '10minutemail.com',
  'tempmail.com',
  'temp-mail.org',
  'yopmail.com',
  'throwawaymail.com',
  'sharklasers.com',
  'getnada.com',
  'trashmail.com',
  'dispostable.com',
]);

const ROLE_PREFIXES = new Set([
  'admin',
  'administrator',
  'info',
  'support',
  'sales',
  'noreply',
  'no-reply',
  'postmaster',
  'abuse',
  'billing',
  'contact',
  'help',
  'security',
]);

export async function verifyEmailAddressRisk(rawEmail: string) {
  const email = rawEmail.trim().toLowerCase();
  const syntaxValid =
    email.length <= 254 &&
    /^[^\s@<>(),;:"[\]\\]+@[a-zA-Z0-9](?:[a-zA-Z0-9-]*[a-zA-Z0-9])?(?:\.[a-zA-Z0-9](?:[a-zA-Z0-9-]*[a-zA-Z0-9])?)+$/.test(
      email,
    );

  if (!syntaxValid) {
    return {
      email,
      syntaxValid: false,
      domain: null,
      hasMx: false,
      mxHosts: [] as string[],
      resolver: 'none',
      isDisposable: false,
      isRoleAccount: false,
      riskLevel: 'high' as const,
      honestyNote: 'Email failed RFC-style syntax validation.',
    };
  }

  const [localPart, domain] = email.split('@') as [string, string];
  const safeDomain = validatePublicDomain(domain);
  const isDisposable = DISPOSABLE_DOMAINS.has(domain);
  const isRoleAccount = ROLE_PREFIXES.has(localPart);

  if (!safeDomain) {
    return {
      email,
      syntaxValid: true,
      domain,
      hasMx: false,
      mxHosts: [] as string[],
      resolver: 'blocked',
      isDisposable,
      isRoleAccount,
      riskLevel: 'high' as const,
      honestyNote: 'Domain is private, reserved, or not a valid public hostname.',
    };
  }

  const mx = await resolveMx(safeDomain);
  const hasMx = mx.values.length > 0;
  let riskLevel: 'low' | 'medium' | 'high' = 'low';
  if (!hasMx || isDisposable) riskLevel = 'high';
  else if (isRoleAccount) riskLevel = 'medium';

  return {
    email,
    syntaxValid: true,
    domain: safeDomain,
    hasMx,
    mxHosts: mx.values,
    resolver: mx.resolver,
    isDisposable,
    isRoleAccount,
    riskLevel,
    honestyNote: hasMx
      ? 'Passive syntax and DNS MX check only. Does not verify whether the individual mailbox accepts mail or guarantee inbox placement.'
      : `No public MX records found (${mx.error ?? 'NXDOMAIN'}). Mail sent to this domain is unlikely to be routable.`,
  };
}
