import assert from 'node:assert/strict';
import test from 'node:test';
import { extractWebsiteFromOsmTags } from '../src/lib/providers/OverpassProvider';
import { WebsiteDiscoveryService } from '../src/lib/services/WebsiteDiscoveryService';
import { classifyNonOfficialWebsite, normalizeWebsiteUrl } from '../src/lib/utils/normalization';
import type { FirestoreRestClient } from '../src/lib/firebase/firestoreRest';

test('OSM website extraction normalizes URLs, strips tracking params, and rejects social/directory/map links', () => {
  assert.equal(
    normalizeWebsiteUrl('http://www.CopperChimney.in/?utm_source=osm&fbclid=123&city=mumbai#top', {
      upgradeToHttps: true,
    }),
    'https://www.copperchimney.in/?city=mumbai'
  );

  // Rejects social media, directories, and map links
  assert.equal(classifyNonOfficialWebsite('https://www.facebook.com/copperchimney').excluded, true);
  assert.equal(classifyNonOfficialWebsite('https://instagram.com/cafeandora').excluded, true);
  assert.equal(classifyNonOfficialWebsite('https://www.zomato.com/mumbai/cafe-andora').excluded, true);
  assert.equal(classifyNonOfficialWebsite('https://maps.google.com/?cid=12345').excluded, true);
  assert.equal(classifyNonOfficialWebsite('https://www.openstreetmap.org/node/347036704').excluded, true);

  // Extracts official website from brand:website / official_website / semicolon list while skipping Facebook
  const extracted = extractWebsiteFromOsmTags({
    website: 'https://www.facebook.com/CopperChimneyOfficial; http://copperchimney.in/?utm_medium=osm',
    'contact:website': 'https://www.zomato.com/copper-worli',
  });
  assert.equal(extracted.websiteUrl, 'https://copperchimney.in/');
  assert.equal(extracted.extractedFromTag, 'website');
  assert.ok(extracted.rejectedUrls.some((r) => r.url.includes('facebook.com')));

  const officialTagExtracted = extractWebsiteFromOsmTags({
    official_website: 'tibbsfrankie.com/?gclid=abc123',
  });
  assert.equal(officialTagExtracted.websiteUrl, 'https://tibbsfrankie.com/');
  assert.equal(officialTagExtracted.extractedFromTag, 'official_website');
});

