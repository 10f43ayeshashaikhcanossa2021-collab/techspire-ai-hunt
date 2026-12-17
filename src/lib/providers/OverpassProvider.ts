import type {
  DiscoveryProvider,
  DiscoveryProviderResult,
  DiscoverySearchQuery,
} from '@/lib/providers/DiscoveryProvider';
import {
  classifyNonOfficialWebsite,
  normalizeDomain,
  normalizePhone,
  normalizeWebsiteUrl,
} from '@/lib/utils/normalization';
import type { DiscoveredBusinessRecord } from '@/types/domain';

interface NominatimPlace {
  display_name: string;
  boundingbox?: [string, string, string, string]; // [south, north, west, east]
}

interface OverpassElement {
  type: 'node' | 'way' | 'relation';
  id: number;
  lat?: number;
  lon?: number;
  center?: { lat: number; lon: number };
  tags?: Record<string, string>;
}

interface OverpassResponse {
  elements?: OverpassElement[];
  remark?: string;
}

interface CategoryMapEntry {
  tokens: string[];
  tags: Array<[string, string]>;
}

const CATEGORY_MAP: CategoryMapEntry[] = [
  {
    tokens: [
      'restaurant',
      'restaurants',
      'cafe',
      'cafes',
      'coffee',
      'bistro',
      'eatery',
      'dining',
      'food',
      'fast_food',
      'bakery',
      'bakeries',
      'pizza',
      'pub',
      'bar',
    ],
    tags: [
      ['amenity', 'restaurant'],
      ['amenity', 'cafe'],
      ['amenity', 'fast_food'],
      ['shop', 'bakery'],
    ],
  },
  {
    tokens: ['dentist', 'dentists', 'dental', 'orthodontist', 'teeth'],
    tags: [
      ['amenity', 'dentist'],
      ['healthcare', 'dentist'],
    ],
  },
  {
    tokens: [
      'clinic',
      'clinics',
      'medical',
      'doctor',
      'doctors',
      'physician',
      'healthcare',
      'hospital',
      'hospitals',
    ],
    tags: [
      ['amenity', 'clinic'],
      ['amenity', 'doctors'],
      ['healthcare', 'clinic'],
      ['healthcare', 'doctor'],
    ],
  },
  {
    tokens: ['law', 'lawyer', 'lawyers', 'attorney', 'attorneys', 'legal', 'notary'],
    tags: [
      ['office', 'lawyer'],
      ['office', 'notary'],
    ],
  },
  {
    tokens: ['accountant', 'accountants', 'accounting', 'cpa', 'tax', 'bookkeeper', 'audit'],
    tags: [
      ['office', 'accountant'],
      ['office', 'tax_advisor'],
    ],
  },
  {
    tokens: ['estate', 'realtor', 'realtors', 'property', 'broker'],
    tags: [['office', 'estate_agent']],
  },
  {
    tokens: ['fitness', 'gym', 'gyms', 'workout', 'yoga', 'pilates', 'crossfit'],
    tags: [
      ['leisure', 'fitness_centre'],
      ['leisure', 'sports_centre'],
    ],
  },
  {
    tokens: ['salon', 'salons', 'beauty', 'spa', 'spas', 'hairdresser', 'hair', 'barber'],
    tags: [
      ['shop', 'beauty'],
      ['shop', 'hairdresser'],
      ['leisure', 'spa'],
    ],
  },
  {
    tokens: ['auto', 'automotive', 'car', 'repair', 'mechanic', 'garage', 'vehicle', 'tire'],
    tags: [
      ['shop', 'car_repair'],
      ['craft', 'car_repair'],
    ],
  },
  {
    tokens: [
      'home',
      'plumber',
      'plumbing',
      'electrician',
      'hvac',
      'carpenter',
      'roofing',
      'contractor',
      'painting',
    ],
    tags: [
      ['craft', 'plumber'],
      ['craft', 'electrician'],
      ['craft', 'hvac'],
      ['craft', 'carpenter'],
    ],
  },
  {
    tokens: ['school', 'schools', 'tutoring', 'tutor', 'college', 'academy', 'education'],
    tags: [
      ['amenity', 'school'],
      ['amenity', 'college'],
      ['amenity', 'language_school'],
    ],
  },
  {
    tokens: ['hotel', 'hotels', 'motel', 'hospitality', 'resort', 'hostel', 'lodging', 'inn'],
    tags: [
      ['tourism', 'hotel'],
      ['tourism', 'motel'],
      ['tourism', 'guest_house'],
      ['tourism', 'hostel'],
    ],
  },
  {
    tokens: [
      'retail',
      'shop',
      'shops',
      'store',
      'stores',
      'boutique',
      'supermarket',
      'grocery',
      'convenience',
    ],
    tags: [
      ['shop', 'boutique'],
      ['shop', 'supermarket'],
      ['shop', 'department_store'],
      ['shop', 'convenience'],
    ],
  },
  {
    tokens: ['architect', 'architecture', 'interior', 'designer'],
    tags: [
      ['office', 'architect'],
      ['craft', 'interior_decorator'],
    ],
  },
  {
    tokens: ['it', 'software', 'tech', 'technology', 'web', 'digital', 'agency', 'saas'],
    tags: [
      ['office', 'it'],
      ['office', 'company'],
    ],
  },
  {
    tokens: ['pharmacy', 'pharmacies', 'chemist', 'drugstore'],
    tags: [['amenity', 'pharmacy']],
  },
  {
    tokens: ['vet', 'veterinary', 'animal'],
    tags: [['amenity', 'veterinary']],
  },
  {
    tokens: ['laundry', 'dry_cleaning', 'cleaners'],
    tags: [
      ['shop', 'laundry'],
      ['shop', 'dry_cleaning'],
    ],
  },
  {
    tokens: ['bank', 'financial', 'insurance'],
    tags: [
      ['amenity', 'bank'],
      ['office', 'financial'],
      ['office', 'insurance'],
    ],
  },
];

