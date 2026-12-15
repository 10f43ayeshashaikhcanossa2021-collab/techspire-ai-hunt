import assert from 'node:assert/strict';
import test from 'node:test';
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
