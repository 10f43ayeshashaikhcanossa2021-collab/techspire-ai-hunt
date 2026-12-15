import dns from 'node:dns/promises';
import { parsePhoneNumberFromString } from 'libphonenumber-js';
import { isPrivateOrReservedIp, normalizeDomain } from '@/lib/utils/normalization';

export const DEFAULT_CRAWLER_USER_AGENT =
  process.env.CRAWLER_USER_AGENT ||
  'TechSpireBot/1.0 (+https://techspire.example/bot; contact@techspire.example)';

export const MAX_REDIRECTS = 5;
export const MAX_BODY_SIZE_BYTES = 350_000;
export const DEFAULT_FETCH_TIMEOUT_MS = 10_000;
export const MIN_DOMAIN_INTERVAL_MS = 1000;
export const MAX_CONCURRENT_REQUESTS = 5;

// Global concurrency semaphore
let activeRequests = 0;
const requestQueue: Array<() => void> = [];

function acquireSlot(): Promise<void> {
  return new Promise<void>((resolve) => {
    if (activeRequests < MAX_CONCURRENT_REQUESTS) {
      activeRequests++;
      resolve();
    } else {
      requestQueue.push(() => {
        activeRequests++;
        resolve();
      });
    }
  });
}

function releaseSlot(): void {
  activeRequests--;
  if (requestQueue.length > 0) {
    const next = requestQueue.shift();
    if (next) next();
  }
}

// Per-domain delay tracking
const domainLastRequestTime = new Map<string, number>();

export async function waitForDomainDelay(domain: string, delayMs = MIN_DOMAIN_INTERVAL_MS): Promise<void> {
  const normalized = normalizeDomain(domain);
  if (!normalized) return;

  const lastTime = domainLastRequestTime.get(normalized) || 0;
  const elapsed = Date.now() - lastTime;
  if (elapsed < delayMs) {
    const waitTime = delayMs - elapsed;
    await new Promise((resolve) => setTimeout(resolve, waitTime));
  }
  domainLastRequestTime.set(normalized, Date.now());
}

// Spec-compliant Robots Parser
export interface RobotsDirective {
  pattern: RegExp;
  allow: boolean;
}

export interface UserAgentGroup {
  agents: string[];
  directives: RobotsDirective[];
  crawlDelay: number | null;
}

export class RobotsParser {
  private groups: UserAgentGroup[] = [];

  constructor(robotsTxt: string) {
    this.parse(robotsTxt);
  }

  private parse(robotsTxt: string): void {
    const lines = robotsTxt.split(/\r?\n/);
    let currentAgents: string[] = [];
    let currentDirectives: RobotsDirective[] = [];
    let currentCrawlDelay: number | null = null;

    const flushGroup = () => {
      if (currentAgents.length > 0) {
        this.groups.push({
          agents: currentAgents,
          directives: currentDirectives,
          crawlDelay: currentCrawlDelay,
        });
        currentAgents = [];
        currentDirectives = [];
        currentCrawlDelay = null;
      }
    };

    for (let rawLine of lines) {
      // Strip comments
      const hashIdx = rawLine.indexOf('#');
      if (hashIdx !== -1) {
        rawLine = rawLine.substring(0, hashIdx);
      }
      const line = rawLine.trim();
      if (!line) continue;

      const colonIdx = line.indexOf(':');
      if (colonIdx === -1) continue;

      const field = line.substring(0, colonIdx).trim().toLowerCase();
      const value = line.substring(colonIdx + 1).trim();

      if (field === 'user-agent') {
        if (currentDirectives.length > 0 || currentCrawlDelay !== null) {
          flushGroup();
        }
        currentAgents.push(value.toLowerCase());
      } else if (field === 'disallow' || field === 'allow') {
        if (currentAgents.length === 0) currentAgents.push('*');
        if (!value) {
          // Empty disallow means allow all
          if (field === 'disallow') {
            currentDirectives.push({ pattern: /^.*$/, allow: true });
          }
        } else {
          const regex = this.patternToRegex(value);
          currentDirectives.push({ pattern: regex, allow: field === 'allow' });
        }
      } else if (field === 'crawl-delay') {
        const parsedDelay = parseFloat(value);
        if (!isNaN(parsedDelay) && parsedDelay >= 0) {
          currentCrawlDelay = parsedDelay;
        }
      }
    }

    flushGroup();
  }

