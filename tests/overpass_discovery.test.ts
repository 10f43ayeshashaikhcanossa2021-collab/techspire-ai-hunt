import test from 'node:test';
import assert from 'node:assert/strict';
import {
  clearOverpassCaches,
  OverpassProvider,
  resolveOsmTagFilters,
  resolveOverpassMirrors,
  validateRealBusinessRecord,
} from '../src/lib/providers/OverpassProvider';
import { DiscoveryService } from '../src/lib/services/DiscoveryService';
import {
  FirestoreRestClient,
  type FirestoreRestError,
} from '../src/lib/firebase/firestoreRest';
import type { DiscoveryProvider } from '../src/lib/providers/DiscoveryProvider';

test('resolveOsmTagFilters maps singular, plural, compound, and synonyms accurately', () => {
  // Restaurants & Food
  const restaurantTags = resolveOsmTagFilters('Restaurants');
  assert.ok(restaurantTags.some(([k, v]) => k === 'amenity' && v === 'restaurant'));
  assert.ok(restaurantTags.some(([k, v]) => k === 'amenity' && v === 'cafe'));

  const compoundRestaurant = resolveOsmTagFilters('Restaurant & Cafe');
  assert.ok(compoundRestaurant.some(([k, v]) => k === 'amenity' && v === 'restaurant'));

  // Dentists
  const dentistPlural = resolveOsmTagFilters('Dentists');
  assert.ok(dentistPlural.some(([k, v]) => k === 'amenity' && v === 'dentist'));

  // Legal
  const lawyers = resolveOsmTagFilters('Lawyers');
  assert.ok(lawyers.some(([k, v]) => k === 'office' && v === 'lawyer'));

  // Hotels
  const hotels = resolveOsmTagFilters('Hotels');
  assert.ok(hotels.some(([k, v]) => k === 'tourism' && v === 'hotel'));

  // Gyms & Fitness
  const gyms = resolveOsmTagFilters('Gyms');
  assert.ok(gyms.some(([k, v]) => k === 'leisure' && v === 'fitness_centre'));

  // Unknown unmapped category throws descriptive error
  assert.throws(
    () => resolveOsmTagFilters('XYZ_unmapped_token_category'),
    /Unsupported category/
  );
});

test('resolveOverpassMirrors selects geographically closest mirrors for Asia, NA, and Europe', () => {
  // Mumbai, India (18.9°N, 72.8°E) -> Asia mirror then global openstreetmap.fr mirror
  const mumbaiMirrors = resolveOverpassMirrors([18.89, 72.77, 19.26, 72.98]);
  assert.equal(mumbaiMirrors[0], 'https://ovp.dresel.systems/api-as/interpreter');
  assert.equal(mumbaiMirrors[1], 'https://overpass.openstreetmap.fr/api/interpreter');

  // Austin, TX, USA (30.2°N, -97.7°W) -> North America mirror then global openstreetmap.fr mirror
  const austinMirrors = resolveOverpassMirrors([30.1, -97.9, 30.4, -97.6]);
  assert.equal(austinMirrors[0], 'https://ovp.dresel.systems/api-na/interpreter');
  assert.equal(austinMirrors[1], 'https://overpass.openstreetmap.fr/api/interpreter');

  // London, UK (51.5°N, -0.1°W) -> Europe mirror then global openstreetmap.fr mirror
  const londonMirrors = resolveOverpassMirrors([51.4, -0.2, 51.6, 0.1]);
  assert.equal(londonMirrors[0], 'https://ovp.dresel.systems/api/interpreter');
  assert.equal(londonMirrors[1], 'https://overpass.openstreetmap.fr/api/interpreter');
});

test('OverpassProvider executes real live discovery for Mumbai Restaurants', async () => {
  const provider = new OverpassProvider();
  const result = await provider.discover({
    location: 'Mumbai, Maharashtra, India',
    category: 'Restaurants',
    maxRecords: 10,
  });

  assert.equal(result.providerName, 'OpenStreetMap / Overpass API');
  assert.ok(result.metadata.resolvedArea?.toLowerCase().includes('mumbai'));
  assert.ok(result.records.length > 0, 'Expected to discover at least 1 restaurant in Mumbai');
  assert.ok(result.records.length <= 10);

  const first = result.records[0];
  assert.ok(first.business_name.length > 0);
  assert.equal(first.category, 'Restaurants');
  assert.ok(first.source_url?.includes('openstreetmap.org'));
  assert.ok(first.source_identifier?.startsWith('node/') || first.source_identifier?.startsWith('way/'));
  assert.ok(first.country.includes('India'));
});

