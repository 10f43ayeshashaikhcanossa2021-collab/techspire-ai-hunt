import assert from 'node:assert/strict';
import test from 'node:test';
import type { DecodedIdToken } from 'firebase-admin/auth';
import { GET as getCampaigns, POST as postCampaign } from '../src/app/api/campaigns/route';
import { GET as getDashboardStats } from '../src/app/api/dashboard/stats/route';
import { GET as getDiscoveryJobs } from '../src/app/api/discovery/jobs/route';
import {
  getFirebaseAdminCredentialStatus,
  parseServiceAccountKey,
  verifyFirebaseIdToken,
} from '../src/lib/firebase/admin';
import { FirestoreRestClient, type CommitWriteOp } from '../src/lib/firebase/firestoreRest';
import {
  getServerAuthContext,
  isFirebaseServerConfigured,
  resolveWithRestClient,
  type ServerAuthDeps,
} from '../src/lib/firebase/server';
import { acceptWorkspaceInvite } from '../src/lib/services/WorkspaceInviteService';
import { DashboardService } from '../src/lib/services/DashboardService';
import { campaignCreateSchema } from '../src/lib/validation/schemas';
import type { WorkspaceInvite } from '../src/types/domain';

interface InMemoryStoreOptions {
  enforceCircularGetOnEmpty?: boolean;
  simulateConcurrent409OnFirstBatch?: boolean;
}

function createInMemoryFirestore(options: InMemoryStoreOptions = {}) {
  const docs = new Map<string, Record<string, unknown>>();
  const key = (col: string, id: string) => `${col}/${id}`;
  let batchCommitCount = 0;

  function applyBatchOps(ops: CommitWriteOp[]) {
    for (const op of ops) {
      const k = key(op.collection, op.id);
      if (op.mode === 'create' && docs.has(k)) {
        const err = new Error(`Document already exists: ${k}`) as Error & { status?: number };
        err.status = 409;
        throw err;
      }
      docs.set(k, {
        ...op.data,
        id: op.id,
        ...(op.hasCreatedAt ? { created_at: new Date().toISOString() } : {}),
        ...(op.hasUpdatedAt ? { updated_at: new Date().toISOString() } : {}),
      });
    }
  }

  return {
    docs,
    get batchCommitCount() {
      return batchCommitCount;
    },
    seed(collection: string, id: string, data: Record<string, unknown>) {
      docs.set(key(collection, id), { id, ...data });
    },
    makeRestClient(uid: string) {
      return {
        async getDoc<T = Record<string, unknown>>(collectionName: string, docId: string) {
          const found = docs.get(key(collectionName, docId));
          if (options.enforceCircularGetOnEmpty && !found) {
            if (collectionName === 'organisations' || collectionName === 'memberships') {
              const err = new Error('Missing or insufficient permissions.') as Error & {
                status?: number;
              };
              err.status = 403;
              throw err;
            }
          }
          // Enforce org isolation on existing docs
          if (found && collectionName === 'organisations') {
            const mem = docs.get(key('memberships', `${docId}_${uid}`));
            if (!mem && found.owner_id !== uid) {
              const err = new Error('Missing or insufficient permissions.') as Error & {
                status?: number;
              };
              err.status = 403;
              throw err;
            }
          }
          return (found ? (structuredClone(found) as T & { id: string }) : null);
        },
        async batchCommit(ops: CommitWriteOp[]) {
          batchCommitCount++;
          if (options.simulateConcurrent409OnFirstBatch && batchCommitCount === 1) {
            applyBatchOps(ops);
            const err = new Error('Requested entity already exists') as Error & { status?: number };
            err.status = 409;
            throw err;
          }
          applyBatchOps(ops);
        },
        async listByOrg<T = Record<string, unknown>>(collectionName: string, organisationId: string) {
          const out: Array<T & { id: string }> = [];
          for (const [k, v] of docs.entries()) {
            if (k.startsWith(`${collectionName}/`) && v.organisation_id === organisationId) {
              out.push(structuredClone(v) as T & { id: string });
            }
          }
          return out;
        },
        async listByField<T = Record<string, unknown>>(
          collectionName: string,
          fieldPath: string,
          fieldValue: string
        ) {
          const out: Array<T & { id: string }> = [];
          for (const [k, v] of docs.entries()) {
            if (k.startsWith(`${collectionName}/`) && v[fieldPath] === fieldValue) {
              out.push(structuredClone(v) as T & { id: string });
            }
          }
          return out;
        },
        async createDoc<T = Record<string, unknown>>(
          collectionName: string,
          data: Record<string, unknown>
        ) {
          const id = (data.id as string) || crypto.randomUUID();
          const record = {
            ...data,
            id,
            created_at: new Date().toISOString(),
            updated_at: new Date().toISOString(),
          };
          docs.set(key(collectionName, id), record);
          return structuredClone(record) as unknown as T & { id: string };
        },
      };
    },
    makeAdminDb() {
      const store = {
        collection(colName: string) {
          return {
            doc(docId: string) {
              return { _col: colName, _id: docId };
            },
          };
        },
        async runTransaction<R>(
          fn: (tx: {
            get: (ref: { _col: string; _id: string }) => Promise<{
              exists: boolean;
              data: () => Record<string, unknown> | undefined;
            }>;
            create: (ref: { _col: string; _id: string }, data: Record<string, unknown>) => void;
          }) => Promise<R>
        ): Promise<R> {
          const pendingWrites: Array<{ k: string; data: Record<string, unknown> }> = [];
          const tx = {
            async get(ref: { _col: string; _id: string }) {
              const found = docs.get(key(ref._col, ref._id));
              return {
                exists: Boolean(found),
                data: () => (found ? structuredClone(found) : undefined),
              };
            },
            create(ref: { _col: string; _id: string }, data: Record<string, unknown>) {
              pendingWrites.push({
                k: key(ref._col, ref._id),
                data: {
                  ...data,
                  created_at: new Date().toISOString(),
                  updated_at: new Date().toISOString(),
                },
              });
            },
          };
          const result = await fn(tx);
          for (const w of pendingWrites) {
            if (!docs.has(w.k)) {
              docs.set(w.k, w.data);
            }
          }
          if (pendingWrites.length > 0) batchCommitCount++;
          return result;
        },
      };
      return store;
    },
  };
}

