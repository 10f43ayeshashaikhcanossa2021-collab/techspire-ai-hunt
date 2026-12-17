import test from 'node:test';
import assert from 'node:assert/strict';
import fs from 'node:fs';
import path from 'node:path';

const rulesPath = path.join(process.cwd(), 'firestore.rules');
const blueprintPath = path.join(process.cwd(), 'firebase-blueprint.json');

test('firestore.rules enforces global default deny and zero-trust invariants', () => {
  const rules = fs.readFileSync(rulesPath, 'utf8');

  assert.match(rules, /match \/\{document=\*\*\}\s*\{\s*allow read, write: if false;/);
  assert.match(rules, /function isVerifiedUser\(\)/);
  assert.match(rules, /request\.auth\.token\.email_verified == true/);
  assert.match(rules, /function isOrgMember\(orgId\)/);
  assert.match(rules, /affectedKeys\(\)\.hasOnly\(/);
  assert.match(rules, /created_at == request\.time/);
  assert.match(rules, /updated_at == request\.time/);
  assert.match(rules, /existing\(\)\.status in \['pending', 'running'\]/);
  assert.match(rules, /'progress', 'cancel_requested'/);
  assert.match(rules, /'grounding_verified', 'ungrounded_claims'/);
  assert.match(rules, /existing\(\)\.decision == 'merged'/);
  assert.match(rules, /match \/users\/\{userId\}[\s\S]*allow list: if false;/);
  assert.match(rules, /match \/profiles\/\{profileId\}[\s\S]*profileId == request\.auth\.uid/);
  assert.match(rules, /match \/organisations\/\{organisationId\}[\s\S]*organisationId == \('org_' \+ request\.auth\.uid\)[\s\S]*resource == null/);
  assert.match(rules, /match \/memberships\/\{membershipId\}[\s\S]*resource == null && membershipId == \('org_' \+ request\.auth\.uid \+ '_' \+ request\.auth\.uid\)/);
  assert.match(rules, /match \/workspace_invites\/\{inviteId\}[\s\S]*invited_email == request\.auth\.token\.email\.lower\(\)/);
  assert.match(rules, /'source_provider', 'source_record_id', 'source_url', 'source_verified_at', 'latitude', 'longitude', 'verification_status', 'website_confidence', 'website_discovery_source', 'website_verified_at'/);
  assert.match(rules, /'website_unverified', 'website_not_found'/);
  assert.match(rules, /evidence_kind in \['source', 'website_audit', 'website_discovery'\]/);
  assert.match(rules, /function optStr\(val, maxLen\)/);
  assert.match(rules, /function optNum\(val, minVal, maxVal\)/);
  const isValidLeadBlock = rules.match(/function isValidLead\(data\)[\s\S]*?&& data\.updated_at is timestamp;\s*\}/);
  assert.ok(isValidLeadBlock, 'Expected isValidLead block');
  assert.doesNotMatch(isValidLeadBlock[0], /isOptionalString|isOptionalNumber/, 'isValidLead must use optStr/optNum to stay under Firestore 1000-expression evaluation limit');
  assert.match(rules, /match \/campaigns\/\{campaignId\}[\s\S]*isOrgMember\(existing\(\)\.organisation_id\)/);
});

test('firestore.rules covers every collection defined in firebase-blueprint.json', () => {
  const rules = fs.readFileSync(rulesPath, 'utf8');
  const blueprint = JSON.parse(fs.readFileSync(blueprintPath, 'utf8')) as {
    firestore: Record<string, unknown>;
  };

  const expectedCollections = [
    'users',
    'profiles',
    'organisations',
    'memberships',
    'campaigns',
    'businesses',
    'leads',
    'research_jobs',
    'research_evidence',
    'ai_reports',
    'pitch_drafts',
    'message_drafts',
    'activities',
    'follow_ups',
    'deals',
    'proposals',
    'duplicate_decisions',
    'ai_usage',
    'workspace_invites',
  ];

  for (const col of expectedCollections) {
    assert.ok(
      rules.includes(`match /${col}/`),
      `Missing match block for /${col} in firestore.rules`
    );
  }

  assert.ok(Object.keys(blueprint.firestore).length >= expectedCollections.length);
});

test('authorized org member satisfies leads/businesses/research_jobs/research_evidence rules while unauthorized user is denied', () => {
  const rules = fs.readFileSync(rulesPath, 'utf8');

  const extractList = (pattern: RegExp) => {
    const m = rules.match(pattern);
    assert.ok(m && m[1], `Could not extract field list for ${pattern}`);
    return m[1]
      .split(',')
      .map((s) => s.trim().replace(/^'|'$/g, ''))
      .filter(Boolean);
  };

  const leadHasAll = extractList(/function isValidLead\(data\)\s*\{\s*return data\.keys\(\)\.hasAll\(\[([^\]]+)\]\)/);
  const leadHasOnly = extractList(/function isValidLead\(data\)[\s\S]*?data\.keys\(\)\.hasOnly\(\[([^\]]+)\]\)/);
  const businessHasAll = extractList(/function isValidBusiness\(data\)\s*\{\s*return data\.keys\(\)\.hasAll\(\[([^\]]+)\]\)/);
  const businessHasOnly = extractList(/function isValidBusiness\(data\)[\s\S]*?data\.keys\(\)\.hasOnly\(\[([^\]]+)\]\)/);
  const jobHasAll = extractList(/function isValidResearchJob\(data\)\s*\{\s*return data\.keys\(\)\.hasAll\(\[([^\]]+)\]\)/);
  const jobHasOnly = extractList(/function isValidResearchJob\(data\)[\s\S]*?data\.keys\(\)\.hasOnly\(\[([^\]]+)\]\)/);
  const evidenceHasAll = extractList(/function isValidResearchEvidence\(data\)\s*\{\s*return data\.keys\(\)\.hasAll\(\[([^\]]+)\]\)/);
  const evidenceHasOnly = extractList(/function isValidResearchEvidence\(data\)[\s\S]*?data\.keys\(\)\.hasOnly\(\[([^\]]+)\]\)/);

  const sampleBusinessPayload: Record<string, unknown> = {
    id: 'biz-uuid-1234',
    organisation_id: 'org_member_1',
    campaign_id: 'camp-uuid-1234',
    business_name: "Shroff's Dental Clinic",
    category: 'Dental Clinics',
    address: 'N Dutta Road, Mumbai',
    locality: '',
    city: 'Mumbai',
    state: 'Maharashtra',
    country: 'India',
    website_url: null,
    normalized_domain: null,
    public_phone: null,
    normalized_phone: null,
    public_email: null,
    source_name: 'OpenStreetMap (Overpass)',
    source_url: 'https://www.openstreetmap.org/node/3192928531',
    source_identifier: 'node/3192928531',
    evidence_type: 'directory_listing',
    created_at: 'REQUEST_TIME',
  };

  const sampleJobPayload: Record<string, unknown> = {
    id: 'job-uuid-1234',
    organisation_id: 'org_member_1',
    campaign_id: 'camp-uuid-1234',
    lead_id: null,
    job_type: 'discovery',
    provider: 'overpass',
    query_params: { location: 'Mumbai, Maharashtra, India', category: 'Dental Clinics', keywords: '', maxRecords: 20 },
    status: 'pending',
    attempt_count: 0,
    max_attempts: 3,
    last_error: null,
    next_retry_at: null,
    progress: { done: 0, total: 1 },
    cancel_requested: false,
    results_count: 0,
    saved_count: 0,
    duplicate_count: 0,
    created_by: 'uid_owner',
    created_at: 'REQUEST_TIME',
    updated_at: 'REQUEST_TIME',
  };

  const sampleEvidencePayload: Record<string, unknown> = {
    id: 'ev-uuid-1234',
    organisation_id: 'org_member_1',
    lead_id: 'lead-uuid-1234',
    business_id: 'biz-uuid-1234',
    evidence_kind: 'source',
    source_name: 'OpenStreetMap (Overpass)',
    source_url: 'https://www.openstreetmap.org/node/3192928531',
    source_identifier: 'node/3192928531',
    evidence_type: 'directory_listing',
    collected_at: '2026-12-16T18:00:00.000Z',
    created_at: 'REQUEST_TIME',
  };

  const sampleLeadPayload: Record<string, unknown> = {
    id: 'lead-uuid-1234',
    organisation_id: 'org_member_1',
    campaign_id: 'camp-uuid-1234',
    business_id: 'biz-uuid-1234',
    business_name: "Shroff's Dental Clinic",
    category: 'Dental Clinics',
    address: 'N Dutta Road, Mumbai',
    locality: '',
    city: 'Mumbai',
    state: 'Maharashtra',
    country: 'India',
    website_url: null,
    normalized_domain: null,
    public_phone: null,
    normalized_phone: null,
    public_email: null,
    source_provider: 'overpass',
    source_record_id: 'node/3192928531',
    source_url: 'https://www.openstreetmap.org/node/3192928531',
    source_verified_at: '2026-12-16T18:00:00.000Z',
    latitude: 19.1241574,
    longitude: 72.8257719,
    verification_status: 'website_verified',
    website_confidence: 85,
    website_discovery_source: 'osm_tag',
    website_verified_at: '2026-12-16T18:00:00.000Z',
    status: 'new',
    pipeline_stage: 'New',
    notes: '',
    owner_id: null,
    service_interest: '',
    deal_value: null,
    lost_reason: '',
    last_activity_at: '2026-12-16T18:00:00.000Z',
    next_followup_at: null,
    created_at: 'REQUEST_TIME',
    updated_at: 'REQUEST_TIME',
  };

  const assertPayloadMatchesRuleKeys = (
    name: string,
    payload: Record<string, unknown>,
    hasAll: string[],
    hasOnly: string[]
  ) => {
    for (const requiredKey of hasAll) {
      assert.ok(requiredKey in payload, `Missing required ${name} key: ${requiredKey}`);
    }
    for (const presentKey of Object.keys(payload)) {
      assert.ok(hasOnly.includes(presentKey), `Unexpected ${name} key rejected by rules: ${presentKey}`);
    }
  };

  assertPayloadMatchesRuleKeys('business', sampleBusinessPayload, businessHasAll, businessHasOnly);
  assertPayloadMatchesRuleKeys('research_job', sampleJobPayload, jobHasAll, jobHasOnly);
  assertPayloadMatchesRuleKeys('research_evidence', sampleEvidencePayload, evidenceHasAll, evidenceHasOnly);
  assertPayloadMatchesRuleKeys('lead', sampleLeadPayload, leadHasAll, leadHasOnly);

  // Simulated authorization check matching isVerifiedUser() && isOrgMember(orgId)
  const memberships = new Map<string, { status: string; role: string }>([
    ['org_member_1_uid_owner', { status: 'active', role: 'owner' }],
    ['org_member_1_uid_coowner', { status: 'active', role: 'owner' }],
    ['org_member_1_uid_revoked', { status: 'revoked', role: 'member' }],
  ]);

  const canCreateDocWithKeys = (
    auth: { uid: string; emailVerified: boolean } | null,
    doc: Record<string, unknown>,
    hasAll: string[],
    hasOnly: string[]
  ) => {
    if (!auth || !auth.emailVerified) return false;
    const keys = Object.keys(doc);
    if (!hasAll.every((k) => keys.includes(k))) return false;
    if (!keys.every((k) => hasOnly.includes(k))) return false;
    const membership = memberships.get(`${String(doc.organisation_id)}_${auth.uid}`);
    return membership?.status === 'active';
  };

  // Authorized owner & co-owner succeed across discovery write collections
  for (const [label, doc, hasAll, hasOnly] of [
    ['business', sampleBusinessPayload, businessHasAll, businessHasOnly],
    ['research_job', sampleJobPayload, jobHasAll, jobHasOnly],
    ['research_evidence', sampleEvidencePayload, evidenceHasAll, evidenceHasOnly],
    ['lead', sampleLeadPayload, leadHasAll, leadHasOnly],
  ] as const) {
    assert.equal(
      canCreateDocWithKeys({ uid: 'uid_owner', emailVerified: true }, doc, hasAll, hasOnly),
      true,
      `Expected owner to write ${label}`
    );
    assert.equal(
      canCreateDocWithKeys({ uid: 'uid_coowner', emailVerified: true }, doc, hasAll, hasOnly),
      true,
      `Expected co-owner to write ${label}`
    );
    assert.equal(
      canCreateDocWithKeys({ uid: 'uid_stranger', emailVerified: true }, doc, hasAll, hasOnly),
      false,
      `Expected stranger to be denied ${label}`
    );
    assert.equal(
      canCreateDocWithKeys({ uid: 'uid_revoked', emailVerified: true }, doc, hasAll, hasOnly),
      false,
      `Expected revoked member to be denied ${label}`
    );
    assert.equal(
      canCreateDocWithKeys({ uid: 'uid_owner', emailVerified: false }, doc, hasAll, hasOnly),
      false,
      `Expected unverified user to be denied ${label}`
    );
    assert.equal(
      canCreateDocWithKeys(null, doc, hasAll, hasOnly),
      false,
      `Expected unauthenticated user to be denied ${label}`
    );
  }
});

