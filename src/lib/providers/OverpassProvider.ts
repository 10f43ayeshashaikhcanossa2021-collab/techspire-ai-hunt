import type {
  DiscoveryProvider,
  DiscoveryProviderResult,
  DiscoverySearchQuery,
} from '@/lib/providers/DiscoveryProvider';
import { normalizeWebsiteUrl } from '@/lib/utils/normalization';
import type { DiscoveredBusinessRecord } from '@/types/domain';

interface NominatimPlace {
  display_name: string;
  boundingbox?: [string, string, string, string]; // [south, north, west, east]
}

interface OverpassElement {
  type: 'node' | 'way' | 'relation';
  id: number;
  tags?: Record<string, string>;
}

interface OverpassResponse {
  elements?: OverpassElement[];
}

const CATEGORY_OSM_FILTERS: Record<string, Array<[string, string]>> = {
  'dental clinic': [
    ['amenity', 'dentist'],
    ['healthcare', 'dentist'],
  ],
  'medical clinic': [
    ['amenity', 'clinic'],
    ['amenity', 'doctors'],
    ['healthcare', 'clinic'],
    ['healthcare', 'doctor'],
  ],
  'law firm': [
    ['office', 'lawyer'],
    ['office', 'notary'],
  ],
  'accounting firm': [
    ['office', 'accountant'],
    ['office', 'tax_advisor'],
  ],
  'real estate agency': [['office', 'estate_agent']],
  'fitness studio': [
    ['leisure', 'fitness_centre'],
    ['leisure', 'sports_centre'],
  ],
  'restaurant & cafe': [
    ['amenity', 'restaurant'],
    ['amenity', 'cafe'],
  ],
  'beauty salon & spa': [
    ['shop', 'beauty'],
    ['shop', 'hairdresser'],
    ['leisure', 'spa'],
  ],
  'automotive repair': [
    ['shop', 'car_repair'],
    ['craft', 'car_repair'],
  ],
  'home services': [
    ['craft', 'plumber'],
    ['craft', 'electrician'],
    ['craft', 'hvac'],
    ['craft', 'carpenter'],
  ],
  'private school & tutoring': [
    ['amenity', 'school'],
    ['amenity', 'college'],
    ['amenity', 'language_school'],
  ],
  'hospitality & hotel': [
    ['tourism', 'hotel'],
    ['tourism', 'guest_house'],
  ],
  'retail store': [
    ['shop', 'boutique'],
    ['shop', 'department_store'],
    ['shop', 'electronics'],
    ['shop', 'furniture'],
  ],
  'architecture & interior design': [
    ['office', 'architect'],
    ['craft', 'interior_decorator'],
  ],
  'it & software agency': [
    ['office', 'it'],
    ['office', 'company'],
  ],
};

function resolveOsmTagFilters(category: string): Array<[string, string]> {
  const key = category.trim().toLowerCase();
  if (CATEGORY_OSM_FILTERS[key]) {
    return CATEGORY_OSM_FILTERS[key];
  }
  for (const [known, pairs] of Object.entries(CATEGORY_OSM_FILTERS)) {
    if (key.includes(known) || known.includes(key)) {
      return pairs;
    }
  }
  const safeToken = key.replace(/[^a-z0-9_]/g, '_');
  return [
    ['office', safeToken],
    ['shop', safeToken],
    ['amenity', safeToken],
  ];
}

function formatOsmAddress(tags: Record<string, string>): string {
  const parts = [
    tags['addr:housenumber'],
    tags['addr:street'],
    tags['addr:suburb'] || tags['addr:neighbourhood'],
    tags['addr:city'] || tags['addr:town'] || tags['addr:village'],
    tags['addr:state'],
    tags['addr:postcode'],
  ].filter(Boolean);
  return parts.join(', ');
}

function wait(ms: number) {
  return new Promise((resolve) => setTimeout(resolve, ms));
}

export class OverpassProvider implements DiscoveryProvider {
  readonly id = 'overpass' as const;
  readonly displayName = 'OpenStreetMap / Overpass API';

  private readonly overpassUrl: string;
  private readonly userAgent: string;

  constructor() {
    this.overpassUrl =
      process.env.OVERPASS_API_URL || 'https://overpass-api.de/api/interpreter';
    this.userAgent =
      process.env.NOMINATIM_USER_AGENT || 'TechSpireAISalesHunter/1.0';
  }

  private async geocodeLocation(location: string): Promise<{
    displayName: string;
    bbox: [number, number, number, number];
  }> {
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
      throw new Error(`Nominatim geocoding failed with status ${response.status}.`);
    }

    const places = (await response.json()) as NominatimPlace[];
    if (!Array.isArray(places) || places.length === 0 || !places[0].boundingbox) {
      throw new Error(
        `Could not resolve geographic boundary for "${location}". Try a more specific city or region.`
      );
    }

    const [southStr, northStr, westStr, eastStr] = places[0].boundingbox;
    const south = Number(southStr);
    const north = Number(northStr);
    const west = Number(westStr);
    const east = Number(eastStr);