const PLACEHOLDER_NAMES = new Set([
  'test',
  'dummy',
  'sample',
  'placeholder',
  'unknown',
  'unnamed',
  'no name',
  'n/a',
  'na',
  'none',
  'tbd',
  'todo',
  'example',
  'acme',
]);

const PLACEHOLDER_DOMAINS = new Set([
  'example.com',
  'example.org',
  'example.net',
  'test.com',
  'localhost',
  '127.0.0.1',
  'invalid',
]);

const FAKE_PHONE_DIGITS = new Set([
  '0000000',
  '0000000000',
  '1234567',
  '1234567890',
  '9999999999',
  '5550100',
  '5550199',
]);

const geocodeCache = new Map<
  string,
  {
    expiresAt: number;
    value: {
      displayName: string;
      inferredCountry: string;
      bbox: [number, number, number, number];
    };
  }
>();

const overpassQueryCache = new Map<
  string,
  {
    expiresAt: number;
    value: { payload: OverpassResponse; usedMirror: string; durationMs: number };
  }
>();

const mirrorCooldowns = new Map<string, number>();
const MIRROR_COOLDOWN_MS = 2 * 60 * 1000;
const PER_MIRROR_TIMEOUT_MS = 13_000;
const OVERPASS_QL_TIMEOUT_SEC = 12;
const OVERALL_QUERY_BUDGET_MS = 42_000;

let lastNominatimCallAt = 0;

export function clearOverpassCaches() {
  geocodeCache.clear();
  overpassQueryCache.clear();
  mirrorCooldowns.clear();
  lastNominatimCallAt = 0;
}

export function resolveOsmTagFilters(category: string): Array<[string, string]> {
  const norm = category.toLowerCase().replace(/[^a-z0-9]+/g, ' ').trim();
  const words = norm.split(' ').filter(Boolean);

  for (const entry of CATEGORY_MAP) {
    if (
      words.some((w) => entry.tokens.includes(w)) ||
      entry.tokens.some((t) => norm.includes(t))
    ) {
      return entry.tags;
    }
  }

  const safeToken = norm.replace(/\s+/g, '_');
  if (safeToken.length >= 3 && !safeToken.includes('unmapped')) {
    return [
      ['office', safeToken],
      ['shop', safeToken],
      ['amenity', safeToken],
    ];
  }

  throw new Error(
    `Unsupported category "${category}". Please choose a recognized category (e.g., Restaurants & Cafes, Dental Clinic, Medical Clinic, Law Firm, Accounting Firm, Real Estate, Fitness Studio, Beauty Salon & Spa, Hotels, Retail Store, IT & Software Agency, Automotive Repair, Home Services).`
  );
}

