import type { FirestoreDebugInfo, FirestoreRestClient } from '@/lib/firebase/firestoreRest';
import type { DiscoveryProvider } from '@/lib/providers/DiscoveryProvider';
import {
  OverpassProvider,
  validateRealBusinessRecord,
} from '@/lib/providers/OverpassProvider';
import { parseAndValidateCsv, type CsvRowError } from '@/lib/providers/CsvImportProvider';
import { DeduplicationService } from '@/lib/services/DeduplicationService';
import { JobRunnerService } from '@/lib/services/JobRunnerService';
import {
  WebsiteDiscoveryService,
  normalizeBrandKey,
  type WebsiteDiscoveryOutcome,
} from '@/lib/services/WebsiteDiscoveryService';
import {
  normalizeDomain,
  normalizePhone,
} from '@/lib/utils/normalization';
import type {
  Campaign,
  DiscoveredBusinessRecord,
  DiscoveryJob,
  Lead,
  LeadVerificationStatus,
} from '@/types/domain';

export interface DiscoveryRunSummary {
  job: DiscoveryJob;
  providerName: string;
  resolvedArea?: string;
  discoveredCount: number;
  rejectedCount: number;
  rejectedReasons?: Record<string, number>;
  filteredOutCount: number;
  savedCount: number;
  duplicateCount: number;
  phoneNoticeCount: number;
  websitesVerifiedCount?: number;
  savedLeadIds: string[];
  sourceReferences?: Array<{
    leadId: string;
    businessName: string;
    sourceProvider: string;
    sourceRecordId: string | null;
    sourceUrl: string | null;
    latitude: number | null;
    longitude: number | null;
  }>;
  invalidCsvRows?: CsvRowError[];
  message?: string;
  diagnosticDetails?: {
    usedMirror?: string;
    cacheHit?: boolean;
    queryDurationMs?: number;
    campaignId: string;
    location: string;
    category: string;
    rawElementsFromSource?: number;
    rawDiscovered: number;
    rejected: number;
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

const LEAD_REQUIRED_KEYS = [
  'organisation_id',
  'campaign_id',
  'business_name',
  'category',
  'status',
  'pipeline_stage',
] as const;

const LEAD_ALLOWED_CREATE_KEYS = new Set([
  'id',
  'organisation_id',
  'campaign_id',
  'business_id',
  'business_name',
  'category',
  'address',
  'locality',
  'city',
  'state',
  'country',
  'website_url',
  'normalized_domain',
  'public_phone',
  'normalized_phone',
  'public_email',
  'source_provider',
  'source_record_id',
  'source_url',
  'source_verified_at',
  'latitude',
  'longitude',
  'verification_status',
  'website_confidence',
  'website_discovery_source',
  'website_verified_at',
  'status',
  'pipeline_stage',
  'notes',
  'owner_id',
  'service_interest',
  'deal_value',
  'lost_reason',
  'last_activity_at',
  'next_followup_at',
]);

const VALID_ID_RE = /^[a-zA-Z0-9_-]{1,160}$/;

export function validateLeadCreatePayloadShape(payload: Record<string, unknown>): {
  ok: boolean;
  violations: string[];
} {
  const violations: string[] = [];

  for (const reqKey of LEAD_REQUIRED_KEYS) {
    if (!(reqKey in payload) || payload[reqKey] === undefined) {
      violations.push(`missing_required_key:${reqKey}`);
    }
  }
  for (const key of Object.keys(payload)) {
    if (!LEAD_ALLOWED_CREATE_KEYS.has(key)) {
      violations.push(`disallowed_key:${key}`);
    }
  }

  if (typeof payload.organisation_id !== 'string' || !VALID_ID_RE.test(payload.organisation_id)) {
    violations.push('invalid_id:organisation_id');
  }
  if (typeof payload.campaign_id !== 'string' || !VALID_ID_RE.test(payload.campaign_id)) {
    violations.push('invalid_id:campaign_id');
  }
  if (typeof payload.business_name !== 'string' || payload.business_name.length < 1 || payload.business_name.length > 200) {
    violations.push('invalid_string:business_name');
  }
  if (typeof payload.category !== 'string' || payload.category.length < 1 || payload.category.length > 120) {
    violations.push('invalid_string:category');
  }

  const stringBounds: Array<[string, number]> = [
    ['business_id', 128],
    ['address', 300],
    ['locality', 120],
    ['city', 120],
    ['state', 120],
    ['country', 100],
    ['website_url', 500],
    ['normalized_domain', 255],
    ['public_phone', 60],
    ['normalized_phone', 60],
    ['public_email', 160],
    ['source_provider', 80],
    ['source_record_id', 200],
    ['source_url', 500],
    ['source_verified_at', 64],
    ['website_discovery_source', 80],
    ['website_verified_at', 64],
    ['notes', 5000],
    ['owner_id', 128],
    ['service_interest', 200],
    ['lost_reason', 500],
    ['last_activity_at', 64],
    ['next_followup_at', 64],
  ];
  for (const [key, maxLen] of stringBounds) {
    const val = payload[key];
    if (val !== undefined && val !== null) {
      if (typeof val !== 'string' || val.length > maxLen) {
        violations.push(`invalid_optional_string:${key}`);
      }
    }
  }

  const checkNum = (key: string, minVal: number, maxVal: number) => {
    const val = payload[key];
    if (val !== undefined && val !== null) {
      if (typeof val !== 'number' || !Number.isFinite(val) || val < minVal || val > maxVal) {
        violations.push(`invalid_number:${key}`);
      }
    }
  };
  checkNum('latitude', -90, 90);
  checkNum('longitude', -180, 180);
  checkNum('website_confidence', 0, 100);
  checkNum('deal_value', 0, 1_000_000_000);

  if (
    payload.verification_status !== undefined &&
    payload.verification_status !== null &&
    ![
      'source_listed',
      'website_verified',
      'website_unverified',
      'website_not_found',
      'contact_verified',
      'insufficient_evidence',
    ].includes(String(payload.verification_status))
  ) {
    violations.push('invalid_enum:verification_status');
  }
  if (!['new', 'reviewed', 'skipped'].includes(String(payload.status))) {
    violations.push('invalid_enum:status');
  }
  if (
    ![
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
    ].includes(String(payload.pipeline_stage))
  ) {
    violations.push('invalid_enum:pipeline_stage');
  }

  return { ok: violations.length === 0, violations };
}

function summarizePayloadShapeSafe(
  payload: Record<string, unknown> | null
): Record<string, string> | null {
  if (!payload) return null;
  const summary: Record<string, string> = {};
  for (const [key, val] of Object.entries(payload)) {
    if (val === null) summary[key] = 'null';
    else if (typeof val === 'string') summary[key] = `string(len=${val.length})`;
    else if (typeof val === 'number') summary[key] = `number(${val})`;
    else if (typeof val === 'boolean') summary[key] = `boolean(${val})`;
    else summary[key] = typeof val;
  }
  return summary;
}

export class DiscoveryService {
  private readonly overpassProvider: DiscoveryProvider;
  private readonly websiteDiscoveryService: WebsiteDiscoveryService;

  constructor(
    private readonly db: FirestoreRestClient,
    overpassProvider?: DiscoveryProvider,
    websiteDiscoveryService?: WebsiteDiscoveryService
  ) {
    this.overpassProvider = overpassProvider || new OverpassProvider();
    this.websiteDiscoveryService = websiteDiscoveryService || new WebsiteDiscoveryService(db);
  }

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
    websitesVerifiedCount: number;
    rejectedCount: number;
    rejectedReasons: Record<string, number>;
    savedLeadIds: string[];
    sourceReferences: NonNullable<DiscoveryRunSummary['sourceReferences']>;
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
    const siblingBrandWebsites = new Map<string, string>();
    for (const l of existingLeadsData) {
      if (l.source_record_id) {
        sourceMap.set(`${l.source_provider || 'overpass'}::${l.source_record_id}`, l.id);
        if (!l.source_provider || l.source_provider === 'overpass') {
          sourceMap.set(`OpenStreetMap (Overpass)::${l.source_record_id}`, l.id);
        } else if (l.source_provider === 'csv_import') {
          sourceMap.set(`CSV Upload::${l.source_record_id}`, l.id);
        }
      }
      if (
        l.website_url &&
        (l.verification_status === 'website_verified' || l.verification_status === 'contact_verified')
      ) {
        const bKey = normalizeBrandKey(l.business_name);
        if (bKey && !siblingBrandWebsites.has(bKey)) {
          siblingBrandWebsites.set(bKey, l.website_url);
        }
      }
    }
    for (const rec of records) {
      if (rec.website_url) {
        const bKey = normalizeBrandKey(rec.business_name);
        if (bKey && !siblingBrandWebsites.has(bKey)) {
          siblingBrandWebsites.set(bKey, rec.website_url);
        }
      }
    }
    for (const src of existingEvidenceData) {
      if (src.evidence_kind === 'source' && src.source_name && src.source_identifier) {
        sourceMap.set(`${src.source_name}::${src.source_identifier}`, src.lead_id);
      }
    }

    let savedCount = 0;
    let duplicateCount = 0;
    let phoneNoticeCount = 0;
    let websitesVerifiedCount = 0;
    let rejectedCount = 0;
    const rejectedReasons: Record<string, number> = {};
    let failedCount = 0;
    let lastSaveError: Error | null = null;
    const savedLeadIds: string[] = [];
    const sourceReferences: NonNullable<DiscoveryRunSummary['sourceReferences']> = [];
    const discoveryBudgetDeadline = Date.now() + 18_000;

    for (const candidate of records) {
      if (await jobs.isJobCancelledOrCampaignPaused(organisationId, jobId, campaign.id)) {
        await jobs.cancelJob(organisationId, jobId);
        throw new Error('Discovery cancelled because job was cancelled or campaign was paused.');
      }

      const realValidation = validateRealBusinessRecord(candidate);
      if (!realValidation.valid) {
        rejectedCount++;
        const reasonKey = realValidation.reason || 'invalid_record';
        rejectedReasons[reasonKey] = (rejectedReasons[reasonKey] || 0) + 1;
        continue;
      }

      if (candidate.source_identifier) {
        const providerSourceKey = `${candidate.source_provider || candidate.source_name}::${candidate.source_identifier}`;
        if (sourceMap.has(providerSourceKey) && !sourceMap.has(`${candidate.source_name}::${candidate.source_identifier}`)) {
          sourceMap.set(
            `${candidate.source_name}::${candidate.source_identifier}`,
            sourceMap.get(providerSourceKey)!
          );
        }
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

      const normalizedDomainRaw = normalizeDomain(candidate.website_url);
      const normalizedPhoneRaw = normalizePhone(candidate.public_phone);
      const normalizedPhone = normalizedPhoneRaw ? normalizedPhoneRaw.slice(0, 60) : null;
      const isPhoneNotice = evalResult.action === 'create_with_phone_notice';
      if (isPhoneNotice) phoneNoticeCount++;

      const nowIso = new Date().toISOString();
      const sourceProvider = (
        candidate.source_provider ||
        (candidate.source_name.toLowerCase().includes('overpass') ? 'overpass' : 'csv_import')
      ).slice(0, 80);
      const sourceRecordId = candidate.source_identifier
        ? candidate.source_identifier.slice(0, 200)
        : null;
      const sourceUrl = candidate.source_url ? candidate.source_url.slice(0, 500) : null;
      const sourceVerifiedAt = (candidate.source_verified_at || nowIso).slice(0, 64);
      const latitude =
        typeof candidate.latitude === 'number' &&
        Number.isFinite(candidate.latitude) &&
        candidate.latitude >= -90 &&
        candidate.latitude <= 90
          ? candidate.latitude
          : null;
      const longitude =
        typeof candidate.longitude === 'number' &&
        Number.isFinite(candidate.longitude) &&
        candidate.longitude >= -180 &&
        candidate.longitude <= 180
          ? candidate.longitude
          : null;

      // Multi-stage website discovery & verification (never blocks lead creation on failure)
      let websiteOutcome: WebsiteDiscoveryOutcome | null = null;
      const withinBudget = Date.now() < discoveryBudgetDeadline || Boolean(candidate.website_url);
      if (withinBudget) {
        try {
          websiteOutcome = await this.websiteDiscoveryService.discoverAndVerifyWebsite(
            {
              business_name: candidate.business_name,
              category: candidate.category,
              address: candidate.address,
              locality: candidate.locality,
              city: candidate.city || campaign.location,
              state: candidate.state,
              country: candidate.country || campaign.country,
              public_phone: candidate.public_phone,
              public_email: candidate.public_email,
              existingWebsiteUrl: candidate.website_url,
              existingDiscoverySource: candidate.website_discovery_source || (candidate.website_url ? 'osm_tag' : null),
              raw_tags: candidate.raw_tags,
            },
            { siblingBrandWebsites, deepSearch: false }
          );
          if (websiteOutcome.verificationStatus === 'website_verified') {
            websitesVerifiedCount++;
            const bKey = normalizeBrandKey(candidate.business_name);
            if (bKey && websiteOutcome.websiteUrl) {
              siblingBrandWebsites.set(bKey, websiteOutcome.websiteUrl);
            }
          }
        } catch (wdErr) {
          console.warn('[DiscoveryService] Non-fatal website discovery error:', {
            businessName: candidate.business_name,
            message: wdErr instanceof Error ? wdErr.message : String(wdErr),
          });
        }
      }

      const resolvedWebsiteUrl = websiteOutcome
        ? websiteOutcome.websiteUrl
        : candidate.website_url
        ? candidate.website_url.slice(0, 500)
        : null;
      const resolvedDomainRaw = resolvedWebsiteUrl
        ? normalizeDomain(resolvedWebsiteUrl)
        : null;
      const resolvedDomain = resolvedDomainRaw ? resolvedDomainRaw.slice(0, 255) : null;
      const verificationStatus: LeadVerificationStatus = websiteOutcome
        ? websiteOutcome.verificationStatus
        : resolvedWebsiteUrl
        ? 'website_unverified'
        : 'website_not_found';
      const websiteConfidence = websiteOutcome
        ? websiteOutcome.confidenceScore
        : resolvedWebsiteUrl
        ? 40
        : 0;
      const websiteDiscoverySource = websiteOutcome
        ? websiteOutcome.discoverySource
        : resolvedWebsiteUrl
        ? (candidate.website_discovery_source || 'osm_tag')
        : 'none';
      const websiteVerifiedAt = websiteOutcome ? websiteOutcome.verifiedAt : nowIso;

      const normalizedDomain = resolvedDomain || normalizedDomainRaw?.slice(0, 255) || null;

      let createdBusinessId: string | null = null;
      let createdLeadId: string | null = null;
      let currentWriteCollection = 'businesses';
      let currentLeadPayload: Record<string, unknown> | null = null;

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
            website_url: resolvedWebsiteUrl ? resolvedWebsiteUrl.slice(0, 500) : null,
            normalized_domain: normalizedDomain,
            public_phone: candidate.public_phone ? candidate.public_phone.slice(0, 60) : null,
            normalized_phone: normalizedPhone,
            public_email: candidate.public_email ? candidate.public_email.slice(0, 160) : null,
            source_name: candidate.source_name.slice(0, 120),
            source_url: sourceUrl,
            source_identifier: sourceRecordId,
            evidence_type: candidate.evidence_type.slice(0, 80),
          },
          { hasUpdatedAt: false }
        );
        createdBusinessId = business.id;

        currentWriteCollection = 'leads';
        const leadPayload: Record<string, unknown> = {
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
          website_url: resolvedWebsiteUrl ? resolvedWebsiteUrl.slice(0, 500) : null,
          normalized_domain: normalizedDomain,
          public_phone: candidate.public_phone ? candidate.public_phone.slice(0, 60) : null,
          normalized_phone: normalizedPhone,
          public_email: candidate.public_email ? candidate.public_email.slice(0, 160) : null,
          source_provider: sourceProvider,
          source_record_id: sourceRecordId,
          source_url: sourceUrl,
          source_verified_at: sourceVerifiedAt,
          latitude,
          longitude,
          verification_status: verificationStatus,
          website_confidence: websiteConfidence,
          website_discovery_source: websiteDiscoverySource.slice(0, 80),
          website_verified_at: websiteVerifiedAt.slice(0, 64),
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
        };
        currentLeadPayload = leadPayload;

        const leadShapeCheck = validateLeadCreatePayloadShape(leadPayload);
        if (!leadShapeCheck.ok) {
          throw new Error(
            `Lead payload failed preflight schema check (${leadShapeCheck.violations.join(', ')})`
          );
        }

        const insertedLead = await this.db.createDoc<Lead>('leads', leadPayload);
        createdLeadId = insertedLead.id;

        currentWriteCollection = 'research_evidence';
        await this.db.createDoc(
          'research_evidence',
          {
            organisation_id: organisationId,
            lead_id: insertedLead.id,
            business_id: business.id,
            evidence_kind: 'source',
            source_name: candidate.source_name.slice(0, 120),
            source_url: sourceUrl,
            source_identifier: sourceRecordId,
            evidence_type: candidate.evidence_type.slice(0, 80),
            collected_at: sourceVerifiedAt,
          },
          { hasUpdatedAt: false }
        );

        if (websiteOutcome) {
          await this.db
            .createDoc(
              'research_evidence',
              {
                organisation_id: organisationId,
                lead_id: insertedLead.id,
                business_id: business.id,
                evidence_kind: 'website_discovery',
                source_name: websiteOutcome.discoverySource.slice(0, 120),
                source_url: websiteOutcome.finalUrl || websiteOutcome.websiteUrl,
                source_identifier: sourceRecordId,
                evidence_type: 'website_verification',
                site_status: websiteOutcome.verificationStatus,
                audited_at: websiteOutcome.verifiedAt,
                extracted_content: {
                  confidence_score: websiteOutcome.confidenceScore,
                  discovery_source: websiteOutcome.discoverySource,
                  candidate_url: websiteOutcome.websiteUrl,
                  final_url: websiteOutcome.finalUrl,
                  normalized_domain: websiteOutcome.normalizedDomain,
                  http_status: websiteOutcome.httpStatus,
                  dns_resolved: websiteOutcome.dnsResolved,
                  site_title: websiteOutcome.siteTitle,
                  meta_description: websiteOutcome.metaDescription,
                  matched_signals: websiteOutcome.matchedSignals,
                  rejected_candidates: websiteOutcome.rejectedCandidates.slice(0, 10),
                },
                findings: [],
              },
              { hasUpdatedAt: false }
            )
            .catch(() => null);
        }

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
        if (sourceReferences.length < 15) {
          sourceReferences.push({
            leadId: insertedLead.id,
            businessName: insertedLead.business_name,
            sourceProvider,
            sourceRecordId,
            sourceUrl,
            latitude,
            longitude,
          });
        }

        if (sourceRecordId) {
          sourceMap.set(`${candidate.source_name}::${sourceRecordId}`, insertedLead.id);
          sourceMap.set(`${sourceProvider}::${sourceRecordId}`, insertedLead.id);
        }
      } catch (err) {
        if (!createdLeadId && createdBusinessId && typeof this.db.deleteDoc === 'function') {
          await this.db.deleteDoc('businesses', createdBusinessId).catch(() => null);
        }
        const errorObj = err instanceof Error ? err : new Error('Failed to persist lead record.');
        const status = (err as { status?: number })?.status;
        const firestoreDebug = (err as { firestoreDebug?: FirestoreDebugInfo })?.firestoreDebug;
        if (
          status === 401 ||
          status === 403 ||
          (typeof status === 'number' && status >= 500) ||
          errorObj.message.includes('Firestore REST error')
        ) {
          const authDiag =
            typeof this.db.getAuthDiagnostics === 'function'
              ? this.db.getAuthDiagnostics()
              : null;
          const rulePreflight = currentLeadPayload
            ? validateLeadCreatePayloadShape(currentLeadPayload)
            : null;
          console.error(
            `[DiscoveryService] Firestore persistence denied/failed on "${currentWriteCollection}" (${status || 500}): ${errorObj.message}`,
            JSON.stringify({
              function: 'DiscoveryService.persistRecords',
              collection: currentWriteCollection,
              httpMethod: firestoreDebug?.httpMethod || 'POST',
              endpointUrl: firestoreDebug?.endpointUrl || null,
              databaseId: firestoreDebug?.databaseId || this.db.databaseId || null,
              documentPath: firestoreDebug?.documentPath || null,
              actorUid: actorId,
              organisationId,
              campaignId: campaign.id,
              createdBusinessId,
              businessCreateSucceeded: Boolean(createdBusinessId),
              hasBearerToken: firestoreDebug?.hasBearerToken ?? authDiag?.hasBearerToken ?? null,
              tokenUid: firestoreDebug?.tokenUid ?? authDiag?.uid ?? null,
              tokenEmailVerified:
                firestoreDebug?.tokenEmailVerified ?? authDiag?.emailVerified ?? null,
              firestoreStatus: firestoreDebug?.firestoreStatus || null,
              firestoreDetails: firestoreDebug?.firestoreDetails || null,
              rulePreflight,
              leadPayloadShape: summarizePayloadShapeSafe(currentLeadPayload),
              diagnosisHint:
                status === 403 &&
                currentWriteCollection === 'leads' &&
                Boolean(createdBusinessId) &&
                rulePreflight?.ok
                  ? `businesses create succeeded with identical auth/membership/campaign checks; check deployed /leads/{leadId} rules on database "${firestoreDebug?.databaseId || this.db.databaseId || 'unknown'}" (e.g. ensure latest firestore.rules with provenance fields is published to the named database rather than "(default)").`
                  : null,
            })
          );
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
          description: `Saved ${savedCount} real lead(s) to "${campaign.name}" (${duplicateCount} duplicate(s) skipped${rejectedCount > 0 ? `, ${rejectedCount} invalid record(s) rejected` : ''}).`,
          actor_id: actorId,
        },
        { hasUpdatedAt: false }
      );
    }