    if ([south, north, west, east].some((v) => Number.isNaN(v))) {
      throw new Error('Geocoder returned invalid bounding box coordinates.');
    }

    // Clamp overly large bounding boxes (~0.6 deg max span) to avoid Overpass timeouts
    const midLat = (south + north) / 2;
    const midLon = (west + east) / 2;
    const halfLat = Math.min(Math.abs(north - south) / 2, 0.3);
    const halfLon = Math.min(Math.abs(east - west) / 2, 0.35);

    return {
      displayName: places[0].display_name,
      bbox: [midLat - halfLat, midLon - halfLon, midLat + halfLat, midLon + halfLon],
    };
  }

  private buildOverpassQuery(
    bbox: [number, number, number, number],
    category: string,
    limit: number
  ): string {
    const [s, w, n, e] = bbox;
    const bboxStr = `${s.toFixed(5)},${w.toFixed(5)},${n.toFixed(5)},${e.toFixed(5)}`;
    const tagFilters = resolveOsmTagFilters(category);
    const cappedLimit = Math.min(Math.max(limit * 2, 20), 500);

    const clauses = tagFilters
      .map(
        ([k, v]) =>
          `  node["${k}"="${v}"]["name"](${bboxStr});\n  way["${k}"="${v}"]["name"](${bboxStr});`
      )
      .join('\n');

    return `[out:json][timeout:25];\n(\n${clauses}\n);\nout center tags ${cappedLimit};`;
  }

  private async executeOverpassQuery(ql: string): Promise<OverpassResponse> {
    let lastError: Error | null = null;
    const maxAttempts = 2;

    for (let attempt = 1; attempt <= maxAttempts; attempt++) {
      try {
        const res = await fetch(this.overpassUrl, {
          method: 'POST',
          headers: {
            'Content-Type': 'application/x-www-form-urlencoded; charset=UTF-8',
            'User-Agent': this.userAgent,
            Accept: 'application/json',
          },
          body: new URLSearchParams({ data: ql }).toString(),
          signal: AbortSignal.timeout(22000),
        });

        if (res.status === 429 || res.status >= 500) {
          throw new Error(`Overpass temporary error (${res.status})`);
        }
        if (!res.ok) {
          throw new Error(`Overpass API returned HTTP ${res.status}`);
        }

        return (await res.json()) as OverpassResponse;
      } catch (err) {
        lastError = err instanceof Error ? err : new Error(String(err));
        if (attempt < maxAttempts) {
          await wait(1200 * attempt);
        }
      }
    }

    throw lastError || new Error('Overpass API query failed.');
  }

  async discover(query: DiscoverySearchQuery): Promise<DiscoveryProviderResult> {
    const start = Date.now();
    const { displayName, bbox } = await this.geocodeLocation(query.location);
    const ql = this.buildOverpassQuery(bbox, query.category, query.maxRecords);
    const payload = await this.executeOverpassQuery(ql);

    const elements = Array.isArray(payload.elements) ? payload.elements : [];
    const seenIds = new Set<string>();
    const records: DiscoveredBusinessRecord[] = [];

    for (const el of elements) {
      const tags = el.tags || {};
      const name = (tags.name || '').trim();
      if (!name) continue;

      const sourceId = `${el.type}/${el.id}`;
      if (seenIds.has(sourceId)) continue;
      seenIds.add(sourceId);

      const websiteRaw =
        tags.website || tags['contact:website'] || tags.url || null;
      const phoneRaw =
        tags.phone || tags['contact:phone'] || tags['contact:mobile'] || null;
      const emailRaw = tags.email || tags['contact:email'] || null;

      const locality =
        tags['addr:suburb'] || tags['addr:neighbourhood'] || '';
      const city =
        tags['addr:city'] ||
        tags['addr:town'] ||
        tags['addr:village'] ||
        query.location.split(',')[0]?.trim() ||
        '';

      if (
        query.localityFilter &&
        locality &&
        !locality.toLowerCase().includes(query.localityFilter.toLowerCase()) &&
        !formatOsmAddress(tags)
          .toLowerCase()
          .includes(query.localityFilter.toLowerCase())
      ) {
        continue;
      }

      records.push({
        business_name: name,
        category: query.category,
        address: formatOsmAddress(tags),
        locality,
        city,
        state: tags['addr:state'] || '',
        country: tags['addr:country'] || '',
        website_url: normalizeWebsiteUrl(websiteRaw),
        public_phone: phoneRaw ? phoneRaw.trim() : null,
        public_email: emailRaw ? emailRaw.trim() : null,
        source_name: 'OpenStreetMap (Overpass)',
        source_url: `https://www.openstreetmap.org/${el.type}/${el.id}`,
        source_identifier: sourceId,
        evidence_type: 'osm_directory_listing',
        raw_tags: tags,
      });

      if (records.length >= query.maxRecords * 2) break;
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

    return {
      providerName: this.displayName,
      records: orderedRecords.slice(0, query.maxRecords),
      metadata: {
        resolvedArea: displayName,
        boundingBox: bbox,
        queryDurationMs: Date.now() - start,
      },
    };
  }
}
