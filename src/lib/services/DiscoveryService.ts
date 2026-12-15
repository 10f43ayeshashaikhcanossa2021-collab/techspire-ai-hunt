import type { SupabaseClient } from '@supabase/supabase-js';
import { OverpassProvider } from '@/lib/providers/OverpassProvider';
import { parseAndValidateCsv, type CsvRowError } from '@/lib/providers/CsvImportProvider';
import { DeduplicationService } from '@/lib/services/DeduplicationService';
import { JobRunnerService } from '@/lib/services/JobRunnerService';
import {
  normalizeDomain,
  normalizePhone,
} from '@/lib/utils/normalization';
import type {
  Campaign,
  DiscoveredBusinessRecord,
  DiscoveryJob,
  Lead,
} from '@/types/domain';

export interface DiscoveryRunSummary {
  job: DiscoveryJob;
  providerName: string;
  resolvedArea?: string;
  discoveredCount: number;
  filteredOutCount: number;
  savedCount: number;
  duplicateCount: number;
  phoneNoticeCount: number;
  savedLeadIds: string[];
  invalidCsvRows?: CsvRowError[];
}

export class DiscoveryService {
  private readonly overpassProvider = new OverpassProvider();

  constructor(private readonly supabase: SupabaseClient) {}

  private async getCampaign(
    organisationId: string,
    campaignId: string
  ): Promise<Campaign> {
    const { data, error } = await this.supabase
      .from('campaigns')
      .select('*')
      .eq('id', campaignId)
      .eq('organisation_id', organisationId)
      .maybeSingle();

    if (error || !data) {
      throw new Error('Target campaign was not found in your organisation.');
    }
    return data as Campaign;
  }

  private filterCandidatesByCampaignRules(
    records: DiscoveredBusinessRecord[],
    campaign: Campaign
  ): { kept: DiscoveredBusinessRecord[]; filteredOut: number } {
    const kept: DiscoveredBusinessRecord[] = [];
    let filteredOut = 0;

    for (const rec of records) {
      if (campaign.website_available_only && !rec.website_url) {
        filteredOut++;
        continue;
      }
      if (campaign.phone_available_only && !rec.public_phone) {
        filteredOut++;
        continue;
      }
      if (
        campaign.locality_filter &&
        !`${rec.locality} ${rec.address} ${rec.city}`
          .toLowerCase()
          .includes(campaign.locality_filter.toLowerCase())
      ) {
        filteredOut++;
        continue;
      }
      kept.push(rec);
    }

    return { kept, filteredOut };
  }