  private patternToRegex(pattern: string): RegExp {
    let escaped = pattern
      .replace(/[.+?^${}()|[\]\\]/g, '\\$&')
      .replace(/\*/g, '.*');
    if (!escaped.endsWith('$')) {
      escaped = '^' + escaped;
    } else {
      escaped = '^' + escaped;
    }
    return new RegExp(escaped);
  }

  isAllowed(path: string, userAgent = DEFAULT_CRAWLER_USER_AGENT): boolean {
    const targetAgent = userAgent.toLowerCase();
    const cleanPath = path.startsWith('/') ? path : '/' + path;

    // First find matching specific group, or fallback to wildcard group
    let matchingGroup = this.groups.find((g) =>
      g.agents.some((a) => a !== '*' && targetAgent.includes(a))
    );

    if (!matchingGroup) {
      matchingGroup = this.groups.find((g) => g.agents.includes('*'));
    }

    if (!matchingGroup) return true;

    // Longest matching rule wins (standard robots.txt RFC)
    let bestMatchLen = -1;
    let allowed = true;

    for (const rule of matchingGroup.directives) {
      if (rule.pattern.test(cleanPath)) {
        const ruleLen = rule.pattern.source.length;
        if (ruleLen > bestMatchLen) {
          bestMatchLen = ruleLen;
          allowed = rule.allow;
        }
      }
    }

    return allowed;
  }

  getCrawlDelay(userAgent = DEFAULT_CRAWLER_USER_AGENT): number | null {
    const targetAgent = userAgent.toLowerCase();
    const specific = this.groups.find((g) =>
      g.agents.some((a) => a !== '*' && targetAgent.includes(a))
    );
    if (specific && specific.crawlDelay !== null) return specific.crawlDelay;

    const wildcard = this.groups.find((g) => g.agents.includes('*'));
    return wildcard?.crawlDelay ?? null;
  }
}

// IP & Host Validation
export async function assertSafeHostname(hostname: string): Promise<string> {
  const results = await dns.lookup(hostname, { all: true });
  if (!results || results.length === 0) {
    throw new Error(`DNS resolution returned no records for ${hostname}.`);
  }
  for (const record of results) {
    if (isPrivateOrReservedIp(record.address)) {
      throw new Error(`SSRF blocked: host ${hostname} resolved to private/reserved IP ${record.address}.`);
    }
  }
  return results[0].address;
}

export interface FetchSecureResult {
  status: number;
  finalUrl: string;
  html: string;
  contentType: string;
}

export async function fetchPublicPageSecure(
  targetUrl: string,
  options?: {
    userAgent?: string;
    maxRedirects?: number;
    timeoutMs?: number;
    maxBytes?: number;
  }
): Promise<FetchSecureResult> {
  await acquireSlot();
  try {
    const userAgent = options?.userAgent || DEFAULT_CRAWLER_USER_AGENT;
    const maxRedirects = options?.maxRedirects ?? MAX_REDIRECTS;
    const timeoutMs = options?.timeoutMs ?? DEFAULT_FETCH_TIMEOUT_MS;
    const maxBytes = options?.maxBytes ?? MAX_BODY_SIZE_BYTES;

    let currentUrl = targetUrl;
    let hops = 0;

    while (hops <= maxRedirects) {
      let parsed: URL;
      try {
        parsed = new URL(currentUrl);
      } catch {
        throw new Error(`Invalid URL: ${currentUrl}`);
      }

      if (!['http:', 'https:'].includes(parsed.protocol)) {
        throw new Error(`Unsupported protocol: ${parsed.protocol}`);
      }

      if (parsed.port && !['80', '443'].includes(parsed.port)) {
        throw new Error(`Non-standard port blocked for security: ${parsed.port}`);
      }

      // Check SSRF & private IP resolution
      await assertSafeHostname(parsed.hostname);

      // Per-domain rate limit
      await waitForDomainDelay(parsed.hostname);

      const controller = new AbortController();
      const timeoutTimer = setTimeout(() => controller.abort(), timeoutMs);

      let response: Response;
      try {
        response = await fetch(parsed.toString(), {
          method: 'GET',
          headers: {
            'User-Agent': userAgent,
            Accept: 'text/html,application/xhtml+xml,text/plain;q=0.9',
          },
          redirect: 'manual',
          signal: controller.signal,
        });
      } finally {
        clearTimeout(timeoutTimer);
      }

      // Handle Redirects manually
      if ([301, 302, 303, 307, 308].includes(response.status)) {
        const location = response.headers.get('location');
        if (!location) {
          throw new Error(`Redirect status ${response.status} with missing Location header.`);
        }
        hops++;
        if (hops > maxRedirects) {
          throw new Error(`Exceeded maximum redirect limit of ${maxRedirects} hops.`);
        }
        currentUrl = new URL(location, currentUrl).toString();
        continue;
      }

      const contentType = response.headers.get('content-type') || '';
      if (
        !contentType.includes('text/html') &&
        !contentType.includes('application/xhtml+xml') &&
        !contentType.includes('text/plain')
      ) {
        return {
          status: response.status,
          finalUrl: parsed.toString(),
          html: '',
          contentType,
        };
      }

      // Stream body up to maxBytes
      let html = '';
      if (response.body) {
        const reader = response.body.getReader();
        const decoder = new TextDecoder('utf-8');
        let bytesRead = 0;

        try {
          while (true) {
            const { done, value } = await reader.read();
            if (done) break;
            if (value) {
              bytesRead += value.byteLength;
              html += decoder.decode(value, { stream: true });
              if (bytesRead >= maxBytes) {
                // Abort reader
                await reader.cancel('Exceeded size limit');
                break;
              }
            }
          }
        } catch {
          // Finished or aborted
        }
      } else {
        html = await response.text();
      }

      return {
        status: response.status,
        finalUrl: parsed.toString(),
        html: html.slice(0, maxBytes),
        contentType,
      };
    }

    throw new Error(`Failed to resolve URL within ${maxRedirects} redirects.`);
  } finally {
    releaseSlot();
  }
}