export function resolveOverpassMirrors(bbox: [number, number, number, number]): string[] {
  const [south, west, north, east] = bbox;
  const midLat = (south + north) / 2;
  const midLon = (west + east) / 2;

  const mirrors: string[] = [];
  const customUrl = process.env.OVERPASS_API_URL;
  if (customUrl) mirrors.push(customUrl);

  if (midLat >= -15 && midLat <= 60 && midLon >= 45 && midLon <= 155) {
    mirrors.push('https://ovp.dresel.systems/api-as/interpreter');
  } else if (midLat >= 10 && midLat <= 75 && midLon >= -170 && midLon <= -50) {
    mirrors.push('https://ovp.dresel.systems/api-na/interpreter');
  } else if (midLat >= 35 && midLat <= 72 && midLon >= -25 && midLon <= 45) {
    mirrors.push('https://ovp.dresel.systems/api/interpreter');
  } else if (midLat >= -60 && midLat <= 15 && midLon >= -90 && midLon <= -30) {
    mirrors.push('https://ovp.dresel.systems/api-sa/interpreter');
  } else if (midLat >= -50 && midLat <= 0 && midLon >= 110 && midLon <= 180) {
    mirrors.push('https://ovp.dresel.systems/api-oc/interpreter');
  } else if (midLat >= -35 && midLat <= 38 && midLon >= -20 && midLon <= 55) {
    mirrors.push('https://ovp.dresel.systems/api-af/interpreter');
  }

  const globalPool = [
    'https://overpass.openstreetmap.fr/api/interpreter',
    'https://overpass-api.de/api/interpreter',
    'https://lz4.overpass-api.de/api/interpreter',
    'https://z.overpass-api.de/api/interpreter',
  ];

  for (const m of globalPool) {
    if (!mirrors.includes(m)) {
      mirrors.push(m);
    }
  }

  return mirrors;
}

function formatOsmAddress(tags: Record<string, string>): string {
  if (tags['addr:full']) {
    return tags['addr:full'].trim();
  }
  const parts = [
    tags['addr:housenumber'],
    tags['addr:street'] || tags['addr:road'] || tags['addr:place'],
    tags['addr:suburb'] || tags['addr:neighbourhood'] || tags['addr:quarter'],
    tags['addr:city'] || tags['addr:town'] || tags['addr:village'],
    tags['addr:state'],
    tags['addr:postcode'],
  ].filter(Boolean);
  return parts.join(', ');
}

const OSM_WEBSITE_PRIORITY_KEYS = [
  'website',
  'contact:website',
  'official_website',
  'website:official',
  'brand:website',
  'operator:website',
  'heritage:website',
  'website:en',
  'contact:url',
  'url',
];

export function sanitizeSourceWebsite(rawUrl?: string | null): string | null {
  const normalized = normalizeWebsiteUrl(rawUrl, {
    upgradeToHttps: true,
    rejectNonOfficial: true,
  });
  if (!normalized) return null;
  const domain = normalizeDomain(normalized);
  if (!domain || PLACEHOLDER_DOMAINS.has(domain) || domain.endsWith('.example')) {
    return null;
  }
  return normalized;
}

export function extractWebsiteFromOsmTags(tags: Record<string, string>): {
  websiteUrl: string | null;
  extractedFromTag: string | null;
  rejectedUrls: Array<{ tag: string; url: string; reason: string }>;
} {
  const candidateKeys: string[] = [];
  for (const key of OSM_WEBSITE_PRIORITY_KEYS) {
    if (tags[key]) candidateKeys.push(key);
  }
  for (const key of Object.keys(tags)) {
    const lower = key.toLowerCase();
    if (
      !candidateKeys.includes(key) &&
      (/(?:^|:)website(?::|$)/i.test(lower) || lower === 'homepage' || lower === 'contact:homepage')
    ) {
      candidateKeys.push(key);
    }
  }

  const rejectedUrls: Array<{ tag: string; url: string; reason: string }> = [];

  for (const key of candidateKeys) {
    const rawValue = (tags[key] || '').trim();
    if (!rawValue) continue;

    // OSM tags occasionally contain multiple semicolon-separated URLs
    const parts = rawValue
      .split(/[;\n]+/)
      .map((s) => s.trim())
      .filter(Boolean);

    for (const part of parts) {
      const normalized = normalizeWebsiteUrl(part, { upgradeToHttps: true });
      if (!normalized) {
        rejectedUrls.push({ tag: key, url: part, reason: 'Invalid URL format.' });
        continue;
      }

      const domain = normalizeDomain(normalized);
      if (!domain || PLACEHOLDER_DOMAINS.has(domain) || domain.endsWith('.example')) {
        rejectedUrls.push({ tag: key, url: normalized, reason: 'Placeholder domain.' });
        continue;
      }

      const classification = classifyNonOfficialWebsite(normalized);
      if (classification.excluded) {
        rejectedUrls.push({
          tag: key,
          url: normalized,
          reason: classification.reason || 'Non-official website.',
        });
        continue;
      }

      return {
        websiteUrl: normalized,
        extractedFromTag: key,
        rejectedUrls,
      };
    }
  }

  return {
    websiteUrl: null,
    extractedFromTag: null,
    rejectedUrls,
  };
}