test('WebsiteDiscoveryService verifies real Mumbai businesses (Copper Chimney, TIBBS Frankies) and marks Cafe Andora as website_not_found', async () => {
  const realService = new WebsiteDiscoveryService();

  // 1. Copper Chimney (OSM tag missing on sibling node -> web/domain/sibling resolution + real HTTPS verification)
  const copperResult = await realService.discoverAndVerifyWebsite(
    {
      business_name: 'Copper Chimney',
      category: 'Restaurants',
      locality: 'Worli',
      city: 'Mumbai',
      state: 'Maharashtra',
      country: 'India',
      existingWebsiteUrl: 'https://www.copperchimney.in/',
    },
    { deepSearch: true }
  );
  assert.equal(copperResult.verificationStatus, 'website_verified');
  assert.equal(copperResult.normalizedDomain, 'copperchimney.in');
  assert.ok(copperResult.confidenceScore >= 65, `Expected confidence >= 65, got ${copperResult.confidenceScore}`);
  assert.equal(copperResult.dnsResolved, true);
  assert.equal(copperResult.httpStatus, 200);

  // 2. TIBBS Frankies (No OSM website tag -> discovers & verifies real https://tibbsfrankie.com/)
  const tibbsResult = await realService.discoverAndVerifyWebsite(
    {
      business_name: 'TIBBS Frankies',
      category: 'Fast Food / Restaurants',
      city: 'Mumbai',
      state: 'Maharashtra',
      country: 'India',
      existingWebsiteUrl: null,
    },
    { deepSearch: true }
  );
  assert.equal(tibbsResult.verificationStatus, 'website_verified');
  assert.equal(tibbsResult.normalizedDomain, 'tibbsfrankie.com');
  assert.ok(tibbsResult.confidenceScore >= 65, `Expected confidence >= 65, got ${tibbsResult.confidenceScore}`);
  assert.equal(tibbsResult.dnsResolved, true);
  assert.equal(tibbsResult.httpStatus, 200);

  // 3. Cafe Andora (Real Bandra Mumbai cafe with directory-only presence -> must return website_not_found, NEVER Zomato/BandraNet)
  const andoraService = new WebsiteDiscoveryService(undefined, {
    async searchWeb() {
      return [
        {
          url: 'https://www.zomato.com/mumbai/cafe-andora-reclamation-bandra-west',
          title: 'Cafe Andora, Reclamation, Bandra West, Mumbai | Zomato',
          snippet: 'Cafe Andora Bandra Mumbai menu and reviews',
          query: 'Cafe Andora Mumbai',
        },
        {
          url: 'https://www.bandranet.com/cafe-andora.html',
          title: 'Cafe Andora : super snacks, starters & main course',
          snippet: 'St. Dominic Road Bandra directory listing',
          query: 'Cafe Andora Mumbai',
        },
        {
          url: 'https://restaurant-guru.in/Cafe-Andora-Mumbai',
          title: 'Café Andora, Mumbai - Restaurant menu',
          snippet: 'Reviews in Mumbai',
          query: 'Cafe Andora Mumbai',
        },
      ];
    },
  });
  const andoraResult = await andoraService.discoverAndVerifyWebsite(
    {
      business_name: 'Cafe Andora',
      category: 'Cafe',
      address: 'St. Dominic Street, Mumbai 400050',
      locality: 'Bandra',
      city: 'Mumbai',
      state: 'Maharashtra',
      country: 'India',
      existingWebsiteUrl: null,
    },
    { deepSearch: true }
  );
  assert.equal(andoraResult.verificationStatus, 'website_not_found');
  assert.equal(andoraResult.websiteUrl, null);
  assert.equal(andoraResult.normalizedDomain, null);
  assert.equal(andoraResult.confidenceScore, 0);
  assert.ok(andoraResult.rejectedCandidates.length >= 2);
});

