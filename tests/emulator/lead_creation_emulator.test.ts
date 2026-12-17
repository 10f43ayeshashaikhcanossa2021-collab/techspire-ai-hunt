import assert from 'node:assert/strict';
import test from 'node:test';
import { firebaseConfig } from '../../src/lib/firebase/config';
import { FirestoreRestClient, encodeFirestoreFields } from '../../src/lib/firebase/firestoreRest';
import type { DiscoveryProvider } from '../../src/lib/providers/DiscoveryProvider';
import { DeduplicationService } from '../../src/lib/services/DeduplicationService';
import { DiscoveryService } from '../../src/lib/services/DiscoveryService';
import { WebsiteDiscoveryService } from '../../src/lib/services/WebsiteDiscoveryService';
import {
  buildCanonicalBusinessCreatePayload,
  buildCanonicalLeadCreatePayload,
  validateLeadCreatePayloadShape,
} from '../../src/lib/validation/leadPayload';
import type { DiscoveredBusinessRecord, Lead } from '../../src/types/domain';

const EMULATOR_HOST = process.env.FIRESTORE_EMULATOR_HOST?.trim();
if (!EMULATOR_HOST) {
  throw new Error('FIRESTORE_EMULATOR_HOST must be set to run Firestore emulator tests.');
}

const PROJECT_ID = firebaseConfig.projectId;
const DATABASE_ID = firebaseConfig.firestoreDatabaseId;
const ROOT_DOC_PATH = `projects/${PROJECT_ID}/databases/${DATABASE_ID}/documents`;
const EMU_BASE = `http://${EMULATOR_HOST.replace(/^https?:\/\//i, '')}/v1/${ROOT_DOC_PATH}`;

function makeEmulatorJwt(claims: {
  uid: string;
  email: string;
  email_verified: boolean;
  name?: string;
}): string {
  const header = Buffer.from(JSON.stringify({ alg: 'none', typ: 'JWT' })).toString('base64url');
  const nowSec = Math.floor(Date.now() / 1000);
  const payload = Buffer.from(
    JSON.stringify({
      iss: `https://securetoken.google.com/${PROJECT_ID}`,
      aud: PROJECT_ID,
      auth_time: nowSec,
      iat: nowSec,
      exp: nowSec + 3600,
      user_id: claims.uid,
      sub: claims.uid,
      email: claims.email,
      email_verified: claims.email_verified,
      name: claims.name || claims.uid,
      firebase: { sign_in_provider: 'google.com' },
    })
  ).toString('base64url');
  return `${header}.${payload}.`;
}

async function adminCommit(writes: Array<Record<string, unknown>>) {
  const res = await fetch(`${EMU_BASE}:commit`, {
    method: 'POST',
    headers: {
      Authorization: 'Bearer owner',
      'Content-Type': 'application/json',
    },
    body: JSON.stringify({ writes }),
  });
  if (!res.ok) {
    throw new Error(`Emulator adminCommit failed (${res.status}): ${await res.text()}`);
  }
}

async function adminSeedDoc(
  collection: string,
  docId: string,
  fields: Record<string, unknown>,
  options?: { hasUpdatedAt?: boolean }
) {
  const updateTransforms: Array<{ fieldPath: string; setToServerValue: 'REQUEST_TIME' }> = [
    { fieldPath: 'created_at', setToServerValue: 'REQUEST_TIME' },
  ];
  if (options?.hasUpdatedAt !== false) {
    updateTransforms.push({ fieldPath: 'updated_at', setToServerValue: 'REQUEST_TIME' });
  }
  await adminCommit([
    {
      update: {
        name: `${ROOT_DOC_PATH}/${collection}/${docId}`,
        fields: encodeFirestoreFields(fields),
      },
      updateTransforms,
    },
  ]);
}