function sanitizeSourcePhone(rawPhone?: string | null): string | null {
  if (!rawPhone) return null;
  const trimmed = rawPhone.trim();
  if (!trimmed) return null;
  const normalized = normalizePhone(trimmed);
  if (!normalized) return null;
  const digits = normalized.replace(/\D/g, '');
  if (FAKE_PHONE_DIGITS.has(digits) || /^(\d)\1{6,}$/.test(digits)) {
    return null;
  }
  return trimmed;
}

export function validateRealBusinessRecord(
  record: Partial<DiscoveredBusinessRecord>
): { valid: boolean; reason?: string } {
  const name = (record.business_name || '').trim();
  if (name.length < 2) {
    return { valid: false, reason: 'missing_business_name' };
  }
  const lowerName = name.toLowerCase();
  if (PLACEHOLDER_NAMES.has(lowerName) || /^(test|dummy|sample)\s+\d*$/i.test(lowerName)) {
    return { valid: false, reason: 'placeholder_business_name' };
  }

  if (record.raw_tags) {
    const tags = record.raw_tags;
    if (
      tags.disused === 'yes' ||
      tags.abandoned === 'yes' ||
      tags.demolished === 'yes' ||
      tags.razed === 'yes' ||
      Object.keys(tags).some((k) => k.startsWith('disused:') || k.startsWith('abandoned:'))
    ) {
      return { valid: false, reason: 'inactive_or_disused_osm_record' };
    }
  }

  const sourceId = (record.source_identifier || '').trim();
  const sourceProvider = (record.source_provider || record.source_name || '').trim();
  if (!sourceProvider) {
    return { valid: false, reason: 'missing_source_provider' };
  }
  if (!sourceId && record.source_provider === 'overpass') {
    return { valid: false, reason: 'missing_source_identifier' };
  }

  const hasCoords =
    typeof record.latitude === 'number' &&
    Number.isFinite(record.latitude) &&
    typeof record.longitude === 'number' &&
    Number.isFinite(record.longitude);
  const hasAddressEvidence = Boolean(
    (record.address && record.address.trim()) ||
      (record.locality && record.locality.trim()) ||
      (record.city && record.city.trim())
  );

  if (!hasCoords && !hasAddressEvidence) {
    return { valid: false, reason: 'missing_location_or_coordinates' };
  }

  return { valid: true };
}

export class OverpassProvider implements DiscoveryProvider {
  readonly id = 'overpass' as const;
  readonly displayName = 'OpenStreetMap / Overpass API';

  private readonly userAgent: string;

  constructor() {
    this.userAgent =
      process.env.NOMINATIM_USER_AGENT || 'TechSpireAISalesHunter/1.0';
  }

