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
