import * as cheerio from 'cheerio';
import type { FirestoreRestClient } from '@/lib/firebase/firestoreRest';
import { extractWebsiteFromOsmTags } from '@/lib/providers/OverpassProvider';
import {
  DEFAULT_CRAWLER_USER_AGENT,
  assertSafeHostname,
  cleanExtractedEmail,
  cleanExtractedPhone,
  fetchPublicPageSecure,
  type FetchSecureResult,
} from '@/lib/utils/crawler';
import {
  classifyNonOfficialWebsite,
  normalizeComparableText,
  normalizeDomain,
  normalizePhone,
  normalizeWebsiteUrl,
  validatePublicHttpUrl,
} from '@/lib/utils/normalization';
import type {
  Campaign,
  Lead,
  LeadVerificationStatus,
  WebsiteDiscoveryEvidence,
  WebsiteFinding,
} from '@/types/domain';

export type WebsiteDiscoverySource =
  | 'osm_tag'
  | 'osm_brand_match'
  | 'wikidata'
  | 'email_domain'
  | 'web_search'
  | 'domain_probe'
  | 'manual_entry'
  | 'none';

export interface SearchCandidateResult {
  url: string;
  title: string;
  snippet: string;
  query: string;
}

export interface WebsiteCandidateInput {
  url: string;
  source: WebsiteDiscoverySource;
  searchTitle?: string;
  searchSnippet?: string;
}

export interface VerifiedWebsiteEvaluation {
  candidateUrl: string;
  finalUrl: string | null;
  normalizedDomain: string | null;
  discoverySource: WebsiteDiscoverySource;
  status: 'website_verified' | 'website_unverified' | 'rejected';
  confidenceScore: number;
  dnsResolved: boolean;
  httpStatus: number | null;
  siteTitle: string;
  metaDescription: string;
  matchedSignals: string[];
  rejectionReason?: string;
}

export interface WebsiteDiscoveryOutcome {
  websiteUrl: string | null;
  normalizedDomain: string | null;
  verificationStatus: 'website_verified' | 'website_unverified' | 'website_not_found';
  confidenceScore: number;
  discoverySource: WebsiteDiscoverySource;
  verifiedAt: string;
  dnsResolved: boolean;
  httpStatus: number | null;
  finalUrl: string | null;
  siteTitle: string;
  metaDescription: string;
  matchedSignals: string[];
  rejectedCandidates: Array<{ url: string; reason: string }>;
  preservedExistingVerified?: boolean;
}

export interface WebsiteDiscoverySubject {
  business_name: string;
  category: string;
  address?: string;
  locality?: string;
  city?: string;
  state?: string;
  country?: string;
  public_phone?: string | null;
  public_email?: string | null;
  existingWebsiteUrl?: string | null;
  existingVerificationStatus?: LeadVerificationStatus | null;
  existingDiscoverySource?: string | null;
  raw_tags?: Record<string, string>;
}

export interface WebsiteDiscoveryDeps {
  searchWeb?: (query: string) => Promise<SearchCandidateResult[]>;
  fetchPage?: (url: string, timeoutMs?: number) => Promise<FetchSecureResult>;
  resolveHostname?: (hostname: string) => Promise<string>;
  fetchWikidataWebsite?: (wikidataId: string) => Promise<string | null>;
  lookupOsmBrandWebsite?: (
    businessName: string,
    country?: string
  ) => Promise<string | null>;
  now?: () => Date;
}

const FREE_WEBMAIL_DOMAINS = new Set([
  'gmail.com',
  'googlemail.com',
  'yahoo.com',
  'yahoo.co.in',
  'yahoo.co.uk',
  'hotmail.com',
  'outlook.com',
  'live.com',
  'msn.com',
  'icloud.com',
  'me.com',
  'aol.com',
  'proton.me',
  'protonmail.com',
  'rediffmail.com',
  'zoho.com',
  'gmx.com',
  'mail.com',
  'yandex.com',
]);

const GENERIC_BUSINESS_WORDS = new Set([
  'the',
  'and',
  'of',
  'in',
  'at',
  'by',
  'for',
  'a',
  'an',
  'pvt',
  'ltd',
  'llp',
  'llc',
  'inc',
  'corp',
  'co',
  'company',
  'group',
  'india',
  'mumbai',
  'delhi',
  'bangalore',
  'bengaluru',
  'pune',
  'chennai',
  'hyderabad',
  'cafe',
  'restaurant',
  'restaurants',
  'clinic',
  'clinics',
  'hospital',
  'hotel',
  'hotels',
  'shop',
  'store',
  'center',
  'centre',
  'studio',
  'services',
  'solutions',
]);

const PARKED_OR_ERROR_PATTERNS = [
  /this domain (?:is )?(?:for sale|may be for sale|has expired)/i,
  /buy this domain/i,
  /godaddy\.com\/domainsearch/i,
  /sedoparking/i,
  /parkingcrew/i,
  /hugedomains/i,
  /afternic/i,
  /dan\.com\/buy-domain/i,
  /domain parking/i,
  /sponsored listings/i,
];

const NON_OFFICIAL_DIRECTORY_CONTENT_PATTERNS = [
  /menu,\s*prices\s+and\s+reviews/i,
  /order\s+online\s+on\s+zomato/i,
  /swiggy\s+menu/i,
  /justdial\s+verified/i,
];

const INDUSTRY_CONFLICT_PATTERNS = [
  /commodity\s+price/i,
  /mcx\s+copper/i,
  /london\s+metal\s+exchange/i,
  /metal\s+prices?/i,
  /stock\s+quote/i,
];

const CATEGORY_SYNONYMS: Array<{ match: RegExp; signals: string[] }> = [
  {
    match: /restaurant|cafe|coffee|bakery|fast.?food|bistro|food|dining|pizza|frankie|eatery/i,
    signals: [
      'restaurant',
      'cafe',
      'coffee',
      'food',
      'menu',
      'dining',
      'cuisine',
      'kitchen',
      'takeaway',
      'delivery',
      'catering',
      'bakery',
      'bistro',
      'rolls',
      'snack',
      'reserve',
    ],
  },
  {
    match: /dentist|dental|orthodont/i,
    signals: ['dental', 'dentist', 'orthodont', 'implant', 'teeth', 'smile', 'clinic', 'oral'],
  },
  {
    match: /clinic|medical|doctor|hospital|health|pharmacy/i,
    signals: ['clinic', 'medical', 'doctor', 'hospital', 'health', 'patient', 'care', 'appointment'],
  },
  {
    match: /hotel|resort|hostel|lodging|motel|inn/i,
    signals: ['hotel', 'rooms', 'resort', 'stay', 'booking', 'hospitality', 'suites', 'check-in'],
  },
  {
    match: /salon|spa|beauty|hair|barber/i,
    signals: ['salon', 'spa', 'beauty', 'hair', 'skin', 'grooming', 'wellness'],
  },
  {
    match: /fitness|gym|yoga|pilates|crossfit/i,
    signals: ['fitness', 'gym', 'workout', 'yoga', 'training', 'membership'],
  },
  {
    match: /law|lawyer|attorney|legal/i,
    signals: ['law', 'legal', 'attorney', 'advocate', 'firm', 'litigation', 'counsel'],
  },
  {
    match: /account|tax|cpa|audit|financial/i,
    signals: ['accounting', 'tax', 'audit', 'financial', 'advisory', 'chartered'],
  },
  {
    match: /school|college|academy|tutor|education/i,
    signals: ['school', 'college', 'academy', 'courses', 'admissions', 'learning', 'education'],
  },
  {
    match: /it|software|tech|digital|agency|web|saas/i,
    signals: ['software', 'technology', 'solutions', 'digital', 'agency', 'development', 'cloud'],
  },
];