function fakeToken(uid: string, email: string, verified = true): DecodedIdToken {
  return {
    uid,
    email,
    email_verified: verified,
    name: uid === 'user_alpha_1' ? 'Ayesha Founder' : 'Second User',
    aud: 'ambient-gift-p07pf',
    auth_time: 0,
    exp: 9999999999,
    firebase: { identities: {}, sign_in_provider: 'google.com' },
    iat: 0,
    iss: 'https://securetoken.google.com/ambient-gift-p07pf',
    sub: uid,
  };
}

test('parseServiceAccountKey parses JSON, escaped newlines, base64, and rejects mismatched project_id', () => {
  assert.equal(parseServiceAccountKey(undefined).configured, false);
  assert.equal(parseServiceAccountKey('{bad json').valid, false);

  const validJson = JSON.stringify({
    project_id: 'ambient-gift-p07pf',
    client_email: 'firebase-adminsdk@ambient-gift-p07pf.iam.gserviceaccount.com',
    private_key: '-----BEGIN PRIVATE KEY-----\\nABC\\n-----END PRIVATE KEY-----\\n',
  });
  const parsed = parseServiceAccountKey(validJson);
  assert.equal(parsed.configured, true);
  assert.equal(parsed.valid, true);
  assert.ok(parsed.serviceAccount?.private_key?.includes('\nABC\n'));

  const base64Parsed = parseServiceAccountKey(Buffer.from(validJson, 'utf8').toString('base64'));
  assert.equal(base64Parsed.valid, true);

  const wrongProject = parseServiceAccountKey(
    JSON.stringify({
      project_id: 'other-project',
      client_email: 'a@b.com',
      private_key: 'key',
    })
  );
  assert.equal(wrongProject.valid, false);
});