    return {
      savedCount,
      duplicateCount,
      phoneNoticeCount,
      websitesVerifiedCount,
      rejectedCount,
      rejectedReasons,
      savedLeadIds,
      sourceReferences,
    };
  }

  async runOverpassDiscovery(params: {
    organisationId: string;
    campaignId: string;
    actorId: string;
    locationOverride?: string;
    categoryOverride?: string;
    keywordsOverride?: string;
    maxRecordsOverride?: number;
    offset?: number;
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
        offset: params.offset,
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

      const totalRejected =
        (result.metadata.rejectedCount || 0) + persisted.rejectedCount;
      const combinedRejectedReasons: Record<string, number> = {
        ...(result.metadata.rejectedReasons || {}),
      };
      for (const [k, v] of Object.entries(persisted.rejectedReasons)) {
        combinedRejectedReasons[k] = (combinedRejectedReasons[k] || 0) + v;
      }

      await jobRunner.markCompleted(params.organisationId, job.id, {
        resultsCount: result.records.length,
        savedCount: persisted.savedCount,
        duplicateCount: persisted.duplicateCount,
      });

      const updatedJob = await this.db.getDoc<DiscoveryJob>('research_jobs', job.id);

      let message = '';
      if (result.records.length === 0) {
        message = `OpenStreetMap returned 0 verified matching businesses in "${location}" for category "${category}". No placeholder or dummy data was substituted. Try widening your location, checking another category, or uploading a CSV.`;
      } else if (kept.length === 0) {
        message = `Found ${result.records.length} real OpenStreetMap businesses, but all were filtered out by campaign rules (website required: ${Boolean(campaign.website_available_only)}, phone required: ${Boolean(campaign.phone_available_only)}${campaign.locality_filter ? `, locality filter: "${campaign.locality_filter}"` : ''}).`;
      } else if (persisted.savedCount === 0 && persisted.duplicateCount > 0) {
        message = `Found ${result.records.length} real OpenStreetMap business(es), and all were already saved in your organisation (${persisted.duplicateCount} duplicate(s) skipped).`;
      } else {
        message = `Retrieved ${result.records.length} real OpenStreetMap business(es) and saved ${persisted.savedCount} new lead(s) to "${campaign.name}" (${persisted.duplicateCount} duplicate(s) skipped${totalRejected > 0 ? `, ${totalRejected} incomplete/inactive source record(s) rejected` : ''}).`;
      }

      console.log(`[DiscoveryService] Completed runOverpassDiscovery:`, {
        campaignId: campaign.id,
        savedCount: persisted.savedCount,
        discoveredCount: result.records.length,
        rejectedCount: totalRejected,
        duplicateCount: persisted.duplicateCount,
        filteredOutCount: filteredOut,
        usedMirror: result.metadata.usedMirror,
      });

      return {
        job: updatedJob || job,
        providerName: result.providerName,
        resolvedArea: result.metadata.resolvedArea,
        discoveredCount: result.records.length,
        rejectedCount: totalRejected,
        rejectedReasons: combinedRejectedReasons,
        filteredOutCount: filteredOut,
        savedCount: persisted.savedCount,
        duplicateCount: persisted.duplicateCount,
        phoneNoticeCount: persisted.phoneNoticeCount,
        websitesVerifiedCount: persisted.websitesVerifiedCount,
        savedLeadIds: persisted.savedLeadIds,
        sourceReferences: persisted.sourceReferences,
        message,
        diagnosticDetails: {
          usedMirror: result.metadata.usedMirror,
          cacheHit: result.metadata.cacheHit,
          queryDurationMs: result.metadata.queryDurationMs,
          campaignId: campaign.id,
          location,
          category,
          rawElementsFromSource: result.metadata.rawElementsCount,
          rawDiscovered: result.records.length,
          rejected: totalRejected,
          filteredByRules: filteredOut,
          saved: persisted.savedCount,
          duplicates: persisted.duplicateCount,
        },
      };
    } catch (err) {
      const msg = err instanceof Error ? err.message : 'Discovery run failed.';
      const errMeta = err as {
        status?: number;
        firestoreOperation?: string;
        firestoreCollection?: string;
        firestoreDocPath?: string;
        firestoreDatabaseId?: string;
      };
      console.error('[DiscoveryService] runOverpassDiscovery failed:', {
        campaignId: campaign.id,
        organisationId: params.organisationId,
        jobId: job.id,
        status: errMeta?.status || 500,
        firestoreOperation: errMeta?.firestoreOperation || null,
        firestoreCollection: errMeta?.firestoreCollection || null,
        firestoreDocPath: errMeta?.firestoreDocPath || null,
        firestoreDatabaseId: errMeta?.firestoreDatabaseId || null,
        message: msg,
      });
      if (!params.existingJobId && !msg.includes('cancelled')) {
        await jobRunner.markFailed(params.organisationId, job.id, msg).catch((markErr) => {
          console.error('[DiscoveryService] Failed to mark research job as failed:', {
            jobId: job.id,
            message: markErr instanceof Error ? markErr.message : String(markErr),
          });
        });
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
        rejectedCount: parsedCsv.invalidRows.length + persisted.rejectedCount,
        rejectedReasons: persisted.rejectedReasons,
        filteredOutCount: filteredOut,
        savedCount: persisted.savedCount,
        duplicateCount: persisted.duplicateCount,
        phoneNoticeCount: persisted.phoneNoticeCount,
        websitesVerifiedCount: persisted.websitesVerifiedCount,
        savedLeadIds: persisted.savedLeadIds,
        sourceReferences: persisted.sourceReferences,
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