test('FirestoreRestClient lead write targets /leads/{leadId} via POST :commit with Bearer token and safe 403 diagnostics, enforcing workspace isolation', async () => {
  const { FirestoreRestClient, FirestoreRestError } = await import('../src/lib/firebase/firestoreRest');
  const { validateLeadCreatePayloadShape } = await import('../src/lib/services/DiscoveryService');

  const fakePayload = Buffer.from(
    JSON.stringify({ sub: 'uid_workspace_a', email_verified: true })
  ).toString('base64url');
  const fakeToken = `header.${fakePayload}.secret_signature_do_not_log`;

  const leadPayload: Record<string, unknown> = {
    organisation_id: 'org_uid_workspace_a',
    campaign_id: 'camp_123',
    business_id: 'biz_123',
    business_name: 'Acme Dental Care',
    category: 'Dental Clinics',
    address: '101 Main St',
    locality: 'Bandra',
    city: 'Mumbai',
    state: 'Maharashtra',
    country: 'India',
    website_url: 'https://acmedental.example.in',
    normalized_domain: 'acmedental.example.in',
    public_phone: '+912212345678',
    normalized_phone: '+912212345678',
    public_email: null,
    source_provider: 'overpass',
    source_record_id: 'node/999001',
    source_url: 'https://www.openstreetmap.org/node/999001',
    source_verified_at: '2026-12-16T23:00:00.000Z',
    latitude: 19.0607,
    longitude: 72.8362,
    verification_status: 'source_listed',
    status: 'new',
    pipeline_stage: 'New',
    notes: '',
    owner_id: null,
    service_interest: '',
    deal_value: null,
    lost_reason: '',
    last_activity_at: '2026-12-16T23:00:00.000Z',
    next_followup_at: null,
  };

  assert.deepEqual(validateLeadCreatePayloadShape(leadPayload), {
    ok: true,
    violations: [],
    missingRequiredKeys: [],
    unexpectedKeys: [],
    invalidFields: [],
  });

  const capturedCalls: Array<{
    url: string;
    method: string;
    authHeader: string | null;
    body: Record<string, unknown>;
  }> = [];

  const originalFetch = globalThis.fetch;
  try {
    globalThis.fetch = (async (input: string | URL | Request, init?: RequestInit) => {
      const headers = new Headers(init?.headers);
      const bodyJson = init?.body ? (JSON.parse(String(init.body)) as Record<string, unknown>) : {};
      capturedCalls.push({
        url: String(input),
        method: (init?.method || 'GET').toUpperCase(),
        authHeader: headers.get('Authorization'),
        body: bodyJson,
      });

      if (capturedCalls.length === 1) {
        return new Response(
          JSON.stringify({ writeResults: [{ updateTime: '2026-12-16T23:00:01.000Z' }] }),
          { status: 200, headers: { 'Content-Type': 'application/json' } }
        );
      }

      return new Response(
        JSON.stringify({
          error: {
            code: 403,
            message: 'Missing or insufficient permissions.',
            status: 'PERMISSION_DENIED',
          },
        }),
        { status: 403, headers: { 'Content-Type': 'application/json' } }
      );
    }) as typeof fetch;

    const client = new FirestoreRestClient(fakeToken);
    const created = await client.createDoc('leads', leadPayload, { id: 'lead_test_001' });
    assert.equal(created.id, 'lead_test_001');

    assert.equal(capturedCalls.length, 1);
    const okCall = capturedCalls[0];
    assert.equal(okCall.method, 'POST');
    assert.equal(
      okCall.url,
      `https://firestore.googleapis.com/v1/projects/${client.projectId}/databases/${client.databaseId}/documents:commit`
    );
    assert.equal(okCall.authHeader, `Bearer ${fakeToken}`);
    const writes = okCall.body.writes as Array<Record<string, unknown>>;
    const updateObj = writes[0].update as { name: string; fields: Record<string, unknown> };
    assert.equal(
      updateObj.name,
      `projects/${client.projectId}/databases/${client.databaseId}/documents/leads/lead_test_001`
    );
    assert.deepEqual(writes[0].currentDocument, { exists: false });

    // Simulate 403 response and verify safe diagnostic capture without credential leakage
    await assert.rejects(
      () => client.createDoc('leads', leadPayload, { id: 'lead_test_002' }),
      (err: unknown) => {
        assert.ok(err instanceof FirestoreRestError);
        assert.equal(err.status, 403);
        assert.equal(err.firestoreDebug.httpMethod, 'POST');
        assert.equal(err.firestoreDebug.databaseId, client.databaseId);
        assert.equal(
          err.firestoreDebug.documentPath,
          `projects/${client.projectId}/databases/${client.databaseId}/documents/leads/lead_test_002`
        );
        assert.equal(err.firestoreDebug.hasBearerToken, true);
        assert.equal(err.firestoreDebug.tokenUid, 'uid_workspace_a');
        assert.equal(err.firestoreDebug.tokenEmailVerified, true);
        assert.equal(err.firestoreDebug.firestoreStatus, 'PERMISSION_DENIED');
        assert.doesNotMatch(JSON.stringify(err.firestoreDebug), /secret_signature_do_not_log/);
        assert.doesNotMatch(err.message, /secret_signature_do_not_log/);
        return true;
      }
    );
  } finally {
    globalThis.fetch = originalFetch;
  }

  // Cross-workspace isolation verification against firestore.rules membership logic
  const memberships = new Map<string, string>([
    ['org_uid_workspace_a_uid_workspace_a', 'active'],
    ['org_uid_workspace_b_uid_workspace_b', 'active'],
  ]);
  const campaigns = new Map<string, { organisation_id: string }>([
    ['camp_123', { organisation_id: 'org_uid_workspace_a' }],
  ]);
  const canLeadWriteOrRead = (
    uid: string,
    targetOrgId: string,
    campaignId: string
  ) =>
    memberships.get(`${targetOrgId}_${uid}`) === 'active' &&
    campaigns.get(campaignId)?.organisation_id === targetOrgId;

  assert.equal(canLeadWriteOrRead('uid_workspace_a', 'org_uid_workspace_a', 'camp_123'), true);
  assert.equal(canLeadWriteOrRead('uid_workspace_b', 'org_uid_workspace_a', 'camp_123'), false);
});