test('first-time Google user creates workspace & membership cleanly even against strict non-existent org rules, and returning user reuses without duplicate writes', async () => {
  const store = createInMemoryFirestore({ enforceCircularGetOnEmpty: true });
  const restClient = store.makeRestClient('user_alpha_1');

  // First-time bootstrap
  const first = await resolveWithRestClient(
    restClient,
    'user_alpha_1',
    'ayesha@techspire.io',
    'Ayesha Founder'
  );
  assert.equal(first.organisationId, 'org_user_alpha_1');
  assert.equal(first.role, 'owner');
  assert.equal(store.batchCommitCount, 1);

  assert.ok(store.docs.get('organisations/org_user_alpha_1'));
  assert.equal(store.docs.get('memberships/org_user_alpha_1_user_alpha_1')?.status, 'active');
  assert.equal(store.docs.get('profiles/user_alpha_1')?.organisation_id, 'org_user_alpha_1');
  assert.equal(store.docs.get('users/user_alpha_1')?.organisation_id, 'org_user_alpha_1');

  // Returning user (page refresh / repeat request) performs 0 commits
  const second = await resolveWithRestClient(
    restClient,
    'user_alpha_1',
    'ayesha@techspire.io',
    'Ayesha Founder'
  );
  assert.equal(second.organisationId, 'org_user_alpha_1');
  assert.equal(store.batchCommitCount, 1);
});

test('simultaneous first-time requests handle 409 conflicts safely without creating duplicate workspaces', async () => {
  const store = createInMemoryFirestore({ simulateConcurrent409OnFirstBatch: true });
  const restClient = store.makeRestClient('user_race_1');

  const [a, b, c] = await Promise.all([
    resolveWithRestClient(restClient, 'user_race_1', 'race@techspire.io', 'Race User'),
    resolveWithRestClient(restClient, 'user_race_1', 'race@techspire.io', 'Race User'),
    resolveWithRestClient(restClient, 'user_race_1', 'race@techspire.io', 'Race User'),
  ]);

  assert.equal(a.organisationId, 'org_user_race_1');
  assert.equal(b.organisationId, 'org_user_race_1');
  assert.equal(c.organisationId, 'org_user_race_1');

  const orgDocs = Array.from(store.docs.keys()).filter((k) => k.startsWith('organisations/'));
  assert.deepEqual(orgDocs, ['organisations/org_user_race_1']);
});

test('Admin SDK workspace bootstrap succeeds, isolates second user, and blocks invalid/inactive foreign memberships', async () => {
  const store = createInMemoryFirestore();
  const makeDeps = (uid: string, email: string, verified = true): ServerAuthDeps => ({
    isConfigured: () => true,
    verifyToken: async (tok) => {
      if (tok === 'expired') throw new Error('Token expired');
      return fakeToken(uid, email, verified);
    },
    getAdminDb: () => store.makeAdminDb() as never,
    createRestClient: () => store.makeRestClient(uid) as unknown as FirestoreRestClient,
  });

  // 1. Unauthenticated rejected
  const unauth = await getServerAuthContext(
    new Request('http://localhost/api/dashboard/stats'),
    makeDeps('user_alpha_1', 'a@test.com')
  );
  assert.equal(unauth.ok, false);
  if (!unauth.ok) assert.equal(unauth.status, 401);

  // 2. Expired token rejected
  const expired = await getServerAuthContext(
    new Request('http://localhost/api/dashboard/stats', {
      headers: { Authorization: 'Bearer expired' },
    }),
    makeDeps('user_alpha_1', 'a@test.com')
  );
  assert.equal(expired.ok, false);
  if (!expired.ok) assert.equal(expired.status, 401);

  // 3. Unverified email rejected
  const unverified = await getServerAuthContext(
    new Request('http://localhost/api/dashboard/stats', {
      headers: { Authorization: 'Bearer valid' },
    }),
    makeDeps('user_alpha_1', 'a@test.com', false)
  );
  assert.equal(unverified.ok, false);
  if (!unverified.ok) assert.equal(unverified.status, 403);

  // 4. First user bootstraps via Admin transaction
  const auth1 = await getServerAuthContext(
    new Request('http://localhost/api/dashboard/stats', {
      headers: { Authorization: 'Bearer tok-1' },
    }),
    makeDeps('user_alpha_1', 'a@test.com')
  );
  assert.equal(auth1.ok, true);
  if (!auth1.ok) return;
  assert.equal(auth1.context.organisationId, 'org_user_alpha_1');

  // 5. Second user gets completely isolated org & never sees user 1's org
  const auth2 = await getServerAuthContext(
    new Request('http://localhost/api/campaigns', {
      headers: { Authorization: 'Bearer tok-2' },
    }),
    makeDeps('user_beta_2', 'b@test.com')
  );
  assert.equal(auth2.ok, true);
  if (!auth2.ok) return;
  assert.equal(auth2.context.organisationId, 'org_user_beta_2');

  // 6. Attempted cross-org spoof in profile without membership is rejected 403
  store.seed('profiles', 'intruder_uid', {
    uid: 'intruder_uid',
    organisation_id: 'org_user_alpha_1',
    display_name: 'Intruder',
    role: 'owner',
  });
  const intruder = await getServerAuthContext(
    new Request('http://localhost/api/campaigns', {
      headers: { Authorization: 'Bearer tok-intruder' },
    }),
    makeDeps('intruder_uid', 'evil@test.com')
  );
  assert.equal(intruder.ok, false);
  if (!intruder.ok) {
    assert.equal(intruder.status, 403);
    assert.equal(intruder.code, 'MEMBERSHIP_MISSING');
  }
});