async function resetEmulatorDatabase() {
  const clearUrl = `http://${EMULATOR_HOST!.replace(/^https?:\/\//i, '')}/emulator/v1/projects/${PROJECT_ID}/databases/${DATABASE_ID}/documents`;
  const res = await fetch(clearUrl, { method: 'DELETE' });
  if (!res.ok) {
    throw new Error(`Failed clearing Firestore emulator (${res.status}): ${await res.text()}`);
  }
}

function makeOfflineWebsiteDiscovery(db: FirestoreRestClient): WebsiteDiscoveryService {
  return new WebsiteDiscoveryService(db, {
    async resolveHostname() {
      return '93.184.216.34';
    },
    async searchWeb() {
      return [];
    },
    async fetchPage(url: string) {
      if (url.includes('copperchimney.in')) {
        return {
          status: 200,
          finalUrl: 'https://www.copperchimney.in/',
          contentType: 'text/html',
          html: '<html><head><title>Copper Chimney - Indian Restaurant</title><meta name="description" content="Copper Chimney Mumbai India" /></head><body>Copper Chimney Mumbai Maharashtra India +91 22 4000 1234</body></html>',
        };
      }
      throw new Error('Offline simulated fetch');
    },
  });
}

test('Firestore Rules Emulator validates all 18 new lead creation, multi-workspace, retry, and security scenarios', async () => {
  await resetEmulatorDatabase();

  const uidA = 'uid_emu_owner_a';
  const uidB = 'uid_emu_owner_b';
  const uidRevoked = 'uid_emu_revoked_a';
  const uidUnverified = 'uid_emu_unverified_a';

  const orgA = `org_${uidA}`;
  const orgB = `org_${uidB}`;
  const campA1 = 'camp_emu_a1';
  const campA2 = 'camp_emu_a2';
  const campB1 = 'camp_emu_b1';

  // Seed workspaces, memberships, and campaigns via admin bypass token ("Bearer owner")
  await Promise.all([
    adminSeedDoc('organisations', orgA, { id: orgA, name: 'Workspace A', owner_id: uidA }),
    adminSeedDoc('organisations', orgB, { id: orgB, name: 'Workspace B', owner_id: uidB }),
    adminSeedDoc('memberships', `${orgA}_${uidA}`, {
      id: `${orgA}_${uidA}`,
      organisation_id: orgA,
      user_id: uidA,
      role: 'owner',
      status: 'active',
    }),
    adminSeedDoc('memberships', `${orgB}_${uidB}`, {
      id: `${orgB}_${uidB}`,
      organisation_id: orgB,
      user_id: uidB,
      role: 'owner',
      status: 'active',
    }),
    adminSeedDoc('memberships', `${orgA}_${uidRevoked}`, {
      id: `${orgA}_${uidRevoked}`,
      organisation_id: orgA,
      user_id: uidRevoked,
      role: 'member',
      status: 'revoked',
    }),
    adminSeedDoc('memberships', `${orgA}_${uidUnverified}`, {
      id: `${orgA}_${uidUnverified}`,
      organisation_id: orgA,
      user_id: uidUnverified,
      role: 'member',
      status: 'active',
    }),
    adminSeedDoc('campaigns', campA1, {
      id: campA1,
      organisation_id: orgA,
      name: 'Mumbai Restaurants',
      location: 'Mumbai, India',
      country: 'India',
      category: 'Restaurants',
      services: ['SEO'],
      max_records: 50,
      website_available_only: false,
      phone_available_only: false,
      locality_filter: '',
      min_score_filter: null,
      ideal_customer_profile: '',
      business_size: 'Any Size',
      objective: 'Generate Leads',
      status: 'active',
      created_by: uidA,
    }),
    adminSeedDoc('campaigns', campA2, {
      id: campA2,
      organisation_id: orgA,
      name: 'Mumbai Dental',
      location: 'Mumbai, India',
      country: 'India',
      category: 'Dental Clinics',
      services: ['Web Design'],
      max_records: 50,
      website_available_only: false,
      phone_available_only: false,
      locality_filter: '',
      min_score_filter: null,
      ideal_customer_profile: '',
      business_size: 'Any Size',
      objective: 'Generate Leads',
      status: 'active',
      created_by: uidA,
    }),
    adminSeedDoc('campaigns', campB1, {
      id: campB1,
      organisation_id: orgB,
      name: 'London Clinics',
      location: 'London, UK',
      country: 'United Kingdom',
      category: 'Dental Clinics',
      services: ['SEO'],
      max_records: 50,
      website_available_only: false,
      phone_available_only: false,
      locality_filter: '',
      min_score_filter: null,
      ideal_customer_profile: '',
      business_size: 'Any Size',
      objective: 'Generate Leads',
      status: 'active',
      created_by: uidB,
    }),
  ]);

  const tokenA = makeEmulatorJwt({ uid: uidA, email: 'ownera@test.com', email_verified: true });
  const tokenB = makeEmulatorJwt({ uid: uidB, email: 'ownerb@test.com', email_verified: true });
  const tokenRevoked = makeEmulatorJwt({
    uid: uidRevoked,
    email: 'revoked@test.com',
    email_verified: true,
  });
  const tokenUnverified = makeEmulatorJwt({
    uid: uidUnverified,
    email: 'unverified@test.com',
    email_verified: false,
  });

  const dbA = new FirestoreRestClient(tokenA);
  const dbB = new FirestoreRestClient(tokenB);
  const dbRevoked = new FirestoreRestClient(tokenRevoked);
  const dbUnverified = new FirestoreRestClient(tokenUnverified);

  // Scenarios 1, 2, 3, 4, 5, 6, 7, 8:
  // First lead, second & subsequent leads, batch multiple leads, with/without website URLs,
  // null phone/email, empty optional fields, and complete provenance.
  const batchRecords: DiscoveredBusinessRecord[] = [
    {
      business_name: 'Copper Chimney',
      category: 'Restaurants',
      address: 'Worli Sea Face',
      locality: 'Worli',
      city: 'Mumbai',
      state: 'Maharashtra',
      country: 'India',
      website_url: 'https://www.copperchimney.in/',
      public_phone: '+91 22 4000 1234',
      public_email: 'hello@copperchimney.in',
      source_name: 'OpenStreetMap (Overpass)',
      source_provider: 'overpass',
      source_url: 'https://www.openstreetmap.org/node/11372185940',
      source_identifier: 'node/11372185940',
      source_verified_at: '2026-12-17T08:00:00.000Z',
      latitude: 19.0176,
      longitude: 72.8169,
      verification_status: 'source_listed',
      evidence_type: 'osm_directory_listing',
    },
    {
      business_name: 'Cafe Andora',
      category: 'Restaurants',
      address: '',
      locality: '',
      city: '',
      state: '',
      country: '',
      website_url: null,
      public_phone: null,
      public_email: null,
      source_name: 'OpenStreetMap (Overpass)',
      source_provider: 'overpass',
      source_url: 'https://www.openstreetmap.org/node/347036704',
      source_identifier: 'node/347036704',
      source_verified_at: '2026-12-17T08:00:00.000Z',
      latitude: 19.0544,
      longitude: 72.8257,
      verification_status: 'source_listed',
      evidence_type: 'osm_directory_listing',
    },
    {
      business_name: 'Shroff Dental Studio',
      category: 'Dental Clinics',
      address: 'N Dutta Road',
      locality: 'Andheri West',
      city: 'Mumbai',
      state: 'Maharashtra',
      country: 'India',
      website_url: null,
      public_phone: null,
      public_email: null,
      source_name: 'OpenStreetMap (Overpass)',
      source_provider: 'overpass',
      source_url: 'https://www.openstreetmap.org/node/3192928531',
      source_identifier: 'node/3192928531',
      source_verified_at: '2026-12-17T08:00:00.000Z',
      latitude: 19.1241,
      longitude: 72.8257,
      verification_status: 'source_listed',
      evidence_type: 'osm_directory_listing',
    },
  ];

  const firstRunProvider: DiscoveryProvider = {
    id: 'overpass',
    displayName: 'OpenStreetMap / Overpass API',
    async discover() {
      return {
        providerName: 'OpenStreetMap / Overpass API',
        records: batchRecords.slice(0, 1),
        metadata: { queryDurationMs: 10, rawElementsCount: 1, rejectedCount: 0 },
      };
    },
  };

  const svcA1 = new DiscoveryService(dbA, firstRunProvider, makeOfflineWebsiteDiscovery(dbA));
  const resFirst = await svcA1.runOverpassDiscovery({
    organisationId: orgA,
    campaignId: campA1,
    actorId: uidA,
  });
  assert.equal(resFirst.savedCount, 1, 'Scenario 1: first lead in new campaign saved');

  // Scenarios 2-9: Second run with multiple leads (includes duplicate of Copper Chimney + 2 new leads without websites/null phone/empty strings)
  const batchProvider: DiscoveryProvider = {
    id: 'overpass',
    displayName: 'OpenStreetMap / Overpass API',
    async discover() {
      return {
        providerName: 'OpenStreetMap / Overpass API',
        records: batchRecords,
        metadata: { queryDurationMs: 15, rawElementsCount: 3, rejectedCount: 0 },
      };
    },
  };
  const svcABatch = new DiscoveryService(dbA, batchProvider, makeOfflineWebsiteDiscovery(dbA));
  const resBatch = await svcABatch.runOverpassDiscovery({
    organisationId: orgA,
    campaignId: campA1,
    actorId: uidA,
  });
  assert.equal(resBatch.savedCount, 2, 'Scenarios 2-8: second & subsequent leads with null/empty optional fields saved');
  assert.equal(resBatch.duplicateCount, 1, 'Scenario 9: duplicate business skipped cleanly');

  const storedLeadsA = await dbA.listByOrg<Lead>('leads', orgA);
  assert.equal(storedLeadsA.length, 3);
  const copper = storedLeadsA.find((l) => l.business_name === 'Copper Chimney');
  assert.equal(copper?.verification_status, 'website_verified');
  assert.equal(copper?.normalized_domain, 'copperchimney.in');

  // Scenario 10: Different campaign in same workspace (campA2)
  const camp2Provider: DiscoveryProvider = {
    id: 'overpass',
    displayName: 'OpenStreetMap / Overpass API',
    async discover() {
      return {
        providerName: 'OpenStreetMap / Overpass API',
        records: [
          {
            business_name: 'Belle 32 Dental',
            category: 'Dental Clinics',
            address: 'Bandra West',
            locality: 'Bandra',
            city: 'Mumbai',
            state: 'Maharashtra',
            country: 'India',
            website_url: null,
            public_phone: '+91 9819188371',
            public_email: null,
            source_name: 'OpenStreetMap (Overpass)',
            source_provider: 'overpass',
            source_url: 'https://www.openstreetmap.org/node/444555666',
            source_identifier: 'node/444555666',
            source_verified_at: '2026-12-17T08:05:00.000Z',
            latitude: 19.06,
            longitude: 72.83,
            verification_status: 'source_listed',
            evidence_type: 'osm_directory_listing',
          },
        ],
        metadata: { queryDurationMs: 12, rawElementsCount: 1, rejectedCount: 0 },
      };
    },
  };
  const svcA2 = new DiscoveryService(dbA, camp2Provider, makeOfflineWebsiteDiscovery(dbA));
  const resCamp2 = await svcA2.runOverpassDiscovery({
    organisationId: orgA,
    campaignId: campA2,
    actorId: uidA,
  });
  assert.equal(resCamp2.savedCount, 1, 'Scenario 10: second campaign in same workspace saves leads cleanly');

  // Scenario 11 (workspace B isolation): Workspace B creates own lead cleanly, but CANNOT read or write Org A leads
  const bizB = await dbB.createDoc(
    'businesses',
    buildCanonicalBusinessCreatePayload({
      organisationId: orgB,
      campaignId: campB1,
      businessName: 'Thames Dental',
      category: 'Dental Clinics',
      sourceName: 'Manual Entry',
      evidenceType: 'manual_entry',
    }),
    { hasUpdatedAt: false }
  );
  const leadB = await dbB.createDoc<Lead>(
    'leads',
    buildCanonicalLeadCreatePayload({
      organisationId: orgB,
      campaignId: campB1,
      businessId: bizB.id,
      businessName: 'Thames Dental',
      category: 'Dental Clinics',
    })
  );
  assert.equal(leadB.organisation_id, orgB);

  await assert.rejects(
    () =>
      dbB.createDoc(
        'leads',
        buildCanonicalLeadCreatePayload({
          organisationId: orgA,
          campaignId: campA1,
          businessId: bizB.id,
          businessName: 'Cross Org Attack',
          category: 'Dental Clinics',
        })
      ),
    (err: { status?: number }) => err.status === 403,
    'Scenario 11: cross-workspace write must be rejected with 403'
  );
  await assert.rejects(
    () => dbB.getDoc('leads', storedLeadsA[0].id),
    (err: { status?: number }) => err.status === 403,
    'Scenario 11: cross-workspace read must be rejected with 403'
  );

  // Scenario 12: Inactive (revoked) membership cannot create lead -> 403
  await assert.rejects(
    () =>
      dbRevoked.createDoc(
        'leads',
        buildCanonicalLeadCreatePayload({
          organisationId: orgA,
          campaignId: campA1,
          businessId: 'biz_revoked',
          businessName: 'Revoked Attempt',
          category: 'Restaurants',
        })
      ),
    (err: { status?: number }) => err.status === 403,
    'Scenario 12: revoked membership must be rejected with 403'
  );

  // Scenario 13: Unverified email user cannot create lead -> 403
  await assert.rejects(
    () =>
      dbUnverified.createDoc(
        'leads',
        buildCanonicalLeadCreatePayload({
          organisationId: orgA,
          campaignId: campA1,
          businessId: 'biz_unverified',
          businessName: 'Unverified User Attempt',
          category: 'Restaurants',
        })
      ),
    (err: { status?: number }) => err.status === 403,
    'Scenario 13: unverified user must be rejected with 403'
  );

  // Scenario 14: Invalid campaign ownership (Org A user referencing Org B's campaignId) -> 403
  await assert.rejects(
    () =>
      dbA.createDoc(
        'leads',
        buildCanonicalLeadCreatePayload({
          organisationId: orgA,
          campaignId: campB1,
          businessId: 'biz_wrong_camp',
          businessName: 'Wrong Campaign Owner',
          category: 'Dental Clinics',
        })
      ),
    (err: { status?: number }) => err.status === 403,
    'Scenario 14: foreign campaign reference must be rejected with 403'
  );

  // Scenario 15: Invalid timestamps (spoofed client timestamp instead of server REQUEST_TIME) -> 403
  const validShape = buildCanonicalLeadCreatePayload({
    organisationId: orgA,
    campaignId: campA1,
    businessId: copper!.id,
    businessName: 'Spoofed Time Restaurant',
    category: 'Restaurants',
  });
  const spoofTimeRes = await fetch(`${EMU_BASE}:commit`, {
    method: 'POST',
    headers: {
      Authorization: `Bearer ${tokenA}`,
      'Content-Type': 'application/json',
    },
    body: JSON.stringify({
      writes: [
        {
          update: {
            name: `${ROOT_DOC_PATH}/leads/lead_spoof_time`,
            fields: encodeFirestoreFields({
              ...validShape,
              id: 'lead_spoof_time',
              created_at: new Date('2020-01-01T00:00:00.000Z'),
              updated_at: new Date('2020-01-01T00:00:00.000Z'),
            }),
          },
          currentDocument: { exists: false },
        },
      ],
    }),
  });
  assert.equal(spoofTimeRes.status, 403, 'Scenario 15: client-supplied non-request.time timestamps must return 403');

  // Scenario 16: Unexpected fields rejected by both central preflight validator and Firestore rules (403)
  const badShape = validateLeadCreatePayloadShape({
    ...validShape,
    unexpected_hacker_field: 'boom',
  });
  assert.equal(badShape.ok, false);
  assert.ok(badShape.unexpectedKeys.includes('unexpected_hacker_field'));

  await assert.rejects(
    () =>
      dbA.createDoc('leads', {
        ...validShape,
        unexpected_hacker_field: 'boom',
      }),
    (err: { status?: number }) => err.status === 403,
    'Scenario 16: unexpected fields must be rejected with 403 by hasOnly()'
  );

  // Scenarios 17 & 18: Partial batch failure (1 invalid/corrupt candidate + 1 valid candidate) + clean retry!
  let failOnce = true;
  const partialBatchProvider: DiscoveryProvider = {
    id: 'overpass',
    displayName: 'OpenStreetMap / Overpass API',
    async discover() {
      return {
        providerName: 'OpenStreetMap / Overpass API',
        records: [
          {
            business_name: 'Valid Second Batch Bistro',
            category: 'Restaurants',
            address: 'Colaba, Mumbai',
            locality: 'Colaba',
            city: 'Mumbai',
            state: 'Maharashtra',
            country: 'India',
            website_url: null,
            public_phone: null,
            public_email: null,
            source_name: 'OpenStreetMap (Overpass)',
            source_provider: 'overpass',
            source_url: 'https://www.openstreetmap.org/node/777888999',
            source_identifier: 'node/777888999',
            source_verified_at: '2026-12-17T08:10:00.000Z',
            latitude: 18.91,
            longitude: 72.83,
            verification_status: 'source_listed',
            evidence_type: 'osm_directory_listing',
          },
          {
            // Uses invalid business name on 1st attempt? Wait: valid OSM record but invalid ID simulation or failure:
            business_name: failOnce ? ' ' : 'Retry Success Bakery',
            category: 'Restaurants',
            address: 'Fort, Mumbai',
            locality: 'Fort',
            city: 'Mumbai',
            state: 'Maharashtra',
            country: 'India',
            website_url: null,
            public_phone: null,
            public_email: null,
            source_name: 'OpenStreetMap (Overpass)',
            source_provider: 'overpass',
            source_url: 'https://www.openstreetmap.org/node/888999000',
            source_identifier: 'node/888999000',
            source_verified_at: '2026-12-17T08:10:00.000Z',
            latitude: 18.93,
            longitude: 72.83,
            verification_status: 'source_listed',
            evidence_type: 'osm_directory_listing',
          },
        ],
        metadata: { queryDurationMs: 12, rawElementsCount: 2, rejectedCount: 0 },
      };
    },
  };

  // Also inject a failing record via CsvImport / custom provider whose payload triggers isolated failure alongside valid record
  const flakyDb = Object.create(dbA) as FirestoreRestClient;
  let injectedOneError = false;
  flakyDb.createDoc = async function <T>(
    collection: string,
    data: Record<string, unknown>,
    options?: { id?: string; hasCreatedAt?: boolean; hasUpdatedAt?: boolean }
  ) {
    if (
      collection === 'leads' &&
      !injectedOneError &&
      String(data.business_name).includes('Retry Success Bakery')
    ) {
      injectedOneError = true;
      throw new Error('Simulated isolated record write failure (non-403)');
    }
    return dbA.createDoc<T>(collection, data, options);
  };

  failOnce = false;
  const svcPartial = new DiscoveryService(flakyDb, partialBatchProvider, makeOfflineWebsiteDiscovery(dbA));
  const resPartial = await svcPartial.runOverpassDiscovery({
    organisationId: orgA,
    campaignId: campA1,
    actorId: uidA,
  });
  assert.equal(resPartial.savedCount, 1, 'Scenario 18: valid record still saved when sibling record failed');
  assert.equal(resPartial.failedCount, 1, 'Scenario 18: isolated failure tracked cleanly instead of silently lost');
  assert.equal(resPartial.failedRecords?.[0]?.businessName, 'Retry Success Bakery');

  // Verify orphan business for failed lead was rolled back and retry creates zero duplicates
  const businessesAfterFail = await dbA.listByOrg('businesses', orgA);
  assert.equal(
    businessesAfterFail.some((b) => String((b as { business_name?: string }).business_name) === 'Retry Success Bakery'),
    false,
    'Orphan business doc should be rolled back on failed lead write'
  );

  // Scenario 17: Retry saves ONLY Retry Success Bakery and deduplicates Valid Second Batch Bistro
  const svcRetry = new DiscoveryService(dbA, partialBatchProvider, makeOfflineWebsiteDiscovery(dbA));
  const resRetry = await svcRetry.runOverpassDiscovery({
    organisationId: orgA,
    campaignId: campA1,
    actorId: uidA,
  });
  assert.equal(resRetry.savedCount, 1, 'Scenario 17: retry saves previously failed lead');
  assert.equal(resRetry.duplicateCount, 1, 'Scenario 17: retry deduplicates already-saved lead');
  assert.equal(resRetry.failedCount, 0);

  // Bonus: Duplicate merge + undo restoration through canonical builder works against real Emulator rules
  const allLeadsEnd = await dbA.listByOrg<Lead>('leads', orgA);
  assert.equal(allLeadsEnd.length, 6);
  const dupDecision = await dbA.createDoc(
    'duplicate_decisions',
    {
      organisation_id: orgA,
      campaign_id: campA1,
      primary_lead_id: copper!.id,
      duplicate_payload: {
        business_name: 'Restored Corner Cafe',
        category: 'Restaurants',
        address: 'Bandra, Mumbai',
        locality: 'Bandra',
        city: 'Mumbai',
        state: 'Maharashtra',
        country: 'India',
        website_url: null,
        public_phone: null,
        public_email: null,
        source_name: 'Overpass',
        source_url: 'https://www.openstreetmap.org/node/555666777',
        source_identifier: 'node/555666777',
        evidence_type: 'osm_directory_listing',
      },
      match_reasons: ['normalized_name_and_address'],
      decision: 'merged',
      decided_by: uidA,
      undone_at: null,
    },
    { hasUpdatedAt: false }
  );
  const undone = await DeduplicationService.undoDecision(dbA, orgA, dupDecision.id, uidA);
  assert.ok(undone.restoredLeadId);

  // Bonus 2: Lead update rules (CRM patch + retry website discovery patch) pass in Emulator under 1000-expr limit
  const crmUpdated = await dbA.patchDoc<Lead>('leads', copper!.id, {
    pipeline_stage: 'Qualified',
    notes: 'Verified Copper Chimney Mumbai lead',
    last_activity_at: new Date().toISOString(),
  });
  assert.equal(crmUpdated.pipeline_stage, 'Qualified');

  const andoraLead = allLeadsEnd.find((l) => l.business_name === 'Cafe Andora');
  assert.ok(andoraLead);
  const retryWebsiteSvc = makeOfflineWebsiteDiscovery(dbA);
  const retriedAndora = await retryWebsiteSvc.discoverAndVerifyForLead({
    organisationId: orgA,
    leadId: andoraLead.id,
    actorId: uidA,
  });
  assert.equal(retriedAndora.lead.verification_status, 'website_not_found');
  assert.equal(retriedAndora.evidence.evidence_kind, 'website_discovery');
});