test('DiscoveryService lead documents:commit payload satisfies every isValidLead predicate (nulls, empty strings, provenance) and denies foreign orgs', async () => {
  const { FirestoreRestClient } = await import('../src/lib/firebase/firestoreRest');
  const { validateLeadCreatePayloadShape } = await import('../src/lib/services/DiscoveryService');
  const rules = fs.readFileSync(rulesPath, 'utf8');

  // Verify no American spelling mismatch exists in firestore.rules
  assert.equal(rules.includes('organization_id'), false, 'firestore.rules must use organisation_id consistently');

  // Parse exact hasAll and hasOnly lists directly from local firestore.rules
  const hasAllMatch = rules.match(/function isValidLead\(data\)\s*\{\s*return data\.keys\(\)\.hasAll\(\[([^\]]+)\]\)/);
  const hasOnlyMatch = rules.match(/function isValidLead\(data\)[\s\S]*?data\.keys\(\)\.hasOnly\(\[([^\]]+)\]\)/);
  assert.ok(hasAllMatch?.[1] && hasOnlyMatch?.[1]);

  const parseKeys = (raw: string) =>
    raw
      .split(',')
      .map((s) => s.trim().replace(/^'|'$/g, ''))
      .filter(Boolean);

  const hasAllKeys = parseKeys(hasAllMatch[1]);
  const hasOnlyKeys = parseKeys(hasOnlyMatch[1]);

  const actorUid = 'zyTP307KYPddOgpQligZ3kDK3CF2';
  const orgId = `org_${actorUid}`;
  const foreignUid = 'foreignUserUid999';
  const foreignOrgId = `org_${foreignUid}`;
  const leadId = '343a1e20-b08a-4ec5-af0c-3c4e1b313533';
  const campaignId = 'camp-mumbai-001';

  const leadPayload: Record<string, unknown> = {
    organisation_id: orgId,
    campaign_id: campaignId,
    business_id: 'biz-mumbai-001',
    business_name: "Shroff's Dental Clinic",
    category: 'Dental Clinics',
    address: '',
    locality: '',
    city: '',
    state: '',
    country: '',
    website_url: null,
    normalized_domain: null,
    public_phone: null,
    normalized_phone: null,
    public_email: null,
    source_provider: 'overpass',
    source_record_id: 'node/3192928531',
    source_url: 'https://www.openstreetmap.org/node/3192928531',
    source_verified_at: '2026-12-16T23:00:00.000Z',
    latitude: 19.1241574,
    longitude: 72.8257719,
    verification_status: 'source_listed',
    status: 'new',
    pipeline_stage: 'New',
    notes: '',
    owner_id: null,
    service_interest: '',
    deal_value: null,
    lost_reason: '',
    last_activity_at: '2026-12-16T23:00:00.000Z',
    next_followup_at: null,
  };

  assert.deepEqual(validateLeadCreatePayloadShape(leadPayload), {
    ok: true,
    violations: [],
    missingRequiredKeys: [],
    unexpectedKeys: [],
    invalidFields: [],
  });

  const client = new FirestoreRestClient('fake.jwt.token');
  const built = client.buildCreateCommitWrite('leads', leadPayload, { id: leadId });
  const write = built.write as {
    update: { name: string; fields: Record<string, Record<string, unknown>> };
    currentDocument: { exists: boolean };
    updateTransforms: Array<{ fieldPath: string; setToServerValue: string }>;
  };

  assert.equal(
    write.update.name,
    `projects/${client.projectId}/databases/${client.databaseId}/documents/leads/${leadId}`
  );
  assert.deepEqual(write.currentDocument, { exists: false });
  assert.deepEqual(write.updateTransforms, [
    { fieldPath: 'created_at', setToServerValue: 'REQUEST_TIME' },
    { fieldPath: 'updated_at', setToServerValue: 'REQUEST_TIME' },
  ]);
  assert.deepEqual(write.update.fields.owner_id, { nullValue: null });
  assert.deepEqual(write.update.fields.website_url, { nullValue: null });
  assert.deepEqual(write.update.fields.public_email, { nullValue: null });
  assert.deepEqual(write.update.fields.deal_value, { nullValue: null });
  assert.deepEqual(write.update.fields.next_followup_at, { nullValue: null });
  assert.deepEqual(write.update.fields.notes, { stringValue: '' });
  assert.deepEqual(write.update.fields.source_provider, { stringValue: 'overpass' });
  assert.deepEqual(write.update.fields.latitude, { doubleValue: 19.1241574 });

  // Simulate Firestore rule engine evaluating update.fields + REQUEST_TIME transforms
  const requestTimeSentinel = Symbol('request.time');
  const requestResourceData: Record<string, unknown> = {
    ...built.cleanData,
    created_at: requestTimeSentinel,
    updated_at: requestTimeSentinel,
  };

  const memberships = new Map<string, { status: string; role: string }>([
    [`${orgId}_${actorUid}`, { status: 'active', role: 'owner' }],
    [`${foreignOrgId}_${foreignUid}`, { status: 'active', role: 'owner' }],
  ]);
  const campaigns = new Map<string, { organisation_id: string }>([
    [campaignId, { organisation_id: orgId }],
  ]);

  const isValidId = (id: unknown) =>
    typeof id === 'string' && id.length >= 1 && id.length <= 160 && /^[a-zA-Z0-9_\-]+$/.test(id);
  const isOptStr = (data: Record<string, unknown>, key: string, maxLen: number) =>
    !(key in data) || data[key] === null || (typeof data[key] === 'string' && data[key].length <= maxLen);
  const isOptNum = (data: Record<string, unknown>, key: string, minVal: number, maxVal: number) =>
    !(key in data) ||
    data[key] === null ||
    (typeof data[key] === 'number' && Number.isFinite(data[key]) && data[key] >= minVal && data[key] <= maxVal);

  const evalIsValidLead = (data: Record<string, unknown>): boolean => {
    const keys = Object.keys(data);
    return (
      hasAllKeys.every((k) => keys.includes(k)) &&
      keys.every((k) => hasOnlyKeys.includes(k)) &&
      isValidId(data.id) &&
      isValidId(data.organisation_id) &&
      isValidId(data.campaign_id) &&
      isOptStr(data, 'business_id', 128) &&
      typeof data.business_name === 'string' &&
      data.business_name.length >= 1 &&
      data.business_name.length <= 200 &&
      typeof data.category === 'string' &&
      data.category.length >= 1 &&
      data.category.length <= 120 &&
      isOptStr(data, 'address', 300) &&
      isOptStr(data, 'locality', 120) &&
      isOptStr(data, 'city', 120) &&
      isOptStr(data, 'state', 120) &&
      isOptStr(data, 'country', 100) &&
      isOptStr(data, 'website_url', 500) &&
      isOptStr(data, 'normalized_domain', 255) &&
      isOptStr(data, 'public_phone', 60) &&
      isOptStr(data, 'normalized_phone', 60) &&
      isOptStr(data, 'public_email', 160) &&
      isOptStr(data, 'source_provider', 80) &&
      isOptStr(data, 'source_record_id', 200) &&
      isOptStr(data, 'source_url', 500) &&
      isOptStr(data, 'source_verified_at', 64) &&
      isOptNum(data, 'latitude', -90, 90) &&
      isOptNum(data, 'longitude', -180, 180) &&
      (!('verification_status' in data) ||
        data.verification_status === null ||
        ['source_listed', 'website_verified', 'contact_verified', 'insufficient_evidence'].includes(
          String(data.verification_status)
        )) &&
      ['new', 'reviewed', 'skipped'].includes(String(data.status)) &&
      [
        'New',
        'Researched',
        'Qualified',
        'Pitch Ready',
        'Contacted Manually',
        'Responded',
        'Interested',
        'Not Interested',
        'Meeting Scheduled',
        'Proposal Shared',
        'Won',
        'Lost',
      ].includes(String(data.pipeline_stage)) &&
      isOptStr(data, 'notes', 5000) &&
      isOptStr(data, 'owner_id', 128) &&
      isOptStr(data, 'service_interest', 200) &&
      isOptNum(data, 'deal_value', 0, 1_000_000_000) &&
      isOptStr(data, 'lost_reason', 500) &&
      isOptStr(data, 'last_activity_at', 64) &&
      isOptStr(data, 'next_followup_at', 64) &&
      data.created_at === requestTimeSentinel &&
      data.updated_at === requestTimeSentinel
    );
  };

  const evalCreateLeadRule = (
    auth: { uid: string; emailVerified: boolean } | null,
    docId: string,
    incomingData: Record<string, unknown>
  ): boolean => {
    if (!auth || !auth.emailVerified) return false;
    if (!isValidId(docId)) return false;
    if (!evalIsValidLead(incomingData)) return false;
    if (incomingData.id !== docId) return false;
    if (incomingData.created_at !== requestTimeSentinel || incomingData.updated_at !== requestTimeSentinel) {
      return false;
    }
    const orgMemberOk =
      isValidId(incomingData.organisation_id) &&
      memberships.get(`${String(incomingData.organisation_id)}_${auth.uid}`)?.status === 'active';
    const campaignOk =
      isValidId(incomingData.campaign_id) &&
      campaigns.get(String(incomingData.campaign_id))?.organisation_id === incomingData.organisation_id;
    return orgMemberOk && campaignOk;
  };

  const evalReadOrDeleteLeadRule = (
    auth: { uid: string } | null,
    existingLeadOrgId: string
  ): boolean => {
    if (!auth) return false;
    return memberships.get(`${existingLeadOrgId}_${auth.uid}`)?.status === 'active';
  };

  // 1. Authenticated verified member of org_zyTP307KYPddOgpQligZ3kDK3CF2 succeeds
  assert.equal(
    evalCreateLeadRule({ uid: actorUid, emailVerified: true }, leadId, requestResourceData),
    true
  );
  assert.equal(evalReadOrDeleteLeadRule({ uid: actorUid }, orgId), true);

  // 2. Foreign workspace user cannot create a lead in actor's org OR access it
  assert.equal(
    evalCreateLeadRule({ uid: foreignUid, emailVerified: true }, leadId, requestResourceData),
    false
  );
  assert.equal(evalReadOrDeleteLeadRule({ uid: foreignUid }, orgId), false);

  // 3. Foreign workspace user cannot attach actor's campaign_id to their own org
  assert.equal(
    evalCreateLeadRule(
      { uid: foreignUid, emailVerified: true },
      leadId,
      { ...requestResourceData, organisation_id: foreignOrgId }
    ),
    false
  );

  // 4. Out-of-range provenance coordinates or unknown extra field is rejected
  assert.equal(
    evalCreateLeadRule(
      { uid: actorUid, emailVerified: true },
      leadId,
      { ...requestResourceData, latitude: 120 }
    ),
    false
  );
  assert.equal(
    evalCreateLeadRule(
      { uid: actorUid, emailVerified: true },
      leadId,
      { ...requestResourceData, unexpected_field: 'x' }
    ),
    false
  );
});