test('dashboard/stats, campaigns GET/POST, and discovery/jobs enforce auth and isolate org data end-to-end', async () => {
  // Verify live route handlers reject unauthenticated calls cleanly with 401 JSON
  for (const handler of [getDashboardStats, getCampaigns, getDiscoveryJobs]) {
    const res = await handler(new Request('http://localhost/api/test'));
    assert.equal(res.status, 401);
  }
  const unauthPost = await postCampaign(
    new Request('http://localhost/api/campaigns', {
      method: 'POST',
      headers: { 'Content-Type': 'application/json' },
      body: JSON.stringify({ name: 'Test' }),
    })
  );
  assert.equal(unauthPost.status, 401);

  // Verify full workspace flow with two isolated users after bootstrap
  const store = createInMemoryFirestore({ enforceCircularGetOnEmpty: true });
  const makeDeps = (uid: string, email: string): ServerAuthDeps => ({
    isConfigured: () => true,
    verifyToken: async () => fakeToken(uid, email, true),
    getAdminDb: () => null,
    createRestClient: () => store.makeRestClient(uid) as unknown as FirestoreRestClient,
  });

  const user1Ctx = await getServerAuthContext(
    new Request('http://localhost/api/dashboard/stats', {
      headers: { Authorization: 'Bearer user1-token' },
    }),
    makeDeps('user_alpha_1', 'user1@techspire.io')
  );
  assert.equal(user1Ctx.ok, true);
  if (!user1Ctx.ok) return;

  const user2Ctx = await getServerAuthContext(
    new Request('http://localhost/api/dashboard/stats', {
      headers: { Authorization: 'Bearer user2-token' },
    }),
    makeDeps('user_beta_2', 'user2@techspire.io')
  );
  assert.equal(user2Ctx.ok, true);
  if (!user2Ctx.ok) return;

  const parsedCampaign = campaignCreateSchema.parse({
    name: 'Dental Clinics Outreach',
    location: 'Austin, TX',
    category: 'Dental Clinic',
    services: ['AI Chatbot'],
  });
  await user1Ctx.context.db.createDoc('campaigns', {
    ...parsedCampaign,
    organisation_id: user1Ctx.context.organisationId,
    created_by: user1Ctx.context.user.id,
  });
  await user1Ctx.context.db.createDoc('research_jobs', {
    organisation_id: user1Ctx.context.organisationId,
    campaign_id: 'camp-1',
    status: 'completed',
    created_by: user1Ctx.context.user.id,
  });

  const user1Metrics = await new DashboardService(user1Ctx.context.db).getMetrics(
    user1Ctx.context.organisationId
  );
  const user2Metrics = await new DashboardService(user2Ctx.context.db).getMetrics(
    user2Ctx.context.organisationId
  );
  assert.equal(user1Metrics.total_campaigns, 1);
  assert.equal(user2Metrics.total_campaigns, 0);

  const user1Campaigns = await user1Ctx.context.db.listByOrg(
    'campaigns',
    user1Ctx.context.organisationId
  );
  const user2Campaigns = await user2Ctx.context.db.listByOrg(
    'campaigns',
    user2Ctx.context.organisationId
  );
  const user1Jobs = await user1Ctx.context.db.listByOrg(
    'research_jobs',
    user1Ctx.context.organisationId
  );
  const user2Jobs = await user2Ctx.context.db.listByOrg(
    'research_jobs',
    user2Ctx.context.organisationId
  );
  assert.equal(user1Campaigns.length, 1);
  assert.equal(user2Campaigns.length, 0);
  assert.equal(user1Jobs.length, 1);
  assert.equal(user2Jobs.length, 0);
});