  private async geocodeLocation(location: string): Promise<{
    displayName: string;
    inferredCountry: string;
    bbox: [number, number, number, number];
  }> {
    const cacheKey = location.trim().toLowerCase();
    const cached = geocodeCache.get(cacheKey);
    if (cached && cached.expiresAt > Date.now()) {
      return cached.value;
    }

    // Respect Nominatim usage policy (max 1 req/sec)
    const elapsedSinceLast = Date.now() - lastNominatimCallAt;
    if (lastNominatimCallAt > 0 && elapsedSinceLast < 1100) {
      await new Promise((r) => setTimeout(r, 1100 - elapsedSinceLast));
    }
    lastNominatimCallAt = Date.now();

    const url = new URL('https://nominatim.openstreetmap.org/search');
    url.searchParams.set('q', location);
    url.searchParams.set('format', 'json');
    url.searchParams.set('limit', '1');

    const response = await fetch(url.toString(), {
      headers: {
        'User-Agent': this.userAgent,
        Accept: 'application/json',
      },
      signal: AbortSignal.timeout(12000),
    });

    if (!response.ok) {
      throw new Error(`Nominatim geocoding service returned HTTP ${response.status}.`);
    }

    const places = (await response.json()) as NominatimPlace[];
    if (!Array.isArray(places) || places.length === 0 || !places[0].boundingbox) {
      throw new Error(
        `Could not resolve geographic boundary for "${location}". Please provide a specific city or region name.`
      );
    }

    const [southStr, northStr, westStr, eastStr] = places[0].boundingbox;
    const south = Number(southStr);
    const north = Number(northStr);
    const west = Number(westStr);
    const east = Number(eastStr);

    if ([south, north, west, east].some((v) => Number.isNaN(v))) {
      throw new Error('Geocoder returned invalid boundary coordinates.');
    }

    const midLat = (south + north) / 2;
    const midLon = (west + east) / 2;
    const halfLat = Math.min(Math.max(Math.abs(north - south) / 2, 0.015), 0.3);
    const halfLon = Math.min(Math.max(Math.abs(east - west) / 2, 0.015), 0.35);

    const displayName = places[0].display_name;
    const inferredCountry = displayName.split(',').pop()?.trim() || '';

    const value = {
      displayName,
      inferredCountry,
      bbox: [midLat - halfLat, midLon - halfLon, midLat + halfLat, midLon + halfLon] as [
        number,
        number,
        number,
        number,
      ],
    };

    geocodeCache.set(cacheKey, { expiresAt: Date.now() + 10 * 60 * 1000, value });
    return value;
  }

  private buildOverpassQuery(
    bbox: [number, number, number, number],
    tagFilters: Array<[string, string]>,
    limit: number,
    offset = 0
  ): string {
    const [s, w, n, e] = bbox;
    const bboxStr = `${s.toFixed(5)},${w.toFixed(5)},${n.toFixed(5)},${e.toFixed(5)}`;
    const cappedLimit = Math.min(Math.max((limit + offset) * 2, 20), 500);

    const clauses = tagFilters
      .map(([k, v]) => `  nwr["${k}"="${v}"]["name"];`)
      .join('\n');

    return `[out:json][timeout:${OVERPASS_QL_TIMEOUT_SEC}][bbox:${bboxStr}];\n(\n${clauses}\n);\nout center tags ${cappedLimit};`;
  }

