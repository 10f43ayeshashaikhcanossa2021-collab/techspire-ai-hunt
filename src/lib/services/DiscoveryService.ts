import type { FirestoreRestClient } from '@/lib/firebase/firestoreRest';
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
  message?: string;
  diagnosticDetails?: {
    usedMirror?: string;
    queryDurationMs?: number;
    campaignId: string;
    location: string;
    category: string;
    rawDiscovered: number;
    filteredByRules: number;
    saved: number;
    duplicates: number;
  };
}

interface SourceEvidenceDoc {
  id: string;
  lead_id: string;
  evidence_kind: string;
  source_name?: string;
  source_identifier?: string | null;
}

export class DiscoveryService {
  private readonly overpassProvider = new OverpassProvider();

  constructor(private readonly db: FirestoreRestClient) {}

  private async getCampaign(
    organisationId: string,
    campaignId: string
  ): Promise<Campaign> {
    const campaign = await this.db.getDoc<Campaign>('campaigns', campaignId);
    if (!campaign || campaign.organisation_id !== organisationId) {
      throw new Error('Target campaign was not found in your organisation.');
    }
    return campaign;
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
    const jobs = new JobRunnerService(this.db);

    const [existingLeadsData, existingEvidenceData] = await Promise.all([
      this.db.listByOrg<Lead>('leads', organisationId),
      this.db.listByOrg<SourceEvidenceDoc>('research_evidence', organisationId),
    ]);

    const existingLeads = existingLeadsData.map((l) => ({
      id: l.id,
      business_name: l.business_name,
      address: l.address,
      city: l.city,
      normalized_domain: l.normalized_domain,
      normalized_phone: l.normalized_phone,
    }));

    const sourceMap = new Map<string, string>();
    for (const src of existingEvidenceData) {
      if (src.evidence_kind === 'source' && src.source_name && src.source_identifier) {
        sourceMap.set(`${src.source_name}::${src.source_identifier}`, src.lead_id);
      }
    }

    let savedCount = 0;
    let duplicateCount = 0;
    let phoneNoticeCount = 0;
    let failedCount = 0;
    let lastSaveError: Error | null = null;
    const savedLeadIds: string[] = [];

    for (const candidate of records) {
      if (await jobs.isJobCancelledOrCampaignPaused(organisationId, jobId, campaign.id)) {
        await jobs.cancelJob(organisationId, jobId);
        throw new Error('Discovery cancelled because job was cancelled or campaign was paused.');
      }

      const evalResult = DeduplicationService.evaluateCandidate(
        candidate,
        existingLeads,
        sourceMap
      );

      if (evalResult.action === 'merge_into_existing' && evalResult.matchedLeadId) {
        duplicateCount++;
        await this.db.createDoc(
          'duplicate_decisions',
          {
            organisation_id: organisationId,
            campaign_id: campaign.id,
            primary_lead_id: evalResult.matchedLeadId,
            duplicate_payload: candidate as unknown as Record<string, unknown>,
            match_reasons: evalResult.reasons.slice(0, 10),
            decision: 'merged',
            decided_by: actorId,
            undone_at: null,
          },
          { hasUpdatedAt: false }
        );
        continue;
      }

      const normalizedDomain = normalizeDomain(candidate.website_url);
      const normalizedPhone = normalizePhone(candidate.public_phone);
      const isPhoneNotice = evalResult.action === 'create_with_phone_notice';
      if (isPhoneNotice) phoneNoticeCount++;

      const nowIso = new Date().toISOString();

      try {
        const business = await this.db.createDoc(
          'businesses',
          {
            organisation_id: organisationId,
            campaign_id: campaign.id,
            business_name: candidate.business_name.slice(0, 200),
            category: candidate.category.slice(0, 120),
            address: (candidate.address || '').slice(0, 300),
            locality: (candidate.locality || '').slice(0, 120),
            city: (candidate.city || '').slice(0, 120),
            state: (candidate.state || '').slice(0, 120),
            country: (candidate.country || campaign.country || '').slice(0, 100),
            website_url: candidate.website_url ? candidate.website_url.slice(0, 500) : null,
            normalized_domain: normalizedDomain,
            public_phone: candidate.public_phone ? candidate.public_phone.slice(0, 60) : null,
            normalized_phone: normalizedPhone,
            public_email: candidate.public_email ? candidate.public_email.slice(0, 160) : null,
            source_name: candidate.source_name.slice(0, 120),
            source_url: candidate.source_url ? candidate.source_url.slice(0, 500) : null,
            source_identifier: candidate.source_identifier
              ? candidate.source_identifier.slice(0, 200)
              : null,
            evidence_type: candidate.evidence_type.slice(0, 80),
          },
          { hasUpdatedAt: false }
        );

        const insertedLead = await this.db.createDoc<Lead>('leads', {
          organisation_id: organisationId,
          campaign_id: campaign.id,
          business_id: business.id,
          business_name: candidate.business_name.slice(0, 200),
          category: candidate.category.slice(0, 120),
          address: (candidate.address || '').slice(0, 300),
          locality: (candidate.locality || '').slice(0, 120),
          city: (candidate.city || '').slice(0, 120),
          state: (candidate.state || '').slice(0, 120),
          country: (candidate.country || campaign.country || '').slice(0, 100),
          website_url: candidate.website_url ? candidate.website_url.slice(0, 500) : null,
          normalized_domain: normalizedDomain,
          public_phone: candidate.public_phone ? candidate.public_phone.slice(0, 60) : null,
          normalized_phone: normalizedPhone,
          public_email: candidate.public_email ? candidate.public_email.slice(0, 160) : null,
          status: 'new',
          pipeline_stage: 'New',
          notes: isPhoneNotice
            ? 'Note: Shares a public phone number with another record; kept separate because business name/address/domain differ.'
            : '',
          owner_id: null,
          service_interest: '',
          deal_value: null,
          lost_reason: '',
          last_activity_at: nowIso,
          next_followup_at: null,
        });

        existingLeads.push({
          id: insertedLead.id,
          business_name: insertedLead.business_name,
          address: insertedLead.address,
          city: insertedLead.city,
          normalized_domain: insertedLead.normalized_domain,
          normalized_phone: insertedLead.normalized_phone,
        });
        savedLeadIds.push(insertedLead.id);
        savedCount++;

        if (candidate.source_identifier) {
          sourceMap.set(
            `${candidate.source_name}::${candidate.source_identifier}`,
            insertedLead.id
          );
        }

        await this.db.createDoc(
          'research_evidence',
          {
            organisation_id: organisationId,
            lead_id: insertedLead.id,
            business_id: business.id,
            evidence_kind: 'source',
            source_name: candidate.source_name.slice(0, 120),
            source_url: candidate.source_url ? candidate.source_url.slice(0, 500) : null,
            source_identifier: candidate.source_identifier
              ? candidate.source_identifier.slice(0, 200)
              : null,
            evidence_type: candidate.evidence_type.slice(0, 80),
            collected_at: nowIso,
          },
          { hasUpdatedAt: false }
        );
      } catch (err) {
        const errorObj = err instanceof Error ? err : new Error('Failed to persist lead record.');
        const status = (err as { status?: number })?.status;
        if (
          status === 401 ||
          status === 403 ||
          (typeof status === 'number' && status >= 500) ||
          errorObj.message.includes('Firestore REST error')
        ) {
          throw errorObj;
        }
        failedCount++;
        lastSaveError = errorObj;
        continue;
      }
    }

    if (records.length > 0 && savedCount === 0 && duplicateCount === 0 && failedCount > 0 && lastSaveError) {
      throw lastSaveError;
    }

    if (savedCount > 0) {
      await this.db.createDoc(
        'activities',
        {
          organisation_id: organisationId,
          campaign_id: campaign.id,
          lead_id: null,
          activity_type: 'discovery_completed',
          description: `Saved ${savedCount} new lead(s) to "${campaign.name}" (${duplicateCount} duplicate(s) skipped).`,
          actor_id: actorId,
        },
        { hasUpdatedAt: false }
      );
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
    existingJobId?: string;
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

    const jobRunner = new JobRunnerService(this.db);
    const job = params.existingJobId
      ? (await this.db.getDoc<DiscoveryJob>('research_jobs', params.existingJobId)) ||
        (await jobRunner.createJob({
          organisationId: params.organisationId,
          campaignId: campaign.id,
          jobType: 'discovery',
          provider: 'overpass',
          queryParams: { location, category, keywords, maxRecords },
          createdBy: params.actorId,
        }))
      : await jobRunner.createJob({
          organisationId: params.organisationId,
          campaignId: campaign.id,
          jobType: 'discovery',
          provider: 'overpass',
          queryParams: { location, category, keywords, maxRecords },
          createdBy: params.actorId,
        });

    try {
      if (!params.existingJobId) {
        await jobRunner.markRunning(params.organisationId, job.id);
      }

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

      const updatedJob = await this.db.getDoc<DiscoveryJob>('research_jobs', job.id);

      let message = '';
      if (result.records.length === 0) {
        message = `No matching businesses found in "${location}" for category "${category}". Try widening your search location or removing restrictive keywords.`;
      } else if (kept.length === 0) {
        message = `Found ${result.records.length} businesses, but all were filtered out by campaign rules (website required: ${Boolean(campaign.website_available_only)}, phone required: ${Boolean(campaign.phone_available_only)}${campaign.locality_filter ? `, locality filter: "${campaign.locality_filter}"` : ''}).`;
      } else if (persisted.savedCount === 0 && persisted.duplicateCount > 0) {
        message = `Found ${result.records.length} business(es), but all were already present in your saved leads (${persisted.duplicateCount} duplicate(s) skipped).`;
      } else {
        message = `Successfully discovered ${result.records.length} business(es) and saved ${persisted.savedCount} new lead(s) to campaign "${campaign.name}" (${persisted.duplicateCount} duplicate(s) skipped).`;
      }

      console.log(`[DiscoveryService] Completed runOverpassDiscovery:`, {
        campaignId: campaign.id,
        savedCount: persisted.savedCount,
        discoveredCount: result.records.length,
        duplicateCount: persisted.duplicateCount,
        filteredOutCount: filteredOut,
        usedMirror: result.metadata.usedMirror,
      });

      return {
        job: updatedJob || job,
        providerName: result.providerName,
        resolvedArea: result.metadata.resolvedArea,
        discoveredCount: result.records.length,
        filteredOutCount: filteredOut,
        savedCount: persisted.savedCount,
        duplicateCount: persisted.duplicateCount,
        phoneNoticeCount: persisted.phoneNoticeCount,
        savedLeadIds: persisted.savedLeadIds,
        message,
        diagnosticDetails: {
          usedMirror: result.metadata.usedMirror,
          queryDurationMs: result.metadata.queryDurationMs,
          campaignId: campaign.id,
          location,
          category,
          rawDiscovered: result.records.length,
          filteredByRules: filteredOut,
          saved: persisted.savedCount,
          duplicates: persisted.duplicateCount,
        },
      };
    } catch (err) {
      const msg = err instanceof Error ? err.message : 'Discovery run failed.';
      if (!params.existingJobId && !msg.includes('cancelled')) {
        await jobRunner.markFailed(params.organisationId, job.id, msg);
      }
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

    const jobRunner = new JobRunnerService(this.db);
    const job = await jobRunner.createJob({
      organisationId: params.organisationId,
      campaignId: campaign.id,
      jobType: 'discovery',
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

      const updatedJob = await this.db.getDoc<DiscoveryJob>('research_jobs', job.id);

      return {
        job: updatedJob || job,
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
      if (!msg.includes('cancelled')) {
        await jobRunner.markFailed(params.organisationId, job.id, msg);
      }
      throw err;
    }
  }
}
