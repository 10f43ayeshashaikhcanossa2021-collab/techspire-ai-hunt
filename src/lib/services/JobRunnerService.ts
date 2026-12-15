import type { SupabaseClient } from '@supabase/supabase-js';
import type { DiscoveryJob } from '@/types/domain';

export interface BackgroundJobAdapter {
  createJob(params: {
    organisationId: string;
    campaignId: string;
    provider: 'overpass' | 'csv_import';
    queryParams: Record<string, unknown>;
    createdBy: string;
  }): Promise<DiscoveryJob>;
  markRunning(organisationId: string, jobId: string): Promise<void>;
  markCompleted(
    organisationId: string,
    jobId: string,
    metrics: { resultsCount: number; savedCount: number; duplicateCount: number }
  ): Promise<void>;
  markFailed(organisationId: string, jobId: string, error: string): Promise<void>;
  cancelJob(organisationId: string, jobId: string): Promise<void>;
}

/**
 * Supabase-backed job runner implementing an explicit state machine:
 * pending -> running -> completed | failed | cancelled.
 * Designed as a replaceable adapter so an external queue (e.g. Inngest / QStash / BullMQ)
 * can drop in without altering callers or database schema.
 */
export class JobRunnerService implements BackgroundJobAdapter {
  constructor(private readonly supabase: SupabaseClient) {}

  async createJob(params: {
    organisationId: string;
    campaignId: string;
    provider: 'overpass' | 'csv_import';
    queryParams: Record<string, unknown>;
    createdBy: string;
  }): Promise<DiscoveryJob> {
    const { data, error } = await this.supabase
      .from('discovery_jobs')
      .insert({
        organisation_id: params.organisationId,
        campaign_id: params.campaignId,
        provider: params.provider,
        query_params: params.queryParams,
        status: 'pending',
        attempt_count: 0,
        max_attempts: 3,
        created_by: params.createdBy,
      })
      .select('*')
      .single();

    if (error || !data) {
      throw new Error(error?.message || 'Failed to create discovery job.');
    }

    return data as DiscoveryJob;
  }

  async markRunning(organisationId: string, jobId: string): Promise<void> {
    const { data: current } = await this.supabase
      .from('discovery_jobs')
      .select('attempt_count')
      .eq('id', jobId)
      .eq('organisation_id', organisationId)
      .maybeSingle();

    const nextAttempt = ((current?.attempt_count as number) || 0) + 1;

    await this.supabase
      .from('discovery_jobs')
      .update({
        status: 'running',
        attempt_count: nextAttempt,
        last_error: null,
      })
      .eq('id', jobId)
      .eq('organisation_id', organisationId);
  }

  async markCompleted(
    organisationId: string,
    jobId: string,
    metrics: { resultsCount: number; savedCount: number; duplicateCount: number }
  ): Promise<void> {
    await this.supabase
      .from('discovery_jobs')
      .update({
        status: 'completed',
        results_count: metrics.resultsCount,
        saved_count: metrics.savedCount,
        duplicate_count: metrics.duplicateCount,
      })
      .eq('id', jobId)
      .eq('organisation_id', organisationId);
  }

  async markFailed(organisationId: string, jobId: string, errorMsg: string): Promise<void> {
    const { data: current } = await this.supabase
      .from('discovery_jobs')
      .select('attempt_count, max_attempts')
      .eq('id', jobId)
      .eq('organisation_id', organisationId)
      .maybeSingle();

    const attempts = (current?.attempt_count as number) || 1;
    const maxAttempts = (current?.max_attempts as number) || 3;
    const backoffSeconds = Math.pow(2, attempts) * 15;
    const nextRetryAt =
      attempts < maxAttempts
        ? new Date(Date.now() + backoffSeconds * 1000).toISOString()
        : null;

    await this.supabase
      .from('discovery_jobs')
      .update({
        status: 'failed',
        last_error: errorMsg.slice(0, 1000),
        next_retry_at: nextRetryAt,
      })
      .eq('id', jobId)
      .eq('organisation_id', organisationId);
  }

  async cancelJob(organisationId: string, jobId: string): Promise<void> {
    await this.supabase
      .from('discovery_jobs')
      .update({
        status: 'cancelled',
      })
      .eq('id', jobId)
      .eq('organisation_id', organisationId)
      .in('status', ['pending', 'running']);
  }

  async isJobCancelledOrCampaignPaused(
    organisationId: string,
    jobId: string,
    campaignId: string
  ): Promise<boolean> {
    const [{ data: job }, { data: campaign }] = await Promise.all([
      this.supabase
        .from('discovery_jobs')
        .select('status')
        .eq('id', jobId)
        .eq('organisation_id', organisationId)
        .maybeSingle(),
      this.supabase
        .from('campaigns')
        .select('status')
        .eq('id', campaignId)
        .eq('organisation_id', organisationId)
        .maybeSingle(),
    ]);

    if (job?.status === 'cancelled') return true;
    if (campaign?.status === 'paused' || campaign?.status === 'archived') return true;
    return false;
  }
}