test('validateRealBusinessRecord rejects dummy, placeholder, disused, and unsourced records', () => {
  assert.equal(
    validateRealBusinessRecord({
      business_name: 'Dummy Dental',
      source_provider: 'overpass',
      source_identifier: 'node/1',
      latitude: 19.07,
      longitude: 72.87,
    }).valid,
    true
  );

  assert.equal(
    validateRealBusinessRecord({
      business_name: 'Dummy',
      source_provider: 'overpass',
      source_identifier: 'node/1',
      latitude: 19.07,
      longitude: 72.87,
    }).reason,
    'placeholder_business_name'
  );

  assert.equal(
    validateRealBusinessRecord({
      business_name: 'Test 12',
      source_provider: 'overpass',
      source_identifier: 'node/2',
      city: 'Mumbai',
    }).reason,
    'placeholder_business_name'
  );

  assert.equal(
    validateRealBusinessRecord({
      business_name: 'Old Clinic',
      source_provider: 'overpass',
      source_identifier: 'node/3',
      city: 'Mumbai',
      raw_tags: { 'disused:amenity': 'dentist', name: 'Old Clinic' },
    }).reason,
    'inactive_or_disused_osm_record'
  );

  assert.equal(
    validateRealBusinessRecord({
      business_name: 'Missing Coords',
      source_provider: 'overpass',
      source_identifier: 'node/4',
    }).reason,
    'missing_location_or_coordinates'
  );
});

