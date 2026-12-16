import assert from 'node:assert/strict';
import fs from 'node:fs';
import path from 'node:path';
import test from 'node:test';
import { GET as tickGet, POST as tickPost } from '../src/app/api/jobs/tick/route';
import { JobRunnerService } from '../src/lib/services/JobRunnerService';
import type { FirestoreRestClient } from '../src/lib/firebase/firestoreRest';

test('JobRunnerService calculates exponential backoff and sets pending status for retry', async () => {
  let patchedData: any = null;
  const mockDb = {
    getDoc: async () => ({
      id: 'job-1',
      organisation_id: 'org-1',
      campaign_id: 'camp-1',
      job_type: 'discovery',
      status: 'running',
      attempt_count: 1,
      max_attempts: 3,
    }),
    patchDoc: async (_coll: string, _id: string, data: any) => {
      patchedData = data;
    },
  } as unknown as FirestoreRestClient;

  const runner = new JobRunnerService(mockDb);
  await runner.markFailed('org-1', 'job-1', 'Network timeout');

  assert.equal(patchedData.status, 'pending');
  assert.equal(patchedData.last_error, 'Network timeout');
  assert.ok(patchedData.next_retry_at !== null);
});

test('JobRunnerService cancels active jobs', async () => {
  let patchedStatus = '';
  const mockDb = {
    getDoc: async () => ({
      id: 'job-2',
      organisation_id: 'org-1',
      campaign_id: 'camp-1',
      job_type: 'ai_analysis',
      status: 'pending',
    }),
    patchDoc: async (_coll: string, _id: string, data: any) => {
      patchedStatus = data.status;
    },
  } as unknown as FirestoreRestClient;

  const runner = new JobRunnerService(mockDb);
  await runner.cancelJob('org-1', 'job-2');

  assert.equal(patchedStatus, 'cancelled');
});

test('JobRunnerService stops processing if campaign is paused or archived', async () => {
  const mockDb = {
    getDoc: async (coll: string, id: string) => {
      if (coll === 'research_jobs') {
        return {
          id,
          organisation_id: 'org-1',
          campaign_id: 'camp-1',
          status: 'running',
        };
      }
      if (coll === 'campaigns') {
        return {
          id,
          organisation_id: 'org-1',
          status: 'paused',
        };
      }
      return null;
    },
  } as unknown as FirestoreRestClient;

  const runner = new JobRunnerService(mockDb);
  const isStopped = await runner.isJobCancelledOrCampaignPaused('org-1', 'job-3', 'camp-1');
  assert.equal(isStopped, true);
});

test('vercel.json uses a Vercel Hobby compatible daily cron schedule', () => {
  const raw = fs.readFileSync(path.join(process.cwd(), 'vercel.json'), 'utf8');
  const parsed = JSON.parse(raw) as {
    crons?: Array<{ path: string; schedule: string }>;
  };

  assert.ok(Array.isArray(parsed.crons) && parsed.crons.length === 1);
  const cron = parsed.crons[0];
  assert.equal(cron.path, '/api/jobs/tick');

  const parts = cron.schedule.trim().split(/\s+/);
  assert.equal(parts.length, 5);
  const [minute, hour, dom, month, dow] = parts;
  assert.match(minute, /^\d+$/, 'Minute field must be a fixed minute for once-daily Hobby cron');
  assert.match(hour, /^\d+$/, 'Hour field must be a fixed hour for once-daily Hobby cron');
  assert.equal(dom, '*');
  assert.equal(month, '*');
  assert.equal(dow, '*');
});

test('JobRunnerService claimPendingJob is idempotent and recoverStaleRunningJobs re-queues abandoned runs', async () => {
  const patches: Array<{ id: string; data: Record<string, unknown> }> = [];
  const staleIso = new Date(Date.now() - 10 * 60 * 1000).toISOString();

  const mockDb = {
    getDoc: async (_coll: string, id: string) => {
      if (id === 'job-running') {
        return {
          id,
          organisation_id: 'org-1',
          campaign_id: 'camp-1',
          status: 'running',
          attempt_count: 1,
          max_attempts: 3,
          updated_at: staleIso,
        };
      }
      if (id === 'job-backoff') {
        return {
          id,
          organisation_id: 'org-1',
          campaign_id: 'camp-1',
          status: 'pending',
          next_retry_at: new Date(Date.now() + 60_000).toISOString(),
        };
      }
      if (id === 'job-ready') {
        return {
          id,
          organisation_id: 'org-1',
          campaign_id: 'camp-1',
          status: 'pending',
          attempt_count: 0,
          next_retry_at: null,
        };
      }
      return null;
    },
    listByOrg: async () => [
      {
        id: 'job-running',
        organisation_id: 'org-1',
        campaign_id: 'camp-1',
        status: 'running',
        attempt_count: 1,
        max_attempts: 3,
        updated_at: staleIso,
        created_at: staleIso,
      },
    ],
    patchDoc: async (_coll: string, id: string, data: Record<string, unknown>) => {
      patches.push({ id, data });
    },
  } as unknown as FirestoreRestClient;

  const runner = new JobRunnerService(mockDb);
  assert.equal(await runner.claimPendingJob('org-1', 'job-running'), false);
  assert.equal(await runner.claimPendingJob('org-1', 'job-backoff'), false);
  assert.equal(await runner.claimPendingJob('org-1', 'job-ready'), true);

  const recovered = await runner.recoverStaleRunningJobs('org-1');
  assert.equal(recovered, 1);
  const recoveryPatch = patches.find((p) => p.id === 'job-running');
  assert.equal(recoveryPatch?.data.status, 'pending');
  assert.ok(recoveryPatch?.data.next_retry_at);
});

test('/api/jobs/tick enforces CRON_SECRET on GET and Firebase auth on POST', async () => {
  const prevSecret = process.env.CRON_SECRET;
  process.env.CRON_SECRET = 'test-cron-secret-value';
  try {
    const unauthorizedGet = await tickGet(new Request('http://localhost/api/jobs/tick'));
    assert.equal(unauthorizedGet.status, 401);

    const authorizedGet = await tickGet(
      new Request('http://localhost/api/jobs/tick', {
        headers: { Authorization: 'Bearer test-cron-secret-value' },
      })
    );
    assert.equal(authorizedGet.status, 200);
    const body = (await authorizedGet.json()) as { ok: boolean; schedule: string; skipped: boolean };
    assert.equal(body.ok, true);
    assert.equal(body.skipped, true);
    assert.equal(body.schedule, 'daily');
  } finally {
    if (prevSecret === undefined) {
      delete process.env.CRON_SECRET;
    } else {
      process.env.CRON_SECRET = prevSecret;
    }
  }

  const unauthPost = await tickPost(new Request('http://localhost/api/jobs/tick', { method: 'POST' }));
  assert.equal(unauthPost.status, 401);
});