  private async executeOverpassQuery(
    ql: string,
    mirrors: string[]
  ): Promise<{ payload: OverpassResponse; usedMirror: string; durationMs: number; cacheHit: boolean }> {
    const cached = overpassQueryCache.get(ql);
    if (cached && cached.expiresAt > Date.now()) {
      return { ...cached.value, cacheHit: true };
    }

    const now = Date.now();
    const healthyMirrors = mirrors.filter((m) => (mirrorCooldowns.get(m) || 0) <= now);
    const cooledMirrors = mirrors.filter((m) => (mirrorCooldowns.get(m) || 0) > now);
    const orderedMirrors = [...healthyMirrors, ...cooledMirrors];

    let lastError: Error | null = null;
    const attemptNotes: string[] = [];
    const start = Date.now();

    for (const mirrorUrl of orderedMirrors) {
      const elapsed = Date.now() - start;
      const remainingBudget = OVERALL_QUERY_BUDGET_MS - elapsed;
      if (attemptNotes.length > 0 && remainingBudget < 3_000) {
        break;
      }
      const timeoutMs = Math.min(
        PER_MIRROR_TIMEOUT_MS,
        Math.max(4_000, remainingBudget)
      );

      try {
        console.log(`[OverpassProvider] Querying endpoint: ${mirrorUrl}`);
        const res = await fetch(mirrorUrl, {
          method: 'POST',
          headers: {
            'Content-Type': 'application/x-www-form-urlencoded; charset=UTF-8',
            'User-Agent': this.userAgent,
            Accept: 'application/json',
          },
          body: new URLSearchParams({ data: ql }).toString(),
          signal: AbortSignal.timeout(timeoutMs),
        });

        if (res.status === 502 || res.status === 504 || res.status === 429) {
          const reason = `HTTP ${res.status}`;
          mirrorCooldowns.set(mirrorUrl, Date.now() + MIRROR_COOLDOWN_MS);
          console.info(
            `[OverpassProvider] Mirror ${mirrorUrl} returned ${reason}; trying next mirror.`
          );
          attemptNotes.push(`${mirrorUrl}: ${reason}`);
          lastError = new Error(`Endpoint ${mirrorUrl} returned ${reason}`);
          if (res.status === 429 && remainingBudget > 4_000) {
            await new Promise((r) => setTimeout(r, 500));
          }
          continue;
        }

        if (!res.ok) {
          const reason = `HTTP ${res.status}`;
          mirrorCooldowns.set(mirrorUrl, Date.now() + MIRROR_COOLDOWN_MS);
          console.info(
            `[OverpassProvider] Mirror ${mirrorUrl} returned ${reason}; trying next mirror.`
          );
          attemptNotes.push(`${mirrorUrl}: ${reason}`);
          lastError = new Error(`Endpoint ${mirrorUrl} returned ${reason}`);
          continue;
        }

        const text = await res.text();
        let parsed: OverpassResponse;
        try {
          parsed = JSON.parse(text) as OverpassResponse;
        } catch {
          mirrorCooldowns.set(mirrorUrl, Date.now() + MIRROR_COOLDOWN_MS);
          console.info(
            `[OverpassProvider] Mirror ${mirrorUrl} returned non-JSON payload; trying next mirror.`
          );
          attemptNotes.push(`${mirrorUrl}: non-JSON`);
          lastError = new Error(`Non-JSON response from ${mirrorUrl}`);
          continue;
        }

        if (
          parsed.remark &&
          /runtime error|timed out|quota|rate/i.test(parsed.remark)
        ) {
          mirrorCooldowns.set(mirrorUrl, Date.now() + MIRROR_COOLDOWN_MS);
          console.info(
            `[OverpassProvider] Mirror ${mirrorUrl} returned remark (${parsed.remark}); trying next mirror.`
          );
          attemptNotes.push(`${mirrorUrl}: ${parsed.remark}`);
          lastError = new Error(`Overpass mirror remark (${mirrorUrl}): ${parsed.remark}`);
          continue;
        }

        mirrorCooldowns.delete(mirrorUrl);
        const result = {
          payload: parsed,
          usedMirror: mirrorUrl,
          durationMs: Date.now() - start,
        };
        overpassQueryCache.set(ql, { expiresAt: Date.now() + 5 * 60 * 1000, value: result });
        return { ...result, cacheHit: false };
      } catch (err) {
        const msg = err instanceof Error ? err.message : String(err);
        mirrorCooldowns.set(mirrorUrl, Date.now() + MIRROR_COOLDOWN_MS);
        console.info(
          `[OverpassProvider] Mirror ${mirrorUrl} unavailable (${msg}); trying next mirror.`
        );
        attemptNotes.push(`${mirrorUrl}: ${msg}`);
        lastError = err instanceof Error ? err : new Error(msg);
      }
    }

    console.error(
      `[OverpassProvider] All Overpass mirrors unavailable (${attemptNotes.join(' | ')})`
    );
    throw new Error(
      `OpenStreetMap / Overpass API servers are currently unavailable (${lastError?.message || 'timeout'}). No placeholder data was generated — please retry or upload a verified CSV.`
    );
  }

