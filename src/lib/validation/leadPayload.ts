import type { LeadVerificationStatus, LeadStatus, PipelineStage } from '@/types/domain';
import { PIPELINE_STAGES } from '@/lib/constants';
import {
  normalizeDomain,
  normalizePhone,
  normalizeWebsiteUrl,
} from '@/lib/utils/normalization';

export const VALID_ENTITY_ID_RE = /^[a-zA-Z0-9_-]{1,160}$/;

export const LEAD_REQUIRED_CREATE_KEYS = [
  'organisation_id',
  'campaign_id',
  'business_name',
  'category',
  'status',
  'pipeline_stage',
] as const;

export const LEAD_ALLOWED_CREATE_KEYS = new Set<string>([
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

export const VALID_LEAD_STATUSES: ReadonlySet<LeadStatus> = new Set([
  'new',
  'reviewed',
  'skipped',
]);

export const VALID_PIPELINE_STAGE_SET: ReadonlySet<string> = new Set(PIPELINE_STAGES);

export const VALID_VERIFICATION_STATUSES: ReadonlySet<LeadVerificationStatus> = new Set([
  'source_listed',
  'website_verified',
  'website_unverified',
  'website_not_found',
  'contact_verified',
  'insufficient_evidence',
]);

export interface LeadCreateValidationResult {
  ok: boolean;
  violations: string[];
  missingRequiredKeys: string[];
  unexpectedKeys: string[];
  invalidFields: string[];
}

export interface CanonicalLeadBuildInput {
  organisationId: string;
  campaignId: string;
  businessId?: string | null;
  businessName: string;
  category?: string;
  address?: string | null;
  locality?: string | null;
  city?: string | null;
  state?: string | null;
  country?: string | null;
  websiteUrl?: string | null;
  normalizedDomain?: string | null;
  publicPhone?: string | null;
  normalizedPhone?: string | null;
  publicEmail?: string | null;
  sourceProvider?: string | null;
  sourceRecordId?: string | null;
  sourceUrl?: string | null;
  sourceVerifiedAt?: string | null;
  latitude?: number | null;
  longitude?: number | null;
  verificationStatus?: LeadVerificationStatus | null;
  websiteConfidence?: number | null;
  websiteDiscoverySource?: string | null;
  websiteVerifiedAt?: string | null;
  status?: LeadStatus;
  pipelineStage?: PipelineStage;
  notes?: string | null;
  ownerId?: string | null;
  serviceInterest?: string | null;
  dealValue?: number | null;
  lostReason?: string | null;
  lastActivityAt?: string | null;
  nextFollowupAt?: string | null;
}

export interface CanonicalBusinessBuildInput {
  organisationId: string;
  campaignId: string;
  businessName: string;
  category?: string;
  address?: string | null;
  locality?: string | null;
  city?: string | null;
  state?: string | null;
  country?: string | null;
  websiteUrl?: string | null;
  normalizedDomain?: string | null;
  publicPhone?: string | null;
  normalizedPhone?: string | null;
  publicEmail?: string | null;
  sourceName?: string | null;
  sourceUrl?: string | null;
  sourceIdentifier?: string | null;
  evidenceType?: string | null;
}

function clampOptionalString(
  value: unknown,
  maxLen: number
): string | null {
  if (typeof value !== 'string') return null;
  const trimmed = value.trim();
  if (!trimmed) return null;
  return trimmed.slice(0, maxLen);
}

function clampEmptyableString(
  value: unknown,
  maxLen: number
): string {
  if (typeof value !== 'string') return '';
  return value.trim().slice(0, maxLen);
}

function clampFiniteNumber(
  value: unknown,
  minVal: number,
  maxVal: number
): number | null {
  if (typeof value !== 'number' || !Number.isFinite(value)) return null;
  if (value < minVal || value > maxVal) return null;
  return value;
}

export function buildCanonicalBusinessCreatePayload(
  input: CanonicalBusinessBuildInput
): Record<string, unknown> {
  const safeName = (input.businessName || '').trim().slice(0, 200);
  const safeCategory = (input.category || 'General Business').trim().slice(0, 120) || 'General Business';
  const normalizedWebsite = input.websiteUrl
    ? normalizeWebsiteUrl(input.websiteUrl) || clampOptionalString(input.websiteUrl, 500)
    : null;
  const resolvedWebsite = normalizedWebsite ? normalizedWebsite.slice(0, 500) : null;
  const domainRaw =
    input.normalizedDomain !== undefined
      ? clampOptionalString(input.normalizedDomain, 255)
      : normalizeDomain(resolvedWebsite);
  const resolvedDomain = domainRaw ? domainRaw.slice(0, 255) : null;
  const phoneRaw =
    input.normalizedPhone !== undefined
      ? clampOptionalString(input.normalizedPhone, 60)
      : normalizePhone(input.publicPhone);
  const resolvedNormalizedPhone = phoneRaw ? phoneRaw.slice(0, 60) : null;

  return {
    organisation_id: (input.organisationId || '').trim(),
    campaign_id: (input.campaignId || '').trim(),
    business_name: safeName,
    category: safeCategory,
    address: clampEmptyableString(input.address, 300),
    locality: clampEmptyableString(input.locality, 120),
    city: clampEmptyableString(input.city, 120),
    state: clampEmptyableString(input.state, 120),
    country: clampEmptyableString(input.country, 100),
    website_url: resolvedWebsite,
    normalized_domain: resolvedDomain,
    public_phone: clampOptionalString(input.publicPhone, 60),
    normalized_phone: resolvedNormalizedPhone,
    public_email: clampOptionalString(input.publicEmail, 160),
    source_name: (input.sourceName || 'Manual Entry').trim().slice(0, 120) || 'Manual Entry',
    source_url: clampOptionalString(input.sourceUrl, 500),
    source_identifier: clampOptionalString(input.sourceIdentifier, 200),
    evidence_type: (input.evidenceType || 'directory_listing').trim().slice(0, 80) || 'directory_listing',
  };
}

export function buildCanonicalLeadCreatePayload(
  input: CanonicalLeadBuildInput
): Record<string, unknown> {
  const nowIso = new Date().toISOString().slice(0, 64);
  const safeName = (input.businessName || '').trim().slice(0, 200);
  const safeCategory = (input.category || 'General Business').trim().slice(0, 120) || 'General Business';

  const normalizedWebsite = input.websiteUrl
    ? normalizeWebsiteUrl(input.websiteUrl) || clampOptionalString(input.websiteUrl, 500)
    : null;
  const resolvedWebsite = normalizedWebsite ? normalizedWebsite.slice(0, 500) : null;

  const domainRaw =
    input.normalizedDomain !== undefined
      ? clampOptionalString(input.normalizedDomain, 255)
      : normalizeDomain(resolvedWebsite);
  const resolvedDomain = domainRaw ? domainRaw.slice(0, 255) : null;

  const phoneRaw =
    input.normalizedPhone !== undefined
      ? clampOptionalString(input.normalizedPhone, 60)
      : normalizePhone(input.publicPhone);
  const resolvedNormalizedPhone = phoneRaw ? phoneRaw.slice(0, 60) : null;

  const status: LeadStatus =
    input.status && VALID_LEAD_STATUSES.has(input.status) ? input.status : 'new';
  const pipelineStage: PipelineStage =
    input.pipelineStage && VALID_PIPELINE_STAGE_SET.has(input.pipelineStage)
      ? input.pipelineStage
      : 'New';

  const verificationStatus: LeadVerificationStatus =
    input.verificationStatus && VALID_VERIFICATION_STATUSES.has(input.verificationStatus)
      ? input.verificationStatus
      : resolvedWebsite
      ? 'website_unverified'
      : 'website_not_found';

  return {
    organisation_id: (input.organisationId || '').trim(),
    campaign_id: (input.campaignId || '').trim(),
    business_id: clampOptionalString(input.businessId, 160),
    business_name: safeName,
    category: safeCategory,
    address: clampEmptyableString(input.address, 300),
    locality: clampEmptyableString(input.locality, 120),
    city: clampEmptyableString(input.city, 120),
    state: clampEmptyableString(input.state, 120),
    country: clampEmptyableString(input.country, 100),
    website_url: resolvedWebsite,
    normalized_domain: resolvedDomain,
    public_phone: clampOptionalString(input.publicPhone, 60),
    normalized_phone: resolvedNormalizedPhone,
    public_email: clampOptionalString(input.publicEmail, 160),
    source_provider: clampOptionalString(input.sourceProvider, 80),
    source_record_id: clampOptionalString(input.sourceRecordId, 200),
    source_url: clampOptionalString(input.sourceUrl, 500),
    source_verified_at: clampOptionalString(input.sourceVerifiedAt ?? nowIso, 64),
    latitude: clampFiniteNumber(input.latitude, -90, 90),
    longitude: clampFiniteNumber(input.longitude, -180, 180),
    verification_status: verificationStatus,
    website_confidence: clampFiniteNumber(input.websiteConfidence, 0, 100),
    website_discovery_source: clampOptionalString(input.websiteDiscoverySource, 80),
    website_verified_at: clampOptionalString(input.websiteVerifiedAt, 64),
    status,
    pipeline_stage: pipelineStage,
    notes: clampEmptyableString(input.notes, 5000),
    owner_id: clampOptionalString(input.ownerId, 160),
    service_interest: clampEmptyableString(input.serviceInterest, 200),
    deal_value: clampFiniteNumber(input.dealValue, 0, 1_000_000_000),
    lost_reason: clampEmptyableString(input.lostReason, 500),
    last_activity_at: clampOptionalString(input.lastActivityAt ?? nowIso, 64),
    next_followup_at: clampOptionalString(input.nextFollowupAt, 64),
  };
}

export function validateLeadCreatePayloadShape(
  payload: Record<string, unknown>
): LeadCreateValidationResult {
  const missingRequiredKeys: string[] = [];
  const unexpectedKeys: string[] = [];
  const invalidFields: string[] = [];

  for (const reqKey of LEAD_REQUIRED_CREATE_KEYS) {
    if (!(reqKey in payload) || payload[reqKey] === undefined || payload[reqKey] === null) {
      missingRequiredKeys.push(reqKey);
    }
  }
  for (const key of Object.keys(payload)) {
    if (!LEAD_ALLOWED_CREATE_KEYS.has(key)) {
      unexpectedKeys.push(key);
    }
  }

  if (typeof payload.organisation_id !== 'string' || !VALID_ENTITY_ID_RE.test(payload.organisation_id)) {
    invalidFields.push('invalid_id:organisation_id');
  }
  if (typeof payload.campaign_id !== 'string' || !VALID_ENTITY_ID_RE.test(payload.campaign_id)) {
    invalidFields.push('invalid_id:campaign_id');
  }
  if (
    payload.id !== undefined &&
    (typeof payload.id !== 'string' || !VALID_ENTITY_ID_RE.test(payload.id))
  ) {
    invalidFields.push('invalid_id:id');
  }
  if (
    typeof payload.business_name !== 'string' ||
    payload.business_name.length < 1 ||
    payload.business_name.length > 200
  ) {
    invalidFields.push('invalid_string:business_name');
  }
  if (
    typeof payload.category !== 'string' ||
    payload.category.length < 1 ||
    payload.category.length > 120
  ) {
    invalidFields.push('invalid_string:category');
  }

  const stringBounds: Array<[string, number]> = [
    ['business_id', 160],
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
    ['owner_id', 160],
    ['service_interest', 200],
    ['lost_reason', 500],
    ['last_activity_at', 64],
    ['next_followup_at', 64],
  ];
  for (const [key, maxLen] of stringBounds) {
    const val = payload[key];
    if (val !== undefined && val !== null) {
      if (typeof val !== 'string' || val.length > maxLen) {
        invalidFields.push(`invalid_optional_string:${key}`);
      }
    }
  }

  const checkNum = (key: string, minVal: number, maxVal: number) => {
    const val = payload[key];
    if (val !== undefined && val !== null) {
      if (typeof val !== 'number' || !Number.isFinite(val) || val < minVal || val > maxVal) {
        invalidFields.push(`invalid_number:${key}`);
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
    !VALID_VERIFICATION_STATUSES.has(payload.verification_status as LeadVerificationStatus)
  ) {
    invalidFields.push('invalid_enum:verification_status');
  }
  if (!VALID_LEAD_STATUSES.has(payload.status as LeadStatus)) {
    invalidFields.push('invalid_enum:status');
  }
  if (!VALID_PIPELINE_STAGE_SET.has(String(payload.pipeline_stage))) {
    invalidFields.push('invalid_enum:pipeline_stage');
  }

  const violations = [
    ...missingRequiredKeys.map((k) => `missing_required_key:${k}`),
    ...unexpectedKeys.map((k) => `disallowed_key:${k}`),
    ...invalidFields,
  ];

  return {
    ok: violations.length === 0,
    violations,
    missingRequiredKeys,
    unexpectedKeys,
    invalidFields,
  };
}
