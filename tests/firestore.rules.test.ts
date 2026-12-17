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
  assert.match(rules, /'source_provider', 'source_record_id', 'source_url', 'source_verified_at', 'latitude', 'longitude', 'verification_status'/);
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
    verification_status: 'source_listed',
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