  private async persistRecords(params: {
    organisationId: string;
    campaign: Campaign;
    records: DiscoveredBusinessRecord[];
    actorId: string;
    jobId: string;
  }): Promise<{
    savedCount: number;
    duplicateCount: number;
    phoneNoticeCount: number;
    savedLeadIds: string[];
  }> {
    const { organisationId, campaign, records, actorId, jobId } = params;
    const jobs = new JobRunnerService(this.supabase);

    const [{ data: existingLeadsData }, { data: existingSourcesData }] =
      await Promise.all([
        this.supabase
          .from('leads')
          .select(
            'id, business_name, address, city, normalized_domain, normalized_phone'
          )
          .eq('organisation_id', organisationId),
        this.supabase
          .from('lead_sources')
          .select('lead_id, source_name, source_identifier')
          .eq('organisation_id', organisationId)
          .not('source_identifier', 'is', null),
      ]);

    const existingLeads = (existingLeadsData || []) as Array<
      Pick<
        Lead,
        | 'id'
        | 'business_name'
        | 'address'
        | 'city'
        | 'normalized_domain'
        | 'normalized_phone'
      >
    >;

    const sourceMap = new Map<string, string>();
    for (const src of existingSourcesData || []) {
      if (src.source_identifier) {
        sourceMap.set(`${src.source_name}::${src.source_identifier}`, src.lead_id);
      }
    }

    let savedCount = 0;
    let duplicateCount = 0;
    let phoneNoticeCount = 0;
    const savedLeadIds: string[] = [];

    for (const candidate of records) {
      if (await jobs.isJobCancelledOrCampaignPaused(organisationId, jobId, campaign.id)) {
        throw new Error('Discovery cancelled because job was cancelled or campaign was paused.');
      }

      const evalResult = DeduplicationService.evaluateCandidate(
        candidate,
        existingLeads,
        sourceMap
      );

      if (evalResult.action === 'merge_into_existing' && evalResult.matchedLeadId) {
        duplicateCount++;
        await this.supabase.from('duplicate_decisions').insert({
          organisation_id: organisationId,
          campaign_id: campaign.id,
          primary_lead_id: evalResult.matchedLeadId,
          duplicate_payload: candidate as unknown as Record<string, unknown>,
          match_reasons: evalResult.reasons,
          decision: 'merged',
          decided_by: actorId,
        });
        continue;
      }

      const normalizedDomain = normalizeDomain(candidate.website_url);
      const normalizedPhone = normalizePhone(candidate.public_phone);
      const isPhoneNotice = evalResult.action === 'create_with_phone_notice';
      if (isPhoneNotice) phoneNoticeCount++;

      const { data: insertedLead, error: leadErr } = await this.supabase
        .from('leads')
        .insert({
          organisation_id: organisationId,
          campaign_id: campaign.id,
          business_name: candidate.business_name,
          category: candidate.category,
          address: candidate.address,
          locality: candidate.locality,
          city: candidate.city,
          state: candidate.state,
          country: candidate.country || campaign.country,
          website_url: candidate.website_url,
          normalized_domain: normalizedDomain,
          public_phone: candidate.public_phone,
          normalized_phone: normalizedPhone,
          public_email: candidate.public_email,
          status: 'new',
          pipeline_stage: 'New',
          notes: isPhoneNotice
            ? 'Note: Shares a public phone number with another record; kept separate because business name/address/domain differ.'
            : '',
          last_activity_at: new Date().toISOString(),
        })
        .select('id, business_name, address, city, normalized_domain, normalized_phone')
        .single();

      if (leadErr || !insertedLead) {
        continue;
      }

      existingLeads.push(insertedLead);
      savedLeadIds.push(insertedLead.id);
      savedCount++;

      if (candidate.source_identifier) {
        sourceMap.set(
          `${candidate.source_name}::${candidate.source_identifier}`,
          insertedLead.id
        );
      }

      await this.supabase.from('lead_sources').insert({
        organisation_id: organisationId,
        lead_id: insertedLead.id,
        source_name: candidate.source_name,
        source_url: candidate.source_url,
        source_identifier: candidate.source_identifier,
        evidence_type: candidate.evidence_type,
      });
    }

    if (savedCount > 0) {
      await this.supabase.from('activities').insert({
        organisation_id: organisationId,
        campaign_id: campaign.id,
        lead_id: null,
        activity_type: 'discovery_completed',
        description: `Saved ${savedCount} new lead(s) to "${campaign.name}" (${duplicateCount} duplicate(s) skipped).`,
        actor_id: actorId,
      });
    }

    return { savedCount, duplicateCount, phoneNoticeCount, savedLeadIds };
  }