test('application startup and existing custom/invited workspaces work without FIREBASE_SERVICE_ACCOUNT_KEY', async () => {
  const prevKey = process.env.FIREBASE_SERVICE_ACCOUNT_KEY;
  delete process.env.FIREBASE_SERVICE_ACCOUNT_KEY;
  try {
    assert.equal(isFirebaseServerConfigured(), true);
    const credStatus = getFirebaseAdminCredentialStatus();
    assert.equal(credStatus.configured, false);
    assert.equal(credStatus.valid, false);
  } finally {
    if (prevKey !== undefined) {
      process.env.FIREBASE_SERVICE_ACCOUNT_KEY = prevKey;
    }
  }

  const store = createInMemoryFirestore();
  // Returning user belonging to a non-personal team org (not org_${uid})
  store.seed('organisations', 'org_team_shared_99', {
    id: 'org_team_shared_99',
    name: 'Shared Agency Workspace',
    owner_id: 'owner_uid',
  });
  store.seed('memberships', 'org_team_shared_99_member_uid_1', {
    id: 'org_team_shared_99_member_uid_1',
    organisation_id: 'org_team_shared_99',
    user_id: 'member_uid_1',
    role: 'member',
    status: 'active',
  });
  store.seed('profiles', 'member_uid_1', {
    id: 'member_uid_1',
    uid: 'member_uid_1',
    organisation_id: 'org_team_shared_99',
    display_name: 'Team Member',
    role: 'member',
  });

  const resolvedMember = await getServerAuthContext(
    new Request('http://localhost/api/dashboard/stats', {
      headers: { Authorization: 'Bearer member-token' },
    }),
    {
      isConfigured: () => true,
      verifyToken: async () => fakeToken('member_uid_1', 'member@agency.io', true),
      getAdminDb: () => null,
      createRestClient: () =>
        store.makeRestClient('member_uid_1') as unknown as FirestoreRestClient,
    }
  );
  assert.equal(resolvedMember.ok, true);
  if (resolvedMember.ok) {
    assert.equal(resolvedMember.context.organisationId, 'org_team_shared_99');
    assert.equal(resolvedMember.context.role, 'member');
    assert.equal(store.batchCommitCount, 0);
  }

  // Revoked membership is blocked with 403 MEMBERSHIP_INACTIVE
  store.seed('memberships', 'org_team_shared_99_member_uid_1', {
    id: 'org_team_shared_99_member_uid_1',
    organisation_id: 'org_team_shared_99',
    user_id: 'member_uid_1',
    role: 'member',
    status: 'revoked',
  });
  const revoked = await getServerAuthContext(
    new Request('http://localhost/api/dashboard/stats', {
      headers: { Authorization: 'Bearer member-token' },
    }),
    {
      isConfigured: () => true,
      verifyToken: async () => fakeToken('member_uid_1', 'member@agency.io', true),
      getAdminDb: () => null,
      createRestClient: () =>
        store.makeRestClient('member_uid_1') as unknown as FirestoreRestClient,
    }
  );
  assert.equal(revoked.ok, false);
  if (!revoked.ok) {
    assert.equal(revoked.status, 403);
    assert.equal(revoked.code, 'MEMBERSHIP_INACTIVE');
  }
});