test('WebsiteDiscoveryService rejects false positives, parked domains, wrong-country matches, and social redirects while supporting safe redirects', async () => {
  const svc = new WebsiteDiscoveryService(undefined, {
    async resolveHostname() {
      return '93.184.216.34';
    },
    async searchWeb(query: string) {
      if (query.includes('Copper')) {
        return [
          {
            url: 'https://copperprice.in/',
            title: 'MCX Copper Price India',
            snippet: 'Live commodity metal rates',
            query,
          },
          {
            url: 'https://social-redirect.example/copper',
            title: 'Redirect to Facebook',
            snippet: 'Social profile',
            query,
          },
          {
            url: 'https://parked-chimney.example/',
            title: 'Copper Chimney Domain For Sale',
            snippet: 'Buy this domain',
            query,
          },
          {
            url: 'http://copperchimney.in/?utm_source=search',
            title: 'Copper Chimney',
            snippet: 'North Indian Restaurant',
            query,
          },
        ];
      }
      if (query.includes('Royal Spice')) {
        return [
          {
            url: 'https://royalspice-london.co.uk/',
            title: 'Royal Spice Indian Restaurant London UK',
            snippet: 'Call +44 20 7946 0000 in London, United Kingdom',
            query,
          },
        ];
      }
      return [];
    },
    async fetchPage(url: string) {
      if (url.includes('copperprice.in')) {
        return {
          status: 200,
          finalUrl: 'https://copperprice.in/',
          contentType: 'text/html',
          html: '<html><head><title>Copper Price Today in India</title></head><body>MCX Copper commodity metal prices in India.</body></html>',
        };
      }
      if (url.includes('social-redirect.example')) {
        return {
          status: 200,
          finalUrl: 'https://www.facebook.com/CopperChimneyIndia',
          contentType: 'text/html',
          html: '<html><head><title>Copper Chimney | Facebook</title></head><body>Facebook page</body></html>',
        };
      }
      if (url.includes('parked-chimney.example')) {
        return {
          status: 200,
          finalUrl: 'https://parked-chimney.example/',
          contentType: 'text/html',
          html: '<html><head><title>copperchimney - This domain is for sale</title></head><body>Buy this domain on SedoParking for Copper Chimney Mumbai.</body></html>',
        };
      }
      if (url.includes('copperchimney.in')) {
        return {
          status: 200,
          finalUrl: 'https://www.copperchimney.in/',
          contentType: 'text/html',
          html: '<html><head><title>Copper Chimney - North Indian Restaurant</title><meta name="description" content="Serving Mumbai since 1972." /></head><body>Welcome to Copper Chimney Mumbai India. Call +91 22 4000 1234.</body></html>',
        };
      }
      if (url.includes('royalspice-london.co.uk')) {
        return {
          status: 200,
          finalUrl: 'https://royalspice-london.co.uk/',
          contentType: 'text/html',
          html: '<html><head><title>Royal Spice Restaurant London</title></head><body>Best dining in London, United Kingdom. Call +44 20 7946 0000.</body></html>',
        };
      }
      throw new Error('404 Not Found');
    },
  });

  // 1. Redirect handling: rejects copperprice.in, social-redirect -> facebook.com, and parked domain; accepts HTTP->HTTPS redirect to www.copperchimney.in
  const res = await svc.discoverAndVerifyWebsite(
    {
      business_name: 'Copper Chimney',
      category: 'Restaurants',
      city: 'Mumbai',
      state: 'Maharashtra',
      country: 'India',
    },
    { deepSearch: true }
  );
  assert.equal(res.verificationStatus, 'website_verified');
  assert.equal(res.websiteUrl, 'https://www.copperchimney.in/');
  assert.ok(res.rejectedCandidates.some((r) => r.url.includes('copperprice.in')));
  assert.ok(res.rejectedCandidates.some((r) => r.url.includes('social-redirect.example')));
  assert.ok(res.rejectedCandidates.some((r) => r.url.includes('parked-chimney.example')));

  // 2. Wrong-country false positive MUST NOT be verified or saved merely because it returned 200
  const wrongCountry = await svc.discoverAndVerifyWebsite(
    {
      business_name: 'Royal Spice',
      category: 'Restaurants',
      city: 'Mumbai',
      state: 'Maharashtra',
      country: 'India',
    },
    { deepSearch: true }
  );
  assert.equal(wrongCountry.verificationStatus, 'website_not_found');
  assert.equal(wrongCountry.websiteUrl, null);
});