let lastSearchCallAt = 0;

function getWordForms(word: string): string[] {
  const forms = new Set<string>([word]);
  if (word.length > 4 && word.endsWith('ies')) {
    // e.g. frankies -> frankie (cookie/frankie/brownie) OR agency (ies -> y)
    forms.add(word.slice(0, -1));
    forms.add(`${word.slice(0, -3)}y`);
  } else if (word.length > 4 && word.endsWith('es')) {
    forms.add(word.slice(0, -2));
    forms.add(word.slice(0, -1));
  } else if (word.length > 3 && word.endsWith('s') && !word.endsWith('ss')) {
    forms.add(word.slice(0, -1));
  }
  return Array.from(forms);
}

function singularizeWord(word: string): string {
  const forms = getWordForms(word);
  return forms[1] || forms[0];
}

export function normalizeBrandKey(name: string): string {
  return normalizeComparableText(
    name.replace(/['’]s\b/gi, '').replace(/['’]/g, '')
  );
}

function tokenizeBrandName(name: string): {
  allTokens: string[];
  distinctiveTokens: string[];
} {
  const cleaned = name
    .replace(/['’]s\b/gi, 's')
    .replace(/['’]/g, '')
    .toLowerCase();
  const rawTokens = cleaned
    .replace(/[^a-z0-9\s]/g, ' ')
    .split(/\s+/)
    .map((t) => t.trim())
    .filter((t) => t.length >= 2);

  const distinctive = rawTokens.filter((t) => !GENERIC_BUSINESS_WORDS.has(t));
  return {
    allTokens: rawTokens,
    distinctiveTokens: distinctive.length > 0 ? distinctive : rawTokens,
  };
}

function tokenMatchesText(token: string, haystack: string): boolean {
  const forms = getWordForms(token);
  const lower = haystack.toLowerCase();
  for (const form of forms) {
    const escaped = form.replace(/[.*+?^${}()|[\]\\]/g, '\\$&');
    const pattern = new RegExp(`\\b${escaped}(?:s|es)?\\b`, 'i');
    if (pattern.test(haystack) || (form.length >= 4 && lower.includes(form))) {
      return true;
    }
  }
  return false;
}

export function buildDomainProbeCandidates(
  businessName: string,
  country?: string,
  category?: string
): string[] {
  const { allTokens } = tokenizeBrandName(businessName);
  if (allTokens.length === 0) return [];

  const singularTokens = allTokens.map(singularizeWord);
  const rawSlugFull = allTokens.join('');
  const singularSlugFull = singularTokens.join('');
  const hyphenSlug = allTokens.join('-');
  const lastWord = allTokens[allTokens.length - 1] || '';
  const altSlugs = getWordForms(lastWord).map((f) =>
    [...allTokens.slice(0, -1), f].join('')
  );

  const slugs = Array.from(
    new Set(
      [singularSlugFull, ...altSlugs, rawSlugFull, hyphenSlug].filter(
        (s) => s.length >= 5 && s.length <= 36
      )
    )
  ).slice(0, 4);

  const countryLower = (country || '').toLowerCase();
  const isIndia = countryLower.includes('india');
  const isUk =
    countryLower.includes('united kingdom') ||
    countryLower === 'uk' ||
    countryLower.includes('england');
  const isOrgCategory = /school|college|hospital|clinic|medical|dental|foundation/i.test(
    category || ''
  );

  const tlds: string[] = isIndia
    ? ['.in', '.com', '.co.in', ...(isOrgCategory ? ['.org'] : [])]
    : isUk
    ? ['.co.uk', '.com', '.uk', ...(isOrgCategory ? ['.org'] : [])]
    : ['.com', ...(isOrgCategory ? ['.org'] : []), '.net'];

  const candidates: string[] = [];
  for (const slug of slugs) {
    for (const tld of tlds.slice(0, 2)) {
      candidates.push(`https://www.${slug}${tld}/`);
      candidates.push(`https://${slug}${tld}/`);
      if (candidates.length >= 16) return candidates;
    }
  }
  for (const tld of tlds.slice(2)) {
    for (const slug of slugs.slice(0, 2)) {
      candidates.push(`https://www.${slug}${tld}/`);
      candidates.push(`https://${slug}${tld}/`);
      if (candidates.length >= 20) return candidates;
    }
  }
  return candidates;
}

export function shouldPreserveExistingVerifiedWebsite(
  existingUrl?: string | null,
  existingStatus?: LeadVerificationStatus | null
): boolean {
  if (!existingUrl) return false;
  const valid = normalizeWebsiteUrl(existingUrl, { rejectNonOfficial: true });
  if (!valid) return false;
  return existingStatus === 'website_verified' || existingStatus === 'contact_verified';
}

function getCategorySignals(category: string): string[] {
  for (const entry of CATEGORY_SYNONYMS) {
    if (entry.match.test(category)) {
      return entry.signals;
    }
  }
  return category
    .toLowerCase()
    .split(/[^a-z0-9]+/)
    .filter((w) => w.length >= 3);
}

function extractPageVerificationSignals(
  html: string,
  pageUrl: string,
  defaultCountry = 'US'
) {
  const $ = cheerio.load(html);

  const jsonLdNames: string[] = [];
  const jsonLdLocations: string[] = [];
  const jsonLdPhones: string[] = [];

  $('script[type="application/ld+json"]').each((_, el) => {
    const raw = $(el).text().trim();
    if (!raw) return;
    try {
      const parsed = JSON.parse(raw) as unknown;
      const nodes = Array.isArray(parsed)
        ? parsed
        : typeof parsed === 'object' && parsed !== null && '@graph' in parsed
        ? ((parsed as { '@graph'?: unknown[] })['@graph'] || [parsed])
        : [parsed];
      for (const node of nodes) {
        if (!node || typeof node !== 'object') continue;
        const rec = node as Record<string, unknown>;
        if (typeof rec.name === 'string') jsonLdNames.push(rec.name.trim());
        if (typeof rec.telephone === 'string') jsonLdPhones.push(rec.telephone.trim());
        if (rec.address && typeof rec.address === 'object') {
          const addr = rec.address as Record<string, unknown>;
          for (const k of ['streetAddress', 'addressLocality', 'addressRegion', 'addressCountry', 'postalCode']) {
            if (typeof addr[k] === 'string') jsonLdLocations.push(String(addr[k]).trim());
          }
        }
      }
    } catch {
      // Ignore malformed JSON-LD blocks
    }
  });

  $('script, style, noscript, svg, iframe').remove();

  const title = $('title').first().text().trim().slice(0, 220);
  const metaDescription = (
    $('meta[name="description"]').attr('content') ||
    $('meta[property="og:description"]').attr('content') ||
    ''
  )
    .trim()
    .slice(0, 400);
  const ogSiteName = ($('meta[property="og:site_name"]').attr('content') || '').trim();
  const ogTitle = ($('meta[property="og:title"]').attr('content') || '').trim();
  const headings = $('h1, h2, h3')
    .map((_, el) => $(el).text().trim())
    .get()
    .join(' ')
    .slice(0, 800);

  const phones = new Set<string>(jsonLdPhones);
  const emails = new Set<string>();
  const contactInternalLinks = new Set<string>();
  const baseOrigin = new URL(pageUrl).origin;
  const baseDomain = normalizeDomain(pageUrl);

  $('a[href]').each((_, el) => {
    const href = ($(el).attr('href') || '').trim();
    if (!href) return;
    if (href.toLowerCase().startsWith('tel:')) {
      const cleaned = cleanExtractedPhone(href.slice(4), defaultCountry);
      if (cleaned) phones.add(cleaned);
      return;
    }
    if (href.toLowerCase().startsWith('mailto:')) {
      const cleaned = cleanExtractedEmail(href.slice(7).split('?')[0]);
      if (cleaned) emails.add(cleaned);
      return;
    }
    try {
      const resolved = new URL(href, baseOrigin);
      const resolvedDomain = normalizeDomain(resolved.toString());
      const pathLower = resolved.pathname.toLowerCase();
      if (
        resolvedDomain &&
        baseDomain &&
        resolvedDomain === baseDomain &&
        (pathLower.includes('contact') ||
          pathLower.includes('location') ||
          pathLower.includes('about'))
      ) {
        contactInternalLinks.add(resolved.origin + resolved.pathname);
      }
    } catch {
      // ignore invalid anchor href
    }
  });

  const bodyText = $('body').text().replace(/\s+/g, ' ').trim();
  const emailMatches = bodyText.match(/[a-zA-Z0-9._%+-]+@[a-zA-Z0-9.-]+\.[a-zA-Z]{2,}/g) || [];
  for (const em of emailMatches.slice(0, 10)) {
    const cleaned = cleanExtractedEmail(em);
    if (cleaned) emails.add(cleaned);
  }
  const phoneMatches =
    bodyText.match(/(?:\+?\d{1,3}[\s.-]?)?(?:\(?\d{2,4}\)?[\s.-]?)\d{3,4}[\s.-]?\d{3,4}/g) || [];
  for (const ph of phoneMatches.slice(0, 10)) {
    const cleaned = cleanExtractedPhone(ph, defaultCountry);
    if (cleaned) phones.add(cleaned);
  }

  return {
    title,
    metaDescription,
    ogSiteName,
    ogTitle,
    headings,
    jsonLdNames,
    jsonLdLocations,
    phones: Array.from(phones),
    emails: Array.from(emails),
    contactInternalLinks: Array.from(contactInternalLinks).slice(0, 2),
    bodyText: bodyText.slice(0, 10_000),
  };
}

export async function defaultSearchDuckDuckGoLite(
  query: string
): Promise<SearchCandidateResult[]> {
  const customSearchUrl = process.env.WEBSITE_SEARCH_URL?.trim();
  const elapsed = Date.now() - lastSearchCallAt;
  if (lastSearchCallAt > 0 && elapsed < 900) {
    await new Promise((r) => setTimeout(r, 900 - elapsed));
  }
  lastSearchCallAt = Date.now();

  const endpoint = customSearchUrl
    ? `${customSearchUrl}${customSearchUrl.includes('?') ? '&' : '?'}q=${encodeURIComponent(query)}`
    : `https://lite.duckduckgo.com/lite/?q=${encodeURIComponent(query)}`;

  const res = await fetch(endpoint, {
    method: 'GET',
    headers: {
      'User-Agent':
        'Mozilla/5.0 (Windows NT 10.0; Win64; x64) AppleWebKit/537.36 (KHTML, like Gecko) Chrome/124.0.0.0 Safari/537.36',
      Accept: 'text/html,application/xhtml+xml,application/json',
      'Accept-Language': 'en-US,en;q=0.9',
    },
    signal: AbortSignal.timeout(7000),
  });

  if (res.status === 202 || res.status === 429 || !res.ok) {
    return [];
  }

  const contentType = res.headers.get('content-type') || '';
  if (contentType.includes('application/json')) {
    const json = (await res.json().catch(() => null)) as {
      results?: Array<{ url?: string; title?: string; content?: string; snippet?: string }>;
    } | null;
    if (!json?.results) return [];
    return json.results
      .filter((r) => typeof r.url === 'string')
      .map((r) => ({
        url: String(r.url),
        title: String(r.title || ''),
        snippet: String(r.content || r.snippet || ''),
        query,
      }));
  }

  const html = await res.text();
  if (/anomaly|captcha|blocked/i.test(html.slice(0, 2000))) {
    return [];
  }

  const $ = cheerio.load(html);
  const results: SearchCandidateResult[] = [];

  $('a').each((_, el) => {
    const rawHref = ($(el).attr('href') || '').trim();
    if (!rawHref) return;
    let resolvedUrl: string | null = null;
    if (rawHref.includes('uddg=')) {
      try {
        const u = new URL(
          rawHref.startsWith('//') ? `https:${rawHref}` : rawHref,
          'https://lite.duckduckgo.com'
        );
        resolvedUrl = u.searchParams.get('uddg');
      } catch {
        resolvedUrl = null;
      }
    } else if (/^https?:\/\//i.test(rawHref) && !rawHref.includes('duckduckgo.com')) {
      resolvedUrl = rawHref;
    }

    if (!resolvedUrl) return;
    const title = $(el).text().replace(/\s+/g, ' ').trim();
    const rowText = $(el).closest('tr').next('tr').text().replace(/\s+/g, ' ').trim();
    results.push({
      url: resolvedUrl,
      title,
      snippet: rowText.slice(0, 300),
      query,
    });
  });

  return results;
}

async function defaultFetchWikidataWebsite(wikidataId: string): Promise<string | null> {
  if (!/^Q\d+$/i.test(wikidataId.trim())) return null;
  const qid = wikidataId.trim().toUpperCase();
  const res = await fetch(`https://www.wikidata.org/wiki/Special:EntityData/${qid}.json`, {
    headers: { 'User-Agent': DEFAULT_CRAWLER_USER_AGENT, Accept: 'application/json' },
    signal: AbortSignal.timeout(5000),
  });
  if (!res.ok) return null;
  const payload = (await res.json().catch(() => null)) as {
    entities?: Record<
      string,
      {
        claims?: {
          P856?: Array<{ mainsnak?: { datavalue?: { value?: string } } }>;
        };
      }
    >;
  } | null;
  const officialUrl = payload?.entities?.[qid]?.claims?.P856?.[0]?.mainsnak?.datavalue?.value;
  if (!officialUrl) return null;
  return normalizeWebsiteUrl(officialUrl, { upgradeToHttps: true, rejectNonOfficial: true });
}

export class WebsiteDiscoveryService {
  private readonly searchWeb: (query: string) => Promise<SearchCandidateResult[]>;
  private readonly fetchPage: (url: string, timeoutMs?: number) => Promise<FetchSecureResult>;
  private readonly resolveHostname: (hostname: string) => Promise<string>;
  private readonly fetchWikidataWebsite: (wikidataId: string) => Promise<string | null>;
  private readonly lookupOsmBrandWebsite?: (
    businessName: string,
    country?: string
  ) => Promise<string | null>;
  private readonly now: () => Date;
  private readonly brandResultCache = new Map<string, WebsiteDiscoveryOutcome>();
  private readonly osmBrandWebsiteCache = new Map<string, string | null>();
  private searchRateLimited = false;

  constructor(
    private readonly db?: FirestoreRestClient,
    deps?: WebsiteDiscoveryDeps
  ) {
    this.searchWeb = deps?.searchWeb || defaultSearchDuckDuckGoLite;
    this.fetchPage =
      deps?.fetchPage ||
      ((url: string, timeoutMs = 6500) =>
        fetchPublicPageSecure(url, { timeoutMs, maxRedirects: 5 }));
    this.resolveHostname = deps?.resolveHostname || assertSafeHostname;
    this.fetchWikidataWebsite = deps?.fetchWikidataWebsite || defaultFetchWikidataWebsite;
    this.lookupOsmBrandWebsite = deps?.lookupOsmBrandWebsite;
    this.now = deps?.now || (() => new Date());
  }

  private async resolveSiblingOsmWebsite(
    businessName: string,
    country?: string
  ): Promise<string | null> {
    const brandKey = normalizeBrandKey(businessName);
    if (!brandKey || brandKey.length < 4) return null;
    if (this.osmBrandWebsiteCache.has(brandKey)) {
      return this.osmBrandWebsiteCache.get(brandKey) ?? null;
    }

    if (this.lookupOsmBrandWebsite) {
      const custom = await this.lookupOsmBrandWebsite(businessName, country).catch(() => null);
      this.osmBrandWebsiteCache.set(brandKey, custom);
      return custom;
    }

    // Targeted Overpass sibling brand lookup for single-lead website retry
    try {
      const safeRegex = businessName
        .trim()
        .replace(/[.*+?^${}()|[\]\\]/g, '\\$&')
        .slice(0, 80);
      const ql = `[out:json][timeout:8];(node["name"~"^${safeRegex}$",i]["website"];node["name"~"^${safeRegex}$",i]["contact:website"];node["name"~"^${safeRegex}$",i]["brand:website"];way["name"~"^${safeRegex}$",i]["website"];);out tags 5;`;
      const mirror =
        (country || '').toLowerCase().includes('india')
          ? 'https://ovp.dresel.systems/api-as/interpreter'
          : 'https://overpass-api.de/api/interpreter';
      const res = await fetch(mirror, {
        method: 'POST',
        headers: {
          'Content-Type': 'application/x-www-form-urlencoded; charset=UTF-8',
          'User-Agent': DEFAULT_CRAWLER_USER_AGENT,
        },
        body: new URLSearchParams({ data: ql }).toString(),
        signal: AbortSignal.timeout(4500),
      });
      if (res.ok) {
        const json = (await res.json().catch(() => null)) as {
          elements?: Array<{ tags?: Record<string, string> }>;
        } | null;
        for (const el of json?.elements || []) {
          if (!el.tags) continue;
          const extracted = extractWebsiteFromOsmTags(el.tags);
          if (extracted.websiteUrl) {
            this.osmBrandWebsiteCache.set(brandKey, extracted.websiteUrl);
            return extracted.websiteUrl;
          }
        }
      }
    } catch {
      // Non-fatal fallback
    }

    this.osmBrandWebsiteCache.set(brandKey, null);
    return null;
  }

  async verifyWebsiteCandidate(
    subject: WebsiteDiscoverySubject,
    candidate: WebsiteCandidateInput,
    options?: { checkContactSubpage?: boolean }
  ): Promise<VerifiedWebsiteEvaluation> {
    const nowNormalized = normalizeWebsiteUrl(candidate.url, { upgradeToHttps: true });
    if (!nowNormalized) {
      return {
        candidateUrl: candidate.url,
        finalUrl: null,
        normalizedDomain: null,
        discoverySource: candidate.source,
        status: 'rejected',
        confidenceScore: 0,
        dnsResolved: false,
        httpStatus: null,
        siteTitle: '',
        metaDescription: '',
        matchedSignals: [],
        rejectionReason: 'Malformed or unsafe URL.',
      };
    }

    const hostClass = classifyNonOfficialWebsite(nowNormalized);
    if (hostClass.excluded) {
      return {
        candidateUrl: nowNormalized,
        finalUrl: null,
        normalizedDomain: normalizeDomain(nowNormalized),
        discoverySource: candidate.source,
        status: 'rejected',
        confidenceScore: 0,
        dnsResolved: false,
        httpStatus: null,
        siteTitle: '',
        metaDescription: '',
        matchedSignals: [],
        rejectionReason: hostClass.reason || 'Non-official website.',
      };
    }

    const urlValidation = validatePublicHttpUrl(nowNormalized);
    if (!urlValidation.valid || !urlValidation.url) {
      return {
        candidateUrl: nowNormalized,
        finalUrl: null,
        normalizedDomain: null,
        discoverySource: candidate.source,
        status: 'rejected',
        confidenceScore: 0,
        dnsResolved: false,
        httpStatus: null,
        siteTitle: '',
        metaDescription: '',
        matchedSignals: [],
        rejectionReason: urlValidation.reason || 'Invalid public HTTP URL.',
      };
    }

    // 1. Check DNS resolution (fast check + SSRF IP safety)
    let dnsResolved = false;
    try {
      await this.resolveHostname(urlValidation.url.hostname);
      dnsResolved = true;
    } catch (err) {
      return {
        candidateUrl: nowNormalized,
        finalUrl: null,
        normalizedDomain: normalizeDomain(nowNormalized),
        discoverySource: candidate.source,
        status: 'rejected',
        confidenceScore: 0,
        dnsResolved: false,
        httpStatus: null,
        siteTitle: '',
        metaDescription: '',
        matchedSignals: [],
        rejectionReason: err instanceof Error ? err.message : 'Domain did not resolve in DNS.',
      };
    }

    // 2. Fetch safely (preferring HTTPS, falling back to HTTP only if HTTPS fails)
    let fetchResult: FetchSecureResult | null = null;
    try {
      fetchResult = await this.fetchPage(nowNormalized, 6500);
    } catch (httpsErr) {
      const origWasHttp = /^http:\/\//i.test(candidate.url.trim());
      if (origWasHttp) {
        const httpFallback = normalizeWebsiteUrl(candidate.url, { upgradeToHttps: false });
        if (httpFallback) {
          try {
            fetchResult = await this.fetchPage(httpFallback, 6500);
          } catch {
            fetchResult = null;
          }
        }
      }
      if (!fetchResult) {
        const errMsg = httpsErr instanceof Error ? httpsErr.message : 'Website unreachable.';
        // Keep OSM-tagged domain only as unverified when it resolved in DNS but timed out / blocked TLS
        return {
          candidateUrl: nowNormalized,
          finalUrl: null,
          normalizedDomain: normalizeDomain(nowNormalized),
          discoverySource: candidate.source,
          status: candidate.source === 'osm_tag' ? 'website_unverified' : 'rejected',
          confidenceScore: candidate.source === 'osm_tag' ? 35 : 0,
          dnsResolved,
          httpStatus: null,
          siteTitle: '',
          metaDescription: '',
          matchedSignals: candidate.source === 'osm_tag' ? ['dns_resolved', 'osm_tag_listed'] : [],
          rejectionReason: errMsg,
        };
      }
    }

    const finalUrl =
      normalizeWebsiteUrl(fetchResult.finalUrl || nowNormalized, { upgradeToHttps: false }) ||
      nowNormalized;
    const finalDomain = normalizeDomain(finalUrl);

    // Reject if redirects landed on a social media profile, directory, or map link
    const finalHostClass = classifyNonOfficialWebsite(finalUrl);
    if (finalHostClass.excluded) {
      return {
        candidateUrl: nowNormalized,
        finalUrl,
        normalizedDomain: finalDomain,
        discoverySource: candidate.source,
        status: 'rejected',
        confidenceScore: 0,
        dnsResolved,
        httpStatus: fetchResult.status,
        siteTitle: '',
        metaDescription: '',
        matchedSignals: [],
        rejectionReason: `Redirected to non-official host: ${finalHostClass.reason}`,
      };
    }

    // Handle HTTP >= 400 (anti-bot 403 on OSM tag stays website_unverified; external probe/search is rejected)
    if (fetchResult.status >= 400 || !fetchResult.html.trim()) {
      const keepUnverified =
        candidate.source === 'osm_tag' ||
        ((fetchResult.status === 403 || fetchResult.status === 429) &&
          Boolean(candidate.searchTitle) &&
          candidate.source === 'web_search');
      return {
        candidateUrl: nowNormalized,
        finalUrl,
        normalizedDomain: finalDomain,
        discoverySource: candidate.source,
        status: keepUnverified ? 'website_unverified' : 'rejected',
        confidenceScore: keepUnverified ? 38 : 0,
        dnsResolved,
        httpStatus: fetchResult.status,
        siteTitle: candidate.searchTitle || '',
        metaDescription: '',
        matchedSignals: keepUnverified ? ['dns_resolved', `http_${fetchResult.status}`] : [],
        rejectionReason: `HTTP ${fetchResult.status} returned when verifying ownership.`,
      };
    }

    // 3. Extract metadata & signals
    const defaultCountry = subject.country || 'US';
    const signals = extractPageVerificationSignals(fetchResult.html, finalUrl, defaultCountry);

    if (!signals.title && !signals.metaDescription && signals.bodyText.length < 40) {
      return {
        candidateUrl: nowNormalized,
        finalUrl,
        normalizedDomain: finalDomain,
        discoverySource: candidate.source,
        status: candidate.source === 'osm_tag' ? 'website_unverified' : 'rejected',
        confidenceScore: candidate.source === 'osm_tag' ? 35 : 0,
        dnsResolved,
        httpStatus: fetchResult.status,
        siteTitle: '',
        metaDescription: '',
        matchedSignals: candidate.source === 'osm_tag' ? ['dns_resolved', `http_${fetchResult.status}`] : [],
        rejectionReason: 'Page returned empty or non-renderable content.',
      };
    }

    const rawHtmlCombined = `${signals.title} ${signals.metaDescription} ${signals.bodyText}`;
    if (
      PARKED_OR_ERROR_PATTERNS.some((re) => re.test(rawHtmlCombined)) ||
      NON_OFFICIAL_DIRECTORY_CONTENT_PATTERNS.some((re) => re.test(rawHtmlCombined))
    ) {
      return {
        candidateUrl: nowNormalized,
        finalUrl,
        normalizedDomain: finalDomain,
        discoverySource: candidate.source,
        status: 'rejected',
        confidenceScore: 0,
        dnsResolved,
        httpStatus: fetchResult.status,
        siteTitle: signals.title,
        metaDescription: signals.metaDescription,
        matchedSignals: [],
        rejectionReason: 'Detected parked domain or third-party directory page.',
      };
    }

    let combinedBody = signals.bodyText;
    const extraPhones = [...signals.phones];
    const extraEmails = [...signals.emails];

    // Check 1 internal contact/about page if homepage lacks explicit city or phone evidence
    const cityLower = (subject.city || '').trim().toLowerCase();
    const hasCityOnHome = cityLower.length >= 3 && rawHtmlCombined.toLowerCase().includes(cityLower);
    if (
      options?.checkContactSubpage !== false &&
      !hasCityOnHome &&
      signals.contactInternalLinks.length > 0
    ) {
      try {
        const sub = await this.fetchPage(signals.contactInternalLinks[0], 4500);
        if (sub.status < 400 && sub.html) {
          const subSignals = extractPageVerificationSignals(sub.html, sub.finalUrl || signals.contactInternalLinks[0], defaultCountry);
          combinedBody += ` ${subSignals.bodyText.slice(0, 4000)}`;
          extraPhones.push(...subSignals.phones);
          extraEmails.push(...subSignals.emails);
        }
      } catch {
        // Non-fatal if subpage fetch fails
      }
    }

    // 4. Score Ownership Confidence (0..100)
    const matchedSignals: string[] = ['dns_resolved', `http_${fetchResult.status}`];
    let score = 0;

    const brandMetaText = [
      signals.title,
      signals.ogSiteName,
      signals.ogTitle,
      signals.headings,
      ...signals.jsonLdNames,
      signals.metaDescription,
    ]
      .filter(Boolean)
      .join(' ');
    const fullEvidenceText = `${brandMetaText} ${signals.jsonLdLocations.join(' ')} ${combinedBody}`;
    const fullLower = fullEvidenceText.toLowerCase();
    const brandMetaLower = brandMetaText.toLowerCase();
    const domainClean = (finalDomain || '').replace(/[^a-z0-9]/g, '').toLowerCase();

    const { distinctiveTokens } = tokenizeBrandName(subject.business_name);
    const brandPhrase = normalizeBrandKey(subject.business_name);
    const phraseFoundInMeta =
      brandPhrase.length >= 3 &&
      (normalizeBrandKey(brandMetaText).includes(brandPhrase) ||
        domainClean.includes(brandPhrase.replace(/\s+/g, '')));

    const matchedInMetaCount = distinctiveTokens.filter(
      (tk) =>
        tokenMatchesText(tk, brandMetaText) ||
        getWordForms(tk).some((f) => domainClean.includes(f))
    ).length;
    const matchedAnywhereCount = distinctiveTokens.filter(
      (tk) =>
        tokenMatchesText(tk, fullEvidenceText) ||
        getWordForms(tk).some((f) => domainClean.includes(f))
    ).length;

    const allDistinctiveMatched =
      distinctiveTokens.length > 0 && matchedAnywhereCount === distinctiveTokens.length;
    const strongDomainMatch =
      distinctiveTokens.length > 0 &&
      distinctiveTokens.every((tk) => getWordForms(tk).some((f) => domainClean.includes(f)));

    if (!allDistinctiveMatched && !phraseFoundInMeta) {
      // Prevent partial-word false positives (e.g., "Copper" alone matching Copper Price instead of "Copper Chimney")
      return {
        candidateUrl: nowNormalized,
        finalUrl,
        normalizedDomain: finalDomain,
        discoverySource: candidate.source,
        status: 'rejected',
        confidenceScore: 0,
        dnsResolved,
        httpStatus: fetchResult.status,
        siteTitle: signals.title,
        metaDescription: signals.metaDescription,
        matchedSignals: [],
        rejectionReason: `Business name "${subject.business_name}" did not match site content (${matchedAnywhereCount}/${distinctiveTokens.length} tokens matched).`,
      };
    }

    if (phraseFoundInMeta || matchedInMetaCount === distinctiveTokens.length) {
      score += 40;
      matchedSignals.push('business_name_meta_match');
    } else if (strongDomainMatch || allDistinctiveMatched) {
      score += 35;
      matchedSignals.push('business_name_content_match');
    }

    // Location & Geo checks
    const localityLower = (subject.locality || '').trim().toLowerCase();
    const stateLower = (subject.state || '').trim().toLowerCase();
    const countryLower = (subject.country || '').trim().toLowerCase();
    const postcodeMatch = (subject.address || '').match(/\b\d{5,6}\b/)?.[0] || '';
    const streetWords = (subject.address || '')
      .toLowerCase()
      .split(/[^a-z0-9]+/)
      .filter((w) => w.length >= 4 && !['road', 'street', 'lane', 'nagar', 'marg', 'west', 'east', 'north', 'south'].includes(w));

    let locationMatched = false;
    let strongLocationMatched = false;

    if (
      (cityLower.length >= 3 && fullLower.includes(cityLower)) ||
      (localityLower.length >= 3 && fullLower.includes(localityLower)) ||
      (postcodeMatch && fullLower.includes(postcodeMatch)) ||
      streetWords.some((sw) => fullLower.includes(sw))
    ) {
      score += 25;
      locationMatched = true;
      strongLocationMatched = true;
      matchedSignals.push('city_or_address_match');
    } else if (
      (stateLower.length >= 3 && fullLower.includes(stateLower)) ||
      (countryLower.length >= 3 && fullLower.includes(countryLower))
    ) {
      score += 15;
      locationMatched = true;
      matchedSignals.push('state_or_country_match');
    }

    // Check explicit geographic conflict (e.g., US/UK site when searching Mumbai, India)
    let locationMismatch = false;
    if (countryLower.includes('india') && !locationMatched) {
      const hasIndiaPhone = extraPhones.some((p) => p.startsWith('+91')) || /\+91/.test(fullLower);
      const isDotIn = Boolean(finalDomain && (finalDomain.endsWith('.in') || finalDomain.endsWith('.co.in')));
      if (hasIndiaPhone || isDotIn) {
        score += 10;
        locationMatched = true;
        matchedSignals.push(hasIndiaPhone ? 'india_phone_code' : 'cctld_in_match');
      } else if (
        /\b(?:united states|usa|texas|california|new york|florida|london|united kingdom|uk|australia|canada)\b/i.test(
          fullLower
        ) ||
        extraPhones.some((p) => p.startsWith('+1') || p.startsWith('+44'))
      ) {
        score -= 40;
        locationMismatch = true;
      }
    }

    // Phone & email ownership verification
    const normalizedLeadPhone = normalizePhone(subject.public_phone);
    let phoneMatched = false;
    if (normalizedLeadPhone) {
      const tail8 = normalizedLeadPhone.replace(/\D/g, '').slice(-8);
      if (
        tail8.length >= 7 &&
        extraPhones.some((p) => p.replace(/\D/g, '').endsWith(tail8))
      ) {
        score += 20;
        phoneMatched = true;
        matchedSignals.push('phone_exact_match');
      }
    } else if (extraPhones.length > 0) {
      score += 5;
      matchedSignals.push('public_phone_present');
    }

    if (subject.public_email) {
      const emailLower = subject.public_email.trim().toLowerCase();
      const emailHost = emailLower.split('@')[1] || '';
      if (
        extraEmails.includes(emailLower) ||
        (finalDomain && emailHost && !FREE_WEBMAIL_DOMAINS.has(emailHost) && emailHost === finalDomain)
      ) {
        score += 15;
        matchedSignals.push('email_domain_match');
      }
    }

    // Category relevance vs industry conflict
    if (INDUSTRY_CONFLICT_PATTERNS.some((re) => re.test(fullLower))) {
      return {
        candidateUrl: nowNormalized,
        finalUrl,
        normalizedDomain: finalDomain,
        discoverySource: candidate.source,
        status: 'rejected',
        confidenceScore: 0,
        dnsResolved,
        httpStatus: fetchResult.status,
        siteTitle: signals.title,
        metaDescription: signals.metaDescription,
        matchedSignals: [],
        rejectionReason: 'Site content belongs to an unrelated industry.',
      };
    }

    const catSignals = getCategorySignals(subject.category);
    if (catSignals.some((cs) => fullLower.includes(cs))) {
      score += 15;
      matchedSignals.push('category_signal_match');
    }

    // Multi-word deep path penalty on non-brand hosts (catches unindexed local directories)
    try {
      const finalPath = new URL(finalUrl).pathname.replace(/^\/+|\/+$/g, '');
      if (finalPath.length > 15 && !strongDomainMatch && !brandMetaLower.includes(brandPhrase)) {
        score -= 25;
      }
    } catch {
      // ignore path check error
    }

    // Corroboration bonus when listed in OSM / Wikidata
    if (
      candidate.source === 'osm_tag' ||
      candidate.source === 'osm_brand_match' ||
      candidate.source === 'wikidata' ||
      candidate.source === 'email_domain'
    ) {
      score += 10;
      matchedSignals.push(`source_${candidate.source}`);
    }

    const confidenceScore = Math.max(0, Math.min(100, score));
    const hasOwnershipProof =
      strongLocationMatched ||
      phoneMatched ||
      (locationMatched && matchedSignals.includes('category_signal_match'));

    const isProbeCandidate = candidate.source === 'domain_probe';
    const status: VerifiedWebsiteEvaluation['status'] =
      !locationMismatch &&
      confidenceScore >= 65 &&
      (hasOwnershipProof ||
        candidate.source === 'osm_tag' ||
        candidate.source === 'osm_brand_match' ||
        candidate.source === 'wikidata')
        ? 'website_verified'
        : !isProbeCandidate && confidenceScore >= 35 && !locationMismatch
        ? 'website_unverified'
        : 'rejected';

    return {
      candidateUrl: nowNormalized,
      finalUrl,
      normalizedDomain: finalDomain,
      discoverySource: candidate.source,
      status,
      confidenceScore: status === 'rejected' ? 0 : confidenceScore,
      dnsResolved,
      httpStatus: fetchResult.status,
      siteTitle: signals.title,
      metaDescription: signals.metaDescription,
      matchedSignals,
      rejectionReason:
        status === 'rejected'
          ? 'Insufficient location or business ownership evidence.'
          : undefined,
    };
  }

  async discoverAndVerifyWebsite(
    subject: WebsiteDiscoverySubject,
    options?: {
      siblingBrandWebsites?: Map<string, string>;
      deepSearch?: boolean;
    }
  ): Promise<WebsiteDiscoveryOutcome> {
    const verifiedAt = this.now().toISOString();

    // Never overwrite an already verified website with a failed/unverified lookup
    const hasExistingVerified = shouldPreserveExistingVerifiedWebsite(
      subject.existingWebsiteUrl,
      subject.existingVerificationStatus
    );

    const cacheKey = `${normalizeBrandKey(subject.business_name)}::${(subject.city || subject.locality || subject.country || '').toLowerCase()}::${Boolean(subject.existingWebsiteUrl)}`;
    if (!options?.deepSearch && this.brandResultCache.has(cacheKey)) {
      return this.brandResultCache.get(cacheKey)!;
    }

    const candidates: WebsiteCandidateInput[] = [];
    const seenNormalizedUrls = new Set<string>();
    const rejectedCandidates: Array<{ url: string; reason: string }> = [];

    const queueCandidate = (
      rawUrl: string | null | undefined,
      source: WebsiteDiscoverySource,
      meta?: { searchTitle?: string; searchSnippet?: string }
    ) => {
      if (!rawUrl) return;
      const normalized = normalizeWebsiteUrl(rawUrl, { upgradeToHttps: true });
      if (!normalized) {
        rejectedCandidates.push({ url: rawUrl, reason: 'Invalid URL format.' });
        return;
      }
      const classification = classifyNonOfficialWebsite(normalized);
      if (classification.excluded) {
        rejectedCandidates.push({
          url: normalized,
          reason: classification.reason || 'Excluded non-official host.',
        });
        return;
      }
      const host = normalizeDomain(normalized);
      const dedupeKey = host ? `${host}::${new URL(normalized).pathname}` : normalized;
      if (seenNormalizedUrls.has(dedupeKey)) return;
      seenNormalizedUrls.add(dedupeKey);
      candidates.push({
        url: normalized,
        source,
        searchTitle: meta?.searchTitle,
        searchSnippet: meta?.searchSnippet,
      });
    };

    // Stage 0: Existing URL from source (or additional OSM tags) + corporate email domain
    if (subject.existingWebsiteUrl) {
      queueCandidate(
        subject.existingWebsiteUrl,
        (subject.existingDiscoverySource as WebsiteDiscoverySource) || 'osm_tag'
      );
    }
    if (subject.raw_tags) {
      const osmExtracted = extractWebsiteFromOsmTags(subject.raw_tags);
      if (osmExtracted.websiteUrl) {
        queueCandidate(osmExtracted.websiteUrl, 'osm_tag');
      }
      for (const r of osmExtracted.rejectedUrls) {
        rejectedCandidates.push({ url: r.url, reason: `${r.tag}: ${r.reason}` });
      }
    }
    if (subject.public_email && subject.public_email.includes('@')) {
      const emailDomain = subject.public_email.split('@')[1]?.trim().toLowerCase();
      if (emailDomain && !FREE_WEBMAIL_DOMAINS.has(emailDomain)) {
        queueCandidate(`https://${emailDomain}/`, 'email_domain');
      }
    }

    // Check early Stage 0 verification before spending network calls on search
    let bestUnverified: VerifiedWebsiteEvaluation | null = null;

    const evaluateBatch = async (batch: WebsiteCandidateInput[]) => {
      for (const cand of batch) {
        const evaluation = await this.verifyWebsiteCandidate(subject, cand, {
          checkContactSubpage: options?.deepSearch !== false || cand.source === 'osm_tag',
        });
        if (evaluation.status === 'website_verified') {
          return evaluation;
        }
        if (evaluation.status === 'website_unverified') {
          if (!bestUnverified || evaluation.confidenceScore > bestUnverified.confidenceScore) {
            bestUnverified = evaluation;
          }
        } else if (evaluation.rejectionReason) {
          rejectedCandidates.push({
            url: evaluation.candidateUrl,
            reason: evaluation.rejectionReason,
          });
        }
      }
      return null;
    };

    const verifiedStage0 = await evaluateBatch(candidates.splice(0));
    if (verifiedStage0) {
      const out = this.buildOutcome(verifiedStage0, verifiedAt, rejectedCandidates);
      this.brandResultCache.set(cacheKey, out);
      return out;
    }

    // Stage 1: Sibling OSM Brand Match + Wikidata P856 Official Website
    const brandKey = normalizeBrandKey(subject.business_name);
    const batchSiblingUrl = brandKey ? options?.siblingBrandWebsites?.get(brandKey) : undefined;
    if (batchSiblingUrl) {
      queueCandidate(batchSiblingUrl, 'osm_brand_match');
    } else if (options?.deepSearch) {
      const queriedOsmUrl = await this.resolveSiblingOsmWebsite(
        subject.business_name,
        subject.country
      );
      if (queriedOsmUrl) queueCandidate(queriedOsmUrl, 'osm_brand_match');
    }

    const wikidataId = subject.raw_tags?.['brand:wikidata'] || subject.raw_tags?.wikidata;
    if (wikidataId) {
      const wdUrl = await this.fetchWikidataWebsite(wikidataId).catch(() => null);
      if (wdUrl) queueCandidate(wdUrl, 'wikidata');
    }

    const verifiedStage1 = await evaluateBatch(candidates.splice(0));
    if (verifiedStage1) {
      const out = this.buildOutcome(verifiedStage1, verifiedAt, rejectedCandidates);
      this.brandResultCache.set(cacheKey, out);
      return out;
    }

    // Stage 2: Multi-stage Free Web Search (exact name + location, then name + city + category)
    if (!this.searchRateLimited || options?.deepSearch) {
      const locationPart = [subject.locality, subject.city, subject.country]
        .filter(Boolean)
        .slice(0, 2)
        .join(' ');
      const queries = Array.from(
        new Set(
          [
            `"${subject.business_name}" ${locationPart}`.trim(),
            `${subject.business_name} ${subject.city || locationPart} ${subject.category}`.trim(),
          ].filter((q) => q.length >= 4)
        )
      );

      for (const query of queries) {
        try {
          const searchResults = await this.searchWeb(query);
          if (searchResults.length === 0 && !options?.deepSearch) {
            this.searchRateLimited = true;
          }
          for (const sr of searchResults.slice(0, 8)) {
            queueCandidate(sr.url, 'web_search', {
              searchTitle: sr.title,
              searchSnippet: sr.snippet,
            });
          }
          if (candidates.length >= 3) break;
        } catch {
          // Non-fatal: continue to domain verification fallback
        }
      }

      const verifiedStage2 = await evaluateBatch(candidates.splice(0, 5));
      if (verifiedStage2) {
        const out = this.buildOutcome(verifiedStage2, verifiedAt, rejectedCandidates);
        this.brandResultCache.set(cacheKey, out);
        return out;
      }
    }

    // Stage 3: Controlled Brand Domain Candidates (DNS pre-checked + strict content verification)
    const probeUrls = buildDomainProbeCandidates(
      subject.business_name,
      subject.country,
      subject.category
    );
    for (const pUrl of probeUrls) {
      queueCandidate(pUrl, 'domain_probe');
    }

    // Pre-filter probe candidates with DNS + SSRF check before full HTTP verification
    const dnsReachableProbes: WebsiteCandidateInput[] = [];
    for (const cand of candidates.splice(0)) {
      try {
        const host = new URL(cand.url).hostname;
        await this.resolveHostname(host);
        dnsReachableProbes.push(cand);
      } catch {
        // NXDOMAIN or blocked host — skip fast without HTTP call
      }
    }

    const verifiedStage3 = await evaluateBatch(dnsReachableProbes.slice(0, 4));
    if (verifiedStage3) {
      const out = this.buildOutcome(verifiedStage3, verifiedAt, rejectedCandidates);
      this.brandResultCache.set(cacheKey, out);
      return out;
    }

    // Preserve already-verified website if re-check failed to confirm a replacement
    if (hasExistingVerified && subject.existingWebsiteUrl) {
      const preserved: WebsiteDiscoveryOutcome = {
        websiteUrl: subject.existingWebsiteUrl,
        normalizedDomain: normalizeDomain(subject.existingWebsiteUrl),
        verificationStatus: 'website_verified',
        confidenceScore: 80,
        discoverySource:
          (subject.existingDiscoverySource as WebsiteDiscoverySource) || 'osm_tag',
        verifiedAt,
        dnsResolved: true,
        httpStatus: null,
        finalUrl: subject.existingWebsiteUrl,
        siteTitle: '',
        metaDescription: '',
        matchedSignals: ['preserved_existing_verified_website'],
        rejectedCandidates: rejectedCandidates.slice(0, 12),
        preservedExistingVerified: true,
      };
      this.brandResultCache.set(cacheKey, preserved);
      return preserved;
    }

    if (bestUnverified) {
      const unverifiedOut = this.buildOutcome(bestUnverified, verifiedAt, rejectedCandidates);
      this.brandResultCache.set(cacheKey, unverifiedOut);
      return unverifiedOut;
    }

    const notFound: WebsiteDiscoveryOutcome = {
      websiteUrl: null,
      normalizedDomain: null,
      verificationStatus: 'website_not_found',
      confidenceScore: 0,
      discoverySource: 'none',
      verifiedAt,
      dnsResolved: false,
      httpStatus: null,
      finalUrl: null,
      siteTitle: '',
      metaDescription: '',
      matchedSignals: [],
      rejectedCandidates: rejectedCandidates.slice(0, 12),
    };
    this.brandResultCache.set(cacheKey, notFound);
    return notFound;
  }

  private buildOutcome(
    evaluation: VerifiedWebsiteEvaluation,
    verifiedAt: string,
    rejectedCandidates: Array<{ url: string; reason: string }>
  ): WebsiteDiscoveryOutcome {
    const finalUrl = evaluation.finalUrl || evaluation.candidateUrl;
    const normalizedFinal =
      normalizeWebsiteUrl(finalUrl, { upgradeToHttps: false }) || evaluation.candidateUrl;

    return {
      websiteUrl: normalizedFinal,
      normalizedDomain: evaluation.normalizedDomain || normalizeDomain(normalizedFinal),
      verificationStatus:
        evaluation.status === 'website_verified' ? 'website_verified' : 'website_unverified',
      confidenceScore: evaluation.confidenceScore,
      discoverySource: evaluation.discoverySource,
      verifiedAt,
      dnsResolved: evaluation.dnsResolved,
      httpStatus: evaluation.httpStatus,
      finalUrl: normalizedFinal,
      siteTitle: evaluation.siteTitle,
      metaDescription: evaluation.metaDescription,
      matchedSignals: evaluation.matchedSignals,
      rejectedCandidates: rejectedCandidates.slice(0, 12),
    };
  }

  async discoverAndVerifyForLead(params: {
    organisationId: string;
    leadId: string;
    actorId: string;
  }): Promise<{ lead: Lead; discovery: WebsiteDiscoveryOutcome; evidence: WebsiteDiscoveryEvidence }> {
    if (!this.db) {
      throw new Error('Database client is required for lead website discovery.');
    }

    const lead = await this.db.getDoc<Lead>('leads', params.leadId);
    if (!lead || lead.organisation_id !== params.organisationId) {
      throw new Error('Lead not found in your organisation.');
    }

    const campaign = await this.db.getDoc<Campaign>('campaigns', lead.campaign_id).catch(() => null);
    const countryFallback = lead.country || campaign?.country || '';
    const cityFallback = lead.city || (!lead.address ? campaign?.location || '' : '');

    // Gather existing org leads' verified websites for sibling brand reuse (e.g. multi-branch OSM restaurants)
    const orgLeads = await this.db
      .listByOrg<Lead>('leads', params.organisationId)
      .catch(() => [] as Lead[]);
    const siblingBrandWebsites = new Map<string, string>();
    for (const row of orgLeads) {
      if (
        row.id !== lead.id &&
        row.website_url &&
        (row.verification_status === 'website_verified' || row.verification_status === 'contact_verified')
      ) {
        const key = normalizeBrandKey(row.business_name);
        if (key && !siblingBrandWebsites.has(key)) {
          siblingBrandWebsites.set(key, row.website_url);
        }
      }
    }

    const discovery = await this.discoverAndVerifyWebsite(
      {
        business_name: lead.business_name,
        category: lead.category,
        address: lead.address,
        locality: lead.locality,
        city: cityFallback,
        state: lead.state,
        country: countryFallback,
        public_phone: lead.public_phone,
        public_email: lead.public_email,
        existingWebsiteUrl: lead.website_url,
        existingVerificationStatus: lead.verification_status || null,
        existingDiscoverySource: lead.website_discovery_source || null,
      },
      { siblingBrandWebsites, deepSearch: true }
    );

    const nowIso = this.now().toISOString();
    const shouldPreserve = shouldPreserveExistingVerifiedWebsite(
      lead.website_url,
      lead.verification_status
    );

    const nextVerificationStatus: LeadVerificationStatus =
      shouldPreserve && lead.verification_status === 'contact_verified'
        ? 'contact_verified'
        : shouldPreserve && discovery.verificationStatus !== 'website_verified'
        ? (lead.verification_status as LeadVerificationStatus)
        : discovery.verificationStatus;

    const nextWebsiteUrl =
      shouldPreserve && discovery.verificationStatus !== 'website_verified'
        ? lead.website_url
        : discovery.websiteUrl;

    const nextNormalizedDomain =
      shouldPreserve && discovery.verificationStatus !== 'website_verified'
        ? lead.normalized_domain
        : discovery.normalizedDomain;

    const updatedLead = await this.db.patchDoc<Lead>('leads', lead.id, {
      website_url: nextWebsiteUrl,
      normalized_domain: nextNormalizedDomain,
      verification_status: nextVerificationStatus,
      website_confidence: discovery.confidenceScore,
      website_discovery_source: discovery.discoverySource,
      website_verified_at: discovery.verifiedAt,
      last_activity_at: nowIso,
    });

    const findings: WebsiteFinding[] = [];
    if (discovery.verificationStatus === 'website_verified') {
      findings.push({
        code: 'WEBSITE_VERIFIED',
        severity: 'info',
        title: `Official Website Verified (${discovery.confidenceScore}/100)`,
        detail: `Matched ${discovery.matchedSignals.join(', ')} via ${discovery.discoverySource}.`,
        evidence_url: discovery.finalUrl || discovery.websiteUrl || 'website_discovery',
      });
    } else if (discovery.verificationStatus === 'website_unverified') {
      findings.push({
        code: 'WEBSITE_UNVERIFIED',
        severity: 'warning',
        title: `Candidate Website Needs Review (${discovery.confidenceScore}/100)`,
        detail: `Found candidate domain via ${discovery.discoverySource}, but ownership proof was partial.`,
        evidence_url: discovery.finalUrl || discovery.websiteUrl || 'website_discovery',
      });
    } else {
      findings.push({
        code: 'WEBSITE_NOT_FOUND',
        severity: 'opportunity',
        title: 'No Verified Official Website Found',
        detail: `Checked OSM tags, web search, and brand domains; rejected ${discovery.rejectedCandidates.length} non-official or unrelated candidate(s).`,
        evidence_url: lead.source_url || 'directory_listing',
      });
    }

    const evidence = await this.db.createDoc<WebsiteDiscoveryEvidence>(
      'research_evidence',
      {
        organisation_id: params.organisationId,
        lead_id: lead.id,
        evidence_kind: 'website_discovery',
        source_name: discovery.discoverySource,
        source_url: discovery.finalUrl || discovery.websiteUrl,
        source_identifier: lead.source_record_id || null,
        evidence_type: 'website_verification',
        site_status: discovery.verificationStatus,
        audited_at: discovery.verifiedAt,
        extracted_content: {
          confidence_score: discovery.confidenceScore,
          discovery_source: discovery.discoverySource,
          candidate_url: discovery.websiteUrl,
          final_url: discovery.finalUrl,
          normalized_domain: discovery.normalizedDomain,
          http_status: discovery.httpStatus,
          dns_resolved: discovery.dnsResolved,
          site_title: discovery.siteTitle,
          meta_description: discovery.metaDescription,
          matched_signals: discovery.matchedSignals,
          rejected_candidates: discovery.rejectedCandidates.slice(0, 10),
        },
        findings,
      },
      { hasUpdatedAt: false }
    );

    await this.db.createDoc(
      'activities',
      {
        organisation_id: params.organisationId,
        campaign_id: lead.campaign_id,
        lead_id: lead.id,
        activity_type: 'website_discovery',
        description: discovery.websiteUrl
          ? `Website discovery for "${lead.business_name}": ${discovery.verificationStatus.replace(/_/g, ' ')} (${discovery.websiteUrl}, confidence ${discovery.confidenceScore}/100).`
          : `Website discovery for "${lead.business_name}": no verified official website found.`,
        actor_id: params.actorId,
      },
      { hasUpdatedAt: false }
    );

    return { lead: updatedLead, discovery, evidence };
  }
}
