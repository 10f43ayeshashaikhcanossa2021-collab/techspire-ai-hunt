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

  // If specific recognized mapping wasn't found, check if it forms a reasonable single-token category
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

  // Region-specific high-throughput mirrors
  if (midLat >= -15 && midLat <= 60 && midLon >= 45 && midLon <= 155) {
    // Asia (India, East Asia, SE Asia, Middle East)
    mirrors.push('https://ovp.dresel.systems/api-as/interpreter');
  } else if (midLat >= 10 && midLat <= 75 && midLon >= -170 && midLon <= -50) {
    // North America (US, Canada, Mexico)
    mirrors.push('https://ovp.dresel.systems/api-na/interpreter');
  } else if (midLat >= 35 && midLat <= 72 && midLon >= -25 && midLon <= 45) {
    // Europe
    mirrors.push('https://ovp.dresel.systems/api/interpreter');
  } else if (midLat >= -60 && midLat <= 15 && midLon >= -90 && midLon <= -30) {
    // South America
    mirrors.push('https://ovp.dresel.systems/api-sa/interpreter');
  } else if (midLat >= -50 && midLat <= 0 && midLon >= 110 && midLon <= 180) {
    // Oceania (Australia / NZ)
    mirrors.push('https://ovp.dresel.systems/api-oc/interpreter');
  } else if (midLat >= -35 && midLat <= 38 && midLon >= -20 && midLon <= 55) {
    // Africa
    mirrors.push('https://ovp.dresel.systems/api-af/interpreter');
  }

  const globalPool = [
    'https://overpass-next.ea7klk.es/api/interpreter',
    'https://overpass.kumi.systems/api/interpreter',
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

    // Clamp overly large bounding boxes (~0.6 deg max span) to avoid query timeouts
    const midLat = (south + north) / 2;
    const midLon = (west + east) / 2;
    const halfLat = Math.min(Math.abs(north - south) / 2, 0.3);
    const halfLon = Math.min(Math.abs(east - west) / 2, 0.35);

    const displayName = places[0].display_name;
    const inferredCountry = displayName.split(',').pop()?.trim() || '';

    return {
      displayName,
      inferredCountry,
      bbox: [midLat - halfLat, midLon - halfLon, midLat + halfLat, midLon + halfLon],
    };
  }

  private buildOverpassQuery(
    bbox: [number, number, number, number],
    tagFilters: Array<[string, string]>,
    limit: number
  ): string {
    const [s, w, n, e] = bbox;
    const bboxStr = `${s.toFixed(5)},${w.toFixed(5)},${n.toFixed(5)},${e.toFixed(5)}`;
    const cappedLimit = Math.min(Math.max(limit * 2, 20), 500);

    const clauses = tagFilters
      .map(
        ([k, v]) =>
          `  node["${k}"="${v}"]["name"](${bboxStr});\n  way["${k}"="${v}"]["name"](${bboxStr});`
      )
      .join('\n');

    return `[out:json][timeout:25];\n(\n${clauses}\n);\nout center tags ${cappedLimit};`;
  }

  private async executeOverpassQuery(
    ql: string,
    mirrors: string[]
  ): Promise<{ payload: OverpassResponse; usedMirror: string; durationMs: number }> {
    let lastError: Error | null = null;
    const start = Date.now();

    for (const mirrorUrl of mirrors) {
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
          signal: AbortSignal.timeout(18000),
        });

        if (res.status === 502 || res.status === 504 || res.status === 429) {
          console.warn(`[OverpassProvider] Endpoint ${mirrorUrl} returned HTTP ${res.status}. Falling back to next mirror.`);
          lastError = new Error(`Endpoint ${mirrorUrl} returned HTTP ${res.status}`);
          continue;
        }

        if (!res.ok) {
          console.warn(`[OverpassProvider] Endpoint ${mirrorUrl} returned HTTP ${res.status}. Falling back to next mirror.`);
          lastError = new Error(`Endpoint ${mirrorUrl} returned HTTP ${res.status}`);
          continue;
        }

        const text = await res.text();
        let parsed: OverpassResponse;
        try {
          parsed = JSON.parse(text) as OverpassResponse;
        } catch {
          console.warn(`[OverpassProvider] Endpoint ${mirrorUrl} returned non-JSON payload. Trying next mirror.`);
          lastError = new Error(`Non-JSON response from ${mirrorUrl}`);
          continue;
        }

        return {
          payload: parsed,
          usedMirror: mirrorUrl,
          durationMs: Date.now() - start,
        };
      } catch (err) {
        const msg = err instanceof Error ? err.message : String(err);
        console.warn(`[OverpassProvider] Request to ${mirrorUrl} failed (${msg}). Trying next mirror...`);
        lastError = err instanceof Error ? err : new Error(msg);
      }
    }

    throw new Error(
      `Overpass API servers are temporarily overloaded across all mirrors (last error: ${lastError?.message || 'timeout'}). Please try again in a few moments or use the CSV Upload fallback.`
    );
  }

  async discover(query: DiscoverySearchQuery): Promise<DiscoveryProviderResult> {
    const start = Date.now();
    const tagFilters = resolveOsmTagFilters(query.category);

    console.log(`[OverpassProvider] Starting discovery:`, {
      location: query.location,
      category: query.category,
      maxRecords: query.maxRecords,
      resolvedOsmTags: tagFilters.map(([k, v]) => `${k}=${v}`).join(', '),
    });

    const { displayName, inferredCountry, bbox } = await this.geocodeLocation(query.location);
    console.log(`[OverpassProvider] Geocoded location:`, {
      resolvedArea: displayName,
      boundingBox: bbox,
      inferredCountry,
    });

    const mirrors = resolveOverpassMirrors(bbox);
    const ql = this.buildOverpassQuery(bbox, tagFilters, query.maxRecords);
    const { payload, usedMirror, durationMs } = await this.executeOverpassQuery(ql, mirrors);

    const elements = Array.isArray(payload.elements) ? payload.elements : [];
    console.log(`[OverpassProvider] Response received:`, {
      mirror: usedMirror,
      durationMs,
      rawElementsCount: elements.length,
    });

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
        country: tags['addr:country'] || inferredCountry || '',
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

    const finalRecords = orderedRecords.slice(0, query.maxRecords);
    console.log(`[OverpassProvider] Final records ready:`, {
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
      },
    };
  }
}