test('Real Overpass Mumbai Dental Clinics discovery persists provenance fields, keeps missing contact null, and deduplicates repeat runs', async () => {
  const docs = new Map<string, Array<Record<string, unknown>>>();
  const mockDb = {
    async getDoc(coll: string, id: string) {
      if (coll === 'campaigns') {
        return {
          id,
          organisation_id: 'org-mumbai-test',
          name: 'Mumbai Dental Clinics Campaign',
          location: 'Mumbai, Maharashtra, India',
          country: 'India',
          category: 'Dental Clinics',
          services: ['Web Design & Development'],
          max_records: 10,
          website_available_only: false,
          phone_available_only: false,
          locality_filter: '',
          status: 'active',
        };
      }
      const list = docs.get(coll) || [];
      return list.find((d) => d.id === id) || null;
    },
    async listByOrg(coll: string) {
      return [...(docs.get(coll) || [])];
    },
    async createDoc(coll: string, data: Record<string, unknown>) {
      const id = `doc_${coll}_${(docs.get(coll)?.length || 0) + 1}`;
      const saved = { ...data, id, created_at: new Date().toISOString() };
      const list = docs.get(coll) || [];
      list.push(saved);
      docs.set(coll, list);
      return saved;
    },
    async patchDoc(coll: string, id: string, updates: Record<string, unknown>) {
      const list = docs.get(coll) || [];
      const found = list.find((d) => d.id === id);
      if (found) Object.assign(found, updates);
      return found || { id, ...updates };
    },
  } as unknown as FirestoreRestClient;

  // Avoid hammering Nominatim/Overpass mirrors across back-to-back live tests
  await new Promise((r) => setTimeout(r, 1200));

  const svc = new DiscoveryService(mockDb, new OverpassProvider());

  // 1st run against live OpenStreetMap Overpass API
  const run1 = await svc.runOverpassDiscovery({
    organisationId: 'org-mumbai-test',
    campaignId: 'camp-mumbai-dental',
    actorId: 'user-mumbai-test',
    locationOverride: 'Mumbai, Maharashtra, India',
    categoryOverride: 'Dental Clinics',
    maxRecordsOverride: 10,
  });

  assert.ok(run1.discoveredCount > 0, 'Expected real Dental Clinics in Mumbai from Overpass');
  assert.equal(run1.savedCount, run1.discoveredCount);
  assert.equal(run1.duplicateCount, 0);
  assert.ok(Array.isArray(run1.sourceReferences) && run1.sourceReferences.length > 0);

  const savedLeads = docs.get('leads') || [];
  assert.equal(savedLeads.length, run1.savedCount);
  for (const lead of savedLeads) {
    assert.equal(lead.source_provider, 'overpass');
    assert.ok(
      typeof lead.source_record_id === 'string' &&
        (lead.source_record_id.startsWith('node/') ||
          lead.source_record_id.startsWith('way/') ||
          lead.source_record_id.startsWith('relation/'))
    );
    assert.ok(typeof lead.source_url === 'string' && lead.source_url.startsWith('https://www.openstreetmap.org/'));
    assert.ok(typeof lead.source_verified_at === 'string');
    assert.ok(
      ['source_listed', 'website_verified', 'website_unverified', 'website_not_found'].includes(
        String(lead.verification_status)
      )
    );
    assert.ok(typeof lead.latitude === 'number' && typeof lead.longitude === 'number');
    // Never invent website/email containing placeholder domains
    if (lead.website_url) {
      assert.doesNotMatch(String(lead.website_url), /example\.com|test\.com|dummy/i);
    }
  }

  // 2nd identical run must deduplicate cleanly with 0 new saved leads
  const run2 = await svc.runOverpassDiscovery({
    organisationId: 'org-mumbai-test',
    campaignId: 'camp-mumbai-dental',
    actorId: 'user-mumbai-test',
    locationOverride: 'Mumbai, Maharashtra, India',
    categoryOverride: 'Dental Clinics',
    maxRecordsOverride: 10,
  });

  assert.equal(run2.savedCount, 0);
  assert.equal(run2.duplicateCount, run1.savedCount);

  // Zero results and provider failure return 0 dummy records and clear error/message
  const emptyProvider: DiscoveryProvider = {
    id: 'overpass',
    displayName: 'OpenStreetMap / Overpass API',
    async discover() {
      return {
        providerName: 'OpenStreetMap / Overpass API',
        records: [],
        metadata: { queryDurationMs: 12, rawElementsCount: 0, rejectedCount: 0 },
      };
    },
  };
  const emptySvc = new DiscoveryService(mockDb, emptyProvider);
  const emptyRun = await emptySvc.runOverpassDiscovery({
    organisationId: 'org-mumbai-test',
    campaignId: 'camp-mumbai-dental',
    actorId: 'user-mumbai-test',
    locationOverride: 'Antarctica Research Base',
    categoryOverride: 'Dental Clinics',
  });
  assert.equal(emptyRun.discoveredCount, 0);
  assert.equal(emptyRun.savedCount, 0);
  assert.match(emptyRun.message || '', /No placeholder or dummy data was substituted/i);

  // If leads write is denied with 403, DiscoveryService rolls back orphan business doc and propagates 403
  const deleteCalls: Array<{ coll: string; id: string }> = [];
  const denyingDb = {
    async getDoc(coll: string, id: string) {
      return mockDb.getDoc(coll, id);
    },
    async listByOrg(coll: string) {
      if (coll === 'leads' || coll === 'research_evidence') return [];
      return mockDb.listByOrg(coll, 'org-mumbai-test');
    },
    async createDoc(coll: string, data: Record<string, unknown>) {
      if (coll === 'leads') {
        const err = new Error('Firestore REST error (403): Missing or insufficient permissions.') as Error & {
          status?: number;
        };
        err.status = 403;
        throw err;
      }
      return mockDb.createDoc(coll, data);
    },
    async patchDoc(coll: string, id: string, updates: Record<string, unknown>) {
      return mockDb.patchDoc(coll, id, updates);
    },
    async deleteDoc(coll: string, id: string) {
      deleteCalls.push({ coll, id });
    },
  } as unknown as FirestoreRestClient;

  const deniedSvc = new DiscoveryService(denyingDb, new OverpassProvider());
  await assert.rejects(
    () =>
      deniedSvc.runOverpassDiscovery({
        organisationId: 'org-mumbai-test',
        campaignId: 'camp-mumbai-dental',
        actorId: 'user-mumbai-test',
        locationOverride: 'Mumbai, Maharashtra, India',
        categoryOverride: 'Dental Clinics',
        maxRecordsOverride: 2,
      }),
    (err: unknown) => (err as { status?: number })?.status === 403
  );
  assert.equal(deleteCalls.some((c) => c.coll === 'businesses'), true);

  clearOverpassCaches();
  const prevUrl = process.env.OVERPASS_API_URL;
  process.env.OVERPASS_API_URL = 'http://127.0.0.1:9/invalid-overpass';
  try {
    const failingSvc = new DiscoveryService(mockDb, {
      id: 'overpass',
      displayName: 'OpenStreetMap / Overpass API',
      async discover() {
        throw new Error('OpenStreetMap / Overpass API servers are currently unavailable. No placeholder data was generated.');
      },
    });
    await assert.rejects(
      () =>
        failingSvc.runOverpassDiscovery({
          organisationId: 'org-mumbai-test',
          campaignId: 'camp-mumbai-dental',
          actorId: 'user-mumbai-test',
        }),
      /No placeholder data was generated/i
    );
  } finally {
    if (prevUrl === undefined) delete process.env.OVERPASS_API_URL;
    else process.env.OVERPASS_API_URL = prevUrl;
  }
});