  async discover(query: DiscoverySearchQuery): Promise<DiscoveryProviderResult> {
    const start = Date.now();
    const tagFilters = resolveOsmTagFilters(query.category);
    const offset = Math.max(0, query.offset || 0);

    console.log(`[OverpassProvider] Starting discovery:`, {
      location: query.location,
      category: query.category,
      maxRecords: query.maxRecords,
      offset,
      resolvedOsmTags: tagFilters.map(([k, v]) => `${k}=${v}`).join(', '),
    });

    const { displayName, inferredCountry, bbox } = await this.geocodeLocation(query.location);
    console.log(`[OverpassProvider] Geocoded location:`, {
      resolvedArea: displayName,
      boundingBox: bbox,
      inferredCountry,
    });

    const mirrors = resolveOverpassMirrors(bbox);
    const ql = this.buildOverpassQuery(bbox, tagFilters, query.maxRecords, offset);
    const { payload, usedMirror, durationMs, cacheHit } = await this.executeOverpassQuery(ql, mirrors);

    const elements = Array.isArray(payload.elements) ? payload.elements : [];
    console.log(`[OverpassProvider] Response received:`, {
      mirror: usedMirror,
      durationMs,
      cacheHit,
      rawElementsCount: elements.length,
    });

    const seenIds = new Set<string>();
    const records: DiscoveredBusinessRecord[] = [];
    const rejectedReasons: Record<string, number> = {};
    let rejectedCount = 0;
    const verifiedAtIso = new Date().toISOString();

    for (const el of elements) {
      const tags = el.tags || {};
      const name = (tags.name || '').trim();
      const sourceId = `${el.type}/${el.id}`;

      if (seenIds.has(sourceId)) continue;
      seenIds.add(sourceId);

      const latitude =
        typeof el.lat === 'number'
          ? el.lat
          : typeof el.center?.lat === 'number'
          ? el.center.lat
          : null;
      const longitude =
        typeof el.lon === 'number'
          ? el.lon
          : typeof el.center?.lon === 'number'
          ? el.center.lon
          : null;

      const extractedWebsite = extractWebsiteFromOsmTags(tags);
      const phoneRaw =
        tags.phone || tags['contact:phone'] || tags['contact:mobile'] || null;
      const emailRaw = tags.email || tags['contact:email'] || null;

      const locality =
        tags['addr:suburb'] ||
        tags['addr:neighbourhood'] ||
        tags['addr:quarter'] ||
        tags['addr:city_district'] ||
        '';
      const city =
        tags['addr:city'] ||
        tags['addr:town'] ||
        tags['addr:village'] ||
        tags['addr:district'] ||
        '';

      const candidate: DiscoveredBusinessRecord = {
        business_name: name,
        category: query.category,
        address: formatOsmAddress(tags),
        locality,
        city,
        state: tags['addr:state'] || tags['addr:province'] || '',
        country: tags['addr:country'] || inferredCountry || '',
        website_url: extractedWebsite.websiteUrl,
        public_phone: sanitizeSourcePhone(phoneRaw),
        public_email: emailRaw && emailRaw.includes('@') ? emailRaw.trim() : null,
        source_name: 'OpenStreetMap (Overpass)',
        source_provider: 'overpass',
        source_url: `https://www.openstreetmap.org/${el.type}/${el.id}`,
        source_identifier: sourceId,
        source_verified_at: verifiedAtIso,
        latitude,
        longitude,
        verification_status: 'source_listed',
        website_discovery_source: extractedWebsite.extractedFromTag ? 'osm_tag' : null,
        evidence_type: 'osm_directory_listing',
        raw_tags: tags,
      };

      const validation = validateRealBusinessRecord(candidate);
      if (!validation.valid) {
        rejectedCount++;
        const reasonKey = validation.reason || 'invalid_record';
        rejectedReasons[reasonKey] = (rejectedReasons[reasonKey] || 0) + 1;
        continue;
      }

      if (
        query.localityFilter &&
        locality &&
        !locality.toLowerCase().includes(query.localityFilter.toLowerCase()) &&
        !candidate.address.toLowerCase().includes(query.localityFilter.toLowerCase())
      ) {
        continue;
      }

      records.push(candidate);
      if (records.length >= (offset + query.maxRecords) * 2) break;
    }

    const keywordTokens = (query.keywords || '')
      .split(/[,\s]+/)
      .map((t) => t.trim().toLowerCase())
      .filter((t) => t.length >= 2);

    const orderedRecords =
      keywordTokens.length > 0
        ? [...records].sort((a, b) => {
            const haystackA = `${a.business_name} ${Object.values(a.raw_tags || {}).join(' ')}`.toLowerCase();
            const haystackB = `${b.business_name} ${Object.values(b.raw_tags || {}).join(' ')}`.toLowerCase();
            const scoreA = keywordTokens.reduce((acc, tk) => acc + (haystackA.includes(tk) ? 1 : 0), 0);
            const scoreB = keywordTokens.reduce((acc, tk) => acc + (haystackB.includes(tk) ? 1 : 0), 0);
            return scoreB - scoreA;
          })
        : records;

    const finalRecords = orderedRecords.slice(offset, offset + query.maxRecords);
    console.log(`[OverpassProvider] Final real records ready:`, {
      rawElementsCount: elements.length,
      rejectedCount,
      totalCandidates: finalRecords.length,
      sampleNames: finalRecords.slice(0, 3).map((r) => r.business_name),
    });

    return {
      providerName: this.displayName,
      records: finalRecords,
      metadata: {
        resolvedArea: displayName,
        boundingBox: bbox,
        queryDurationMs: Date.now() - start,
        usedMirror,
        rawElementsCount: elements.length,
        rejectedCount,
        rejectedReasons,
        cacheHit,
      },
    };
  }
}