  async runOverpassDiscovery(params: {
    organisationId: string;
    campaignId: string;
    actorId: string;
    locationOverride?: string;
    categoryOverride?: string;
    keywordsOverride?: string;
    maxRecordsOverride?: number;
  }): Promise<DiscoveryRunSummary> {
    const campaign = await this.getCampaign(params.organisationId, params.campaignId);
    if (campaign.status === 'paused' || campaign.status === 'archived') {
      throw new Error(
        `Campaign "${campaign.name}" is ${campaign.status}. Resume the campaign before running discovery.`
      );
    }

    const location = params.locationOverride?.trim() || campaign.location;
    const category = params.categoryOverride?.trim() || campaign.category;
    const keywords = params.keywordsOverride?.trim() || campaign.keywords || '';
    const maxRecords = Math.min(
      params.maxRecordsOverride || campaign.max_records || 50,
      500
    );

    const jobRunner = new JobRunnerService(this.supabase);
    const job = await jobRunner.createJob({
      organisationId: params.organisationId,
      campaignId: campaign.id,
      provider: 'overpass',
      queryParams: { location, category, keywords, maxRecords },
      createdBy: params.actorId,
    });

    try {
      await jobRunner.markRunning(params.organisationId, job.id);

      const result = await this.overpassProvider.discover({
        location,
        category,
        keywords: keywords || undefined,
        maxRecords,
        localityFilter: campaign.locality_filter || undefined,
      });

      const { kept, filteredOut } = this.filterCandidatesByCampaignRules(
        result.records,
        campaign
      );

      const persisted = await this.persistRecords({
        organisationId: params.organisationId,
        campaign,
        records: kept,
        actorId: params.actorId,
        jobId: job.id,
      });

      await jobRunner.markCompleted(params.organisationId, job.id, {
        resultsCount: result.records.length,
        savedCount: persisted.savedCount,
        duplicateCount: persisted.duplicateCount,
      });

      const { data: updatedJob } = await this.supabase
        .from('discovery_jobs')
        .select('*')
        .eq('id', job.id)
        .single();

      return {
        job: (updatedJob as DiscoveryJob) || job,
        providerName: result.providerName,
        resolvedArea: result.metadata.resolvedArea,
        discoveredCount: result.records.length,
        filteredOutCount: filteredOut,
        savedCount: persisted.savedCount,
        duplicateCount: persisted.duplicateCount,
        phoneNoticeCount: persisted.phoneNoticeCount,
        savedLeadIds: persisted.savedLeadIds,
      };
    } catch (err) {
      const msg = err instanceof Error ? err.message : 'Discovery run failed.';
      await jobRunner.markFailed(params.organisationId, job.id, msg);
      throw err;
    }
  }

  async runCsvImport(params: {
    organisationId: string;
    campaignId: string;
    actorId: string;
    csvText: string;
    columnMapping?: Record<string, string>;
  }): Promise<DiscoveryRunSummary> {
    const campaign = await this.getCampaign(params.organisationId, params.campaignId);
    if (campaign.status === 'paused' || campaign.status === 'archived') {
      throw new Error(
        `Campaign "${campaign.name}" is ${campaign.status}. Resume the campaign before importing leads.`
      );
    }

    const parsedCsv = parseAndValidateCsv(params.csvText, {
      columnMapping: params.columnMapping,
      fallbackCategory: campaign.category,
      fallbackCountry: campaign.country,
    });

    const jobRunner = new JobRunnerService(this.supabase);
    const job = await jobRunner.createJob({
      organisationId: params.organisationId,
      campaignId: campaign.id,
      provider: 'csv_import',
      queryParams: {
        totalRows: parsedCsv.totalRows,
        validRows: parsedCsv.validRecords.length,
        invalidRows: parsedCsv.invalidRows.length,
      },
      createdBy: params.actorId,
    });

    try {
      await jobRunner.markRunning(params.organisationId, job.id);

      const { kept, filteredOut } = this.filterCandidatesByCampaignRules(
        parsedCsv.validRecords.slice(0, campaign.max_records),
        campaign
      );

      const persisted = await this.persistRecords({
        organisationId: params.organisationId,
        campaign,
        records: kept,
        actorId: params.actorId,
        jobId: job.id,
      });

      await jobRunner.markCompleted(params.organisationId, job.id, {
        resultsCount: parsedCsv.totalRows,
        savedCount: persisted.savedCount,
        duplicateCount: persisted.duplicateCount,
      });

      const { data: updatedJob } = await this.supabase
        .from('discovery_jobs')
        .select('*')
        .eq('id', job.id)
        .single();

      return {
        job: (updatedJob as DiscoveryJob) || job,
        providerName: 'CSV Upload',
        discoveredCount: parsedCsv.validRecords.length,
        filteredOutCount: filteredOut,
        savedCount: persisted.savedCount,
        duplicateCount: persisted.duplicateCount,
        phoneNoticeCount: persisted.phoneNoticeCount,
        savedLeadIds: persisted.savedLeadIds,
        invalidCsvRows: parsedCsv.invalidRows,
      };
    } catch (err) {
      const msg = err instanceof Error ? err.message : 'CSV import failed.';
      await jobRunner.markFailed(params.organisationId, job.id, msg);
      throw err;
    }
  }
}