// Asset and Phone Validation
const ASSET_EXTENSIONS = new Set([
  'png', 'jpg', 'jpeg', 'gif', 'webp', 'svg', 'ico', 'css', 'js',
  'woff', 'woff2', 'ttf', 'eot', 'mp4', 'webm', 'mp3', 'pdf', 'zip'
]);

export function cleanExtractedEmail(rawEmail: string): string | null {
  const trimmed = rawEmail.trim().toLowerCase();
  const emailRegex = /^[a-zA-Z0-9.!#$%&'*+/=?^_`{|}~-]+@[a-zA-Z0-9](?:[a-zA-Z0-9-]{0,61}[a-zA-Z0-9])?(?:\.[a-zA-Z0-9](?:[a-zA-Z0-9-]{0,61}[a-zA-Z0-9])?)+$/;
  if (!emailRegex.test(trimmed)) return null;

  const ext = trimmed.split('.').pop() || '';
  if (ASSET_EXTENSIONS.has(ext)) return null;

  return trimmed;
}

const COUNTRY_NAME_TO_ISO: Record<string, string> = {
  us: 'US', usa: 'US', 'united states': 'US', 'united states of america': 'US',
  uk: 'GB', gb: 'GB', 'united kingdom': 'GB', england: 'GB',
  lk: 'LK', 'sri lanka': 'LK',
  in: 'IN', india: 'IN',
  au: 'AU', australia: 'AU',
  ca: 'CA', canada: 'CA',
  ae: 'AE', uae: 'AE', 'united arab emirates': 'AE',
  sg: 'SG', singapore: 'SG',
  de: 'DE', germany: 'DE',
  fr: 'FR', france: 'FR',
  nl: 'NL', netherlands: 'NL',
  nz: 'NZ', 'new zealand': 'NZ',
  my: 'MY', malaysia: 'MY',
};

export function resolveCountryCode(country?: string | null): string {
  if (!country) return 'US';
  const norm = country.trim().toLowerCase();
  if (COUNTRY_NAME_TO_ISO[norm]) return COUNTRY_NAME_TO_ISO[norm];
  if (/^[a-z]{2}$/.test(norm)) return norm.toUpperCase();
  return 'US';
}

export function cleanExtractedPhone(rawPhone: string, defaultCountry = 'US'): string | null {
  const region = resolveCountryCode(defaultCountry);
  try {
    const phoneNumber = parsePhoneNumberFromString(rawPhone, region as any);
    if (phoneNumber && phoneNumber.isValid()) {
      return phoneNumber.format('E.164');
    }
    if (region !== 'US') {
      const usFallback = parsePhoneNumberFromString(rawPhone, 'US');
      if (usFallback && usFallback.isValid()) {
        return usFallback.format('E.164');
      }
    }
  } catch {
    // Fall back to basic normalization
  }
  return null;
}