test('co-owner invite lets ayeshalk2025@gmail.com share Vinay workspace as owner on first login or after switching, while blocking strangers', async () => {
  const store = createInMemoryFirestore();
  // Seed Vinay's workspace and a pending co-owner invite for ayeshalk2025@gmail.com
  store.seed('organisations', 'org_vinay_uid', {
    id: 'org_vinay_uid',
    name: 'Vinay & Ayesha Workspace',
    owner_id: 'vinay_uid',
  });
  store.seed('memberships', 'org_vinay_uid_vinay_uid', {
    id: 'org_vinay_uid_vinay_uid',
    organisation_id: 'org_vinay_uid',
    user_id: 'vinay_uid',
    role: 'owner',
    status: 'active',
  });
  store.seed('campaigns', 'camp_shared_1', {
    organisation_id: 'org_vinay_uid',
    name: 'Shared Outbound Campaign',
    status: 'active',
  });
  store.seed('workspace_invites', 'inv_ayesha_1', {
    id: 'inv_ayesha_1',
    organisation_id: 'org_vinay_uid',
    organisation_name: 'Vinay & Ayesha Workspace',
    invited_email: 'ayeshalk2025@gmail.com',
    role: 'owner',
    status: 'pending',
    invited_by: 'vinay_uid',
    created_at: new Date().toISOString(),
    updated_at: new Date().toISOString(),
  });

  // 1. Stranger cannot accept ayeshalk2025@gmail.com invite
  const inviteDoc = store.docs.get('workspace_invites/inv_ayesha_1') as unknown as WorkspaceInvite;
  await assert.rejects(
    () =>
      acceptWorkspaceInvite({
        db: store.makeRestClient('stranger_uid'),
        invite: inviteDoc,
        uid: 'stranger_uid',
        email: 'stranger@evil.com',
        displayName: 'Stranger',
      }),
    /different email/i
  );

  // 2. First login by ayeshalk2025@gmail.com auto-accepts invite and lands in org_vinay_uid as owner
  const ayeshaFirstAuth = await getServerAuthContext(
    new Request('http://localhost/api/campaigns', {
      headers: { Authorization: 'Bearer ayesha-tok' },
    }),
    {
      isConfigured: () => true,
      verifyToken: async () => fakeToken('ayesha_uid', 'ayeshalk2025@gmail.com', true),
      getAdminDb: () => null,
      createRestClient: () =>
        store.makeRestClient('ayesha_uid') as unknown as FirestoreRestClient,
    }
  );
  assert.equal(ayeshaFirstAuth.ok, true);
  if (ayeshaFirstAuth.ok) {
    assert.equal(ayeshaFirstAuth.context.organisationId, 'org_vinay_uid');
    assert.equal(ayeshaFirstAuth.context.role, 'owner');
    const sharedCampaigns = await ayeshaFirstAuth.context.db.listByOrg(
      'campaigns',
      ayeshaFirstAuth.context.organisationId
    );
    assert.equal(sharedCampaigns.length, 1);
  }
  assert.equal(store.docs.get('workspace_invites/inv_ayesha_1')?.status, 'accepted');

  // 3. Existing user switching workspace via acceptWorkspaceInvite updates profile/users/membership atomically
  store.seed('profiles', 'ayesha_uid_2', {
    id: 'ayesha_uid_2',
    uid: 'ayesha_uid_2',
    organisation_id: 'org_ayesha_uid_2',
    display_name: 'Ayesha Two',
    role: 'owner',
  });
  store.seed('users', 'ayesha_uid_2', {
    uid: 'ayesha_uid_2',
    email: 'ayeshalk2025@gmail.com',
    display_name: 'Ayesha Two',
    organisation_id: 'org_ayesha_uid_2',
    role: 'owner',
  });
  store.seed('workspace_invites', 'inv_ayesha_2', {
    id: 'inv_ayesha_2',
    organisation_id: 'org_vinay_uid',
    organisation_name: 'Vinay & Ayesha Workspace',
    invited_email: 'ayeshalk2025@gmail.com',
    role: 'owner',
    status: 'pending',
    invited_by: 'vinay_uid',
    created_at: new Date().toISOString(),
    updated_at: new Date().toISOString(),
  });

  const switched = await acceptWorkspaceInvite({
    db: store.makeRestClient('ayesha_uid_2'),
    invite: store.docs.get('workspace_invites/inv_ayesha_2') as unknown as WorkspaceInvite,
    uid: 'ayesha_uid_2',
    email: 'ayeshalk2025@gmail.com',
    displayName: 'Ayesha Two',
  });
  assert.equal(switched.organisationId, 'org_vinay_uid');
  assert.equal(switched.role, 'owner');
  assert.equal(store.docs.get('profiles/ayesha_uid_2')?.organisation_id, 'org_vinay_uid');
  assert.equal(store.docs.get('memberships/org_vinay_uid_ayesha_uid_2')?.status, 'active');
});

test('firebase-admin/auth loads without ERR_REQUIRE_ESM and rejects malformed tokens safely', async () => {
  await assert.rejects(
    () => verifyFirebaseIdToken('not-a-valid-jwt'),
    (err: unknown) => {
      const code = typeof err === 'object' && err !== null && 'code' in err ? String((err as { code: unknown }).code) : '';
      return code === 'auth/argument-error';
    }
  );
});