test('Central lead builder normalizes all lead sources consistently and 403 diagnostics capture required fields without leaking tokens', async () => {
  const {
    buildCanonicalBusinessCreatePayload,
    buildCanonicalLeadCreatePayload,
    validateLeadCreatePayloadShape,
  } = await import('../src/lib/validation/leadPayload');
  const { collectAndLogLeadWrite403Diagnostic } = await import(
    '../src/lib/services/LeadPersistenceDiagnostics'
  );
  const { FirestoreRestClient, FirestoreRestError } = await import(
    '../src/lib/firebase/firestoreRest'
  );

  const bizPayload = buildCanonicalBusinessCreatePayload({
    organisationId: 'org_uid_1',
    campaignId: 'camp_1',
    businessName: '  Bright Dental Clinic  ',
    category: '  ',
    websiteUrl: 'http://www.BrightDental.in/?utm_source=osm',
    publicPhone: '+91 22 4000 1234',
    sourceName: 'OpenStreetMap (Overpass)',
    evidenceType: 'osm_directory_listing',
  });
  assert.equal(bizPayload.business_name, 'Bright Dental Clinic');
  assert.equal(bizPayload.category, 'General Business');
  assert.equal(bizPayload.normalized_domain, 'brightdental.in');

  const leadPayload = buildCanonicalLeadCreatePayload({
    organisationId: 'org_uid_1',
    campaignId: 'camp_1',
    businessId: 'biz_1',
    businessName: '  Bright Dental Clinic  ',
    category: 'Dental Clinics',
    websiteUrl: 'https://www.brightdental.in/?fbclid=999',
    latitude: 999, // out of bounds -> sanitized to null
    longitude: Number.NaN, // non-finite -> sanitized to null
    websiteConfidence: 88,
    websiteDiscoverySource: 'osm_tag',
    verificationStatus: 'website_verified',
  });
  assert.equal(leadPayload.latitude, null);
  assert.equal(leadPayload.longitude, null);
  assert.equal(leadPayload.normalized_domain, 'brightdental.in');
  assert.equal('created_at' in leadPayload, false);
  assert.equal('updated_at' in leadPayload, false);

  const check = validateLeadCreatePayloadShape(leadPayload);
  assert.equal(check.ok, true);

  const jwtPayload = Buffer.from(
    JSON.stringify({ sub: 'uid_1', email_verified: true })
  ).toString('base64url');
  const secretToken = `hdr.${jwtPayload}.SUPER_SECRET_TOKEN_SIG`;
  const client = new FirestoreRestClient(secretToken);

  const mockDb = {
    projectId: client.projectId,
    databaseId: client.databaseId,
    getAuthDiagnostics: () => client.getAuthDiagnostics(),
    getDatabaseInfo: () => client.getDatabaseInfo(),
    async getDoc(coll: string, id: string) {
      if (coll === 'memberships') {
        return { id, status: 'active', role: 'owner' };
      }
      if (coll === 'campaigns') {
        return { id, organisation_id: 'org_uid_1' };
      }
      return null;
    },
  } as unknown as InstanceType<typeof FirestoreRestClient>;

  const logs: string[] = [];
  const origErr = console.error;
  console.error = (...args: unknown[]) => {
    logs.push(args.map((a) => (typeof a === 'string' ? a : JSON.stringify(a))).join(' '));
  };
  try {
    const err = new FirestoreRestError(
      'Firestore REST error (403): Missing or insufficient permissions.',
      403,
      {
        httpMethod: 'POST',
        endpointUrl: 'https://firestore.googleapis.com/v1/...:commit',
        projectId: 'ambient-gift-p07pf',
        databaseId: 'ai-studio-73acd9bf-2eba-4034-8790-49c24d7f555d',
        collection: 'leads',
        documentPath:
          'projects/ambient-gift-p07pf/databases/ai-studio-73acd9bf-2eba-4034-8790-49c24d7f555d/documents/leads/lead_1',
        hasBearerToken: true,
        tokenUid: 'uid_1',
        tokenEmailVerified: true,
        firestoreStatus: 'PERMISSION_DENIED',
        firestoreCode: 403,
        firestoreMessage: 'Missing or insufficient permissions.',
      },
      'create'
    );

    const diag = await collectAndLogLeadWrite403Diagnostic({
      db: mockDb,
      err,
      collection: 'leads',
      persistenceStage: 'leads_create',
      organisationId: 'org_uid_1',
      campaignId: 'camp_1',
      actorUid: 'uid_1',
      docId: 'lead_1',
      leadPayload: { ...leadPayload, extra_unexpected: true },
    });

    assert.equal(diag.collection, 'leads');
    assert.equal(diag.docId, 'lead_1');
    assert.equal(diag.organisationId, 'org_uid_1');
    assert.equal(diag.campaignId, 'camp_1');
    assert.equal(diag.authenticatedUid, 'uid_1');
    assert.equal(diag.tokenVerificationStatus.tokenEmailVerified, true);
    assert.equal(diag.databaseId, 'ai-studio-73acd9bf-2eba-4034-8790-49c24d7f555d');
    assert.deepEqual(diag.unexpectedFields, ['extra_unexpected']);
    assert.equal(diag.membershipLookup.exists, true);
    assert.equal(diag.membershipLookup.status, 'active');
    assert.equal(diag.campaignOwnership.matchesOrganisation, true);
    assert.equal(diag.persistenceStage, 'leads_create');
    assert.equal(logs.some((l) => l.includes('SUPER_SECRET_TOKEN_SIG')), false);
  } finally {
    console.error = origErr;
  }
});