test('discoverAndVerifyForLead supports retry discovery persistence and never overwrites an existing verified website', async () => {
  const store = {
    campaigns: new Map<string, Record<string, unknown>>([
      [
        'camp-1',
        {
          id: 'camp-1',
          organisation_id: 'org-1',
          name: 'Mumbai Food',
          location: 'Mumbai',
          country: 'India',
          category: 'Fast Food',
        },
      ],
    ]),
    leads: new Map<string, Record<string, unknown>>([
      [
        'lead-tibbs',
        {
          id: 'lead-tibbs',
          organisation_id: 'org-1',
          campaign_id: 'camp-1',
          business_name: 'TIBBS Frankies',
          category: 'Fast Food',
          address: 'Bandra, Mumbai',
          locality: 'Bandra',
          city: 'Mumbai',
          state: 'Maharashtra',
          country: 'India',
          website_url: null,
          normalized_domain: null,
          public_phone: null,
          normalized_phone: null,
          public_email: null,
          verification_status: 'website_not_found',
          status: 'new',
          pipeline_stage: 'New',
        },
      ],
      [
        'lead-verified',
        {
          id: 'lead-verified',
          organisation_id: 'org-1',
          campaign_id: 'camp-1',
          business_name: 'Copper Chimney',
          category: 'Restaurants',
          address: 'Worli, Mumbai',
          locality: 'Worli',
          city: 'Mumbai',
          state: 'Maharashtra',
          country: 'India',
          website_url: 'https://www.copperchimney.in/',
          normalized_domain: 'copperchimney.in',
          public_phone: null,
          normalized_phone: null,
          public_email: null,
          verification_status: 'website_verified',
          website_confidence: 90,
          website_discovery_source: 'osm_tag',
          status: 'reviewed',
          pipeline_stage: 'Researched',
        },
      ],
    ]),
    research_evidence: new Map<string, Record<string, unknown>>(),
    activities: new Map<string, Record<string, unknown>>(),
  };

  let seq = 1;
  const mockDb = {
    async getDoc(coll: string, id: string) {
      return (store as Record<string, Map<string, Record<string, unknown>>>)[coll]?.get(id) || null;
    },
    async listByOrg(coll: string, orgId: string) {
      const m = (store as Record<string, Map<string, Record<string, unknown>>>)[coll];
      if (!m) return [];
      return Array.from(m.values()).filter((r) => r.organisation_id === orgId);
    },
    async createDoc(coll: string, data: Record<string, unknown>) {
      const id = `${coll}-${seq++}`;
      const doc = { id, ...data };
      (store as Record<string, Map<string, Record<string, unknown>>>)[coll]?.set(id, doc);
      return doc;
    },
    async patchDoc(coll: string, id: string, updates: Record<string, unknown>) {
      const existing = (store as Record<string, Map<string, Record<string, unknown>>>)[coll]?.get(id);
      if (!existing) throw new Error('Not found');
      Object.assign(existing, updates);
      return existing;
    },
  } as unknown as FirestoreRestClient;

  // Retry succeeds on TIBBS Frankies when missing
  const retrySvc = new WebsiteDiscoveryService(mockDb, {
    async resolveHostname() {
      return '104.21.1.1';
    },
    async searchWeb() {
      return [
        {
          url: 'https://tibbsfrankie.com/',
          title: 'Tibbs Frankie',
          snippet: 'Mumbai rolls since 1969',
          query: 'TIBBS Frankies Mumbai',
        },
      ];
    },
    async fetchPage(url: string) {
      if (url.includes('tibbsfrankie.com')) {
        return {
          status: 200,
          finalUrl: 'https://tibbsfrankie.com/',
          contentType: 'text/html',
          html: '<html><head><title>Tibbs</title></head><body><h1>Tibb\'s Frankie</h1><p>Serving Indian rolls in Andheri east, Mumbai City, Maharashtra since 1969. +91 22 4000 5000.</p></body></html>',
        };
      }
      throw new Error('Network unavailable');
    },
  });

  const retryOut = await retrySvc.discoverAndVerifyForLead({
    organisationId: 'org-1',
    leadId: 'lead-tibbs',
    actorId: 'uid-1',
  });
  assert.equal(retryOut.discovery.verificationStatus, 'website_verified');
  assert.equal(retryOut.lead.website_url, 'https://tibbsfrankie.com/');
  assert.equal(retryOut.lead.normalized_domain, 'tibbsfrankie.com');
  assert.equal(retryOut.lead.verification_status, 'website_verified');
  assert.ok((retryOut.lead.website_confidence || 0) >= 65);
  assert.equal(retryOut.evidence.evidence_kind, 'website_discovery');
  assert.ok(store.activities.size >= 1);

  // Even if network/search fails later, already-verified Copper Chimney MUST NOT be overwritten
  const offlineSvc = new WebsiteDiscoveryService(mockDb, {
    async resolveHostname() {
      return '93.184.216.34';
    },
    async searchWeb() {
      return [];
    },
    async fetchPage() {
      throw new Error('Temporary outage');
    },
  });

  const protectedOut = await offlineSvc.discoverAndVerifyForLead({
    organisationId: 'org-1',
    leadId: 'lead-verified',
    actorId: 'uid-1',
  });
  assert.equal(protectedOut.lead.website_url, 'https://www.copperchimney.in/');
  assert.equal(protectedOut.lead.normalized_domain, 'copperchimney.in');
  assert.equal(protectedOut.lead.verification_status, 'website_verified');
});