test('FirestoreRestClient logs safe diagnostics on 403 without leaking tokens and DiscoveryService preserves primary 403', async () => {
  const originalFetch = globalThis.fetch;
  const originalConsoleError = console.error;
  const capturedRequests: Array<{ url: string; method: string; authHeader: string | null }> = [];
  const capturedErrors: string[] = [];
  const secretToken = 'secret-firebase-id-token-do-not-leak';

  console.error = (...args: unknown[]) => {
    capturedErrors.push(args.map((a) => (typeof a === 'string' ? a : JSON.stringify(a))).join(' '));
  };

  globalThis.fetch = (async (input: RequestInfo | URL, init?: RequestInit) => {
    const url = typeof input === 'string' ? input : input.toString();
    const headers = new Headers(init?.headers);
    capturedRequests.push({
      url,
      method: (init?.method || 'GET').toUpperCase(),
      authHeader: headers.get('Authorization'),
    });

    if (url.includes(':commit')) {
      return new Response(
        JSON.stringify({
          error: { code: 403, message: 'Missing or insufficient permissions.', status: 'PERMISSION_DENIED' },
        }),
        { status: 403, headers: { 'Content-Type': 'application/json' } }
      );
    }

    return new Response(
      JSON.stringify({
        name: 'projects/ambient-gift-p07pf/databases/ai-studio-73acd9bf-2eba-4034-8790-49c24d7f555d/documents/campaigns/camp-1',
        fields: {
          id: { stringValue: 'camp-1' },
          organisation_id: { stringValue: 'org_test_1' },
          name: { stringValue: 'Mumbai Dental' },
          location: { stringValue: 'Mumbai, Maharashtra, India' },
          category: { stringValue: 'Dental Clinics' },
          services: { arrayValue: { values: [{ stringValue: 'SEO' }] } },
          max_records: { integerValue: '10' },
          status: { stringValue: 'active' },
          created_by: { stringValue: 'uid_test_1' },
        },
      }),
      { status: 200, headers: { 'Content-Type': 'application/json' } }
    );
  }) as typeof fetch;

  try {
    const client = new FirestoreRestClient(secretToken);
    const info = client.getDatabaseInfo();
    assert.equal(info.projectId, 'ambient-gift-p07pf');
    assert.equal(info.databaseId, 'ai-studio-73acd9bf-2eba-4034-8790-49c24d7f555d');

    await assert.rejects(
      () =>
        client.createDoc('leads', {
          organisation_id: 'org_test_1',
          campaign_id: 'camp-1',
          business_name: 'Dental Care',
          category: 'Dental Clinics',
          status: 'new',
          pipeline_stage: 'New',
        }),
      (err: FirestoreRestError) => {
        assert.equal(err.status, 403);
        assert.equal(err.firestoreOperation, 'create');
        assert.equal(err.firestoreCollection, 'leads');
        assert.equal(err.firestoreMethod, 'POST');
        assert.equal(err.firestoreDatabaseId, 'ai-studio-73acd9bf-2eba-4034-8790-49c24d7f555d');
        assert.match(err.firestoreDocPath || '', /databases\/ai-studio-73acd9bf-2eba-4034-8790-49c24d7f555d\/documents\/leads\//);
        assert.match(err.message, /\[create leads\/.+ on db=ai-studio-73acd9bf-2eba-4034-8790-49c24d7f555d\]/);
        assert.equal(err.message.includes(secretToken), false);
        return true;
      }
    );

    assert.equal(capturedRequests[0]?.method, 'POST');
    assert.equal(capturedRequests[0]?.authHeader, `Bearer ${secretToken}`);
    assert.ok(capturedErrors.some((line) => line.includes('[FirestoreRestClient] Request failed:')));
    assert.equal(capturedErrors.some((line) => line.includes(secretToken)), false);

    // Ensure DiscoveryService preserves primary 403 on leads even if markFailed also fails
    const maskedErrDb = {
      async getDoc(coll: string, id: string) {
        if (coll === 'campaigns') {
          return {
            id,
            organisation_id: 'org_test_1',
            name: 'Mumbai Dental',
            location: 'Mumbai, Maharashtra, India',
            category: 'Dental Clinics',
            services: ['SEO'],
            max_records: 10,
            status: 'active',
            created_by: 'uid_test_1',
          };
        }
        return {
          id,
          organisation_id: 'org_test_1',
          campaign_id: 'camp-1',
          status: 'running',
          attempt_count: 1,
          max_attempts: 3,
          cancel_requested: false,
        };
      },
      async listByOrg() {
        return [];
      },
      async createDoc(coll: string, data: Record<string, unknown>) {
        if (coll === 'leads') {
          const e = new Error(
            'Firestore REST error (403) [create leads/lead-1 on db=ai-studio-73acd9bf-2eba-4034-8790-49c24d7f555d]: Missing or insufficient permissions.'
          ) as FirestoreRestError;
          e.status = 403;
          e.firestoreOperation = 'create';
          e.firestoreCollection = 'leads';
          throw e;
        }
        return { id: `${coll}-1`, ...data };
      },
      async patchDoc(coll: string, id: string, updates: Record<string, unknown>) {
        if (updates.last_error) {
          const e = new Error('Secondary markFailed 403') as FirestoreRestError;
          e.status = 403;
          throw e;
        }
        return { id, ...updates };
      },
      async deleteDoc() {
        return;
      },
    } as unknown as FirestoreRestClient;

    const svc = new DiscoveryService(maskedErrDb, {
      id: 'overpass',
      displayName: 'OpenStreetMap / Overpass API',
      async discover() {
        return {
          providerName: 'OpenStreetMap / Overpass API',
          metadata: { queryDurationMs: 10 },
          records: [
            {
              business_name: 'Smile Studio',
              category: 'Dental Clinics',
              address: 'Mumbai',
              locality: 'Andheri',
              city: 'Mumbai',
              state: 'Maharashtra',
              country: 'India',
              website_url: `https://${'a'.repeat(240)}.example-clinic.org`,
              public_phone: '+91 22 2620 1234',
              public_email: null,
              source_name: 'OpenStreetMap (Overpass)',
              source_provider: 'overpass',
              source_url: 'https://www.openstreetmap.org/node/1',
              source_identifier: 'node/1',
              source_verified_at: '2026-12-17T06:00:00.000Z',
              latitude: 19.12,
              longitude: 72.83,
              verification_status: 'source_listed',
              evidence_type: 'osm_directory_listing',
            },
          ],
        };
      },
    });

    await assert.rejects(
      () =>
        svc.runOverpassDiscovery({
          organisationId: 'org_test_1',
          campaignId: 'camp-1',
          actorId: 'uid_test_1',
        }),
      (err: FirestoreRestError) => err.status === 403 && err.firestoreCollection === 'leads'
    );
  } finally {
    globalThis.fetch = originalFetch;
    console.error = originalConsoleError;
  }
});
