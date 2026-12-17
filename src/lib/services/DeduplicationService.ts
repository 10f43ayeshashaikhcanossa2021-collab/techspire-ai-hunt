import type { FirestoreRestClient } from '@/lib/firebase/firestoreRest';
import {
  normalizeComparableText,
  normalizeDomain,
  normalizePhone,
} from '@/lib/utils/normalization';
import {
  buildCanonicalBusinessCreatePayload,
  buildCanonicalLeadCreatePayload,
  validateLeadCreatePayloadShape,
} from '@/lib/validation/leadPayload';
import type { DiscoveredBusinessRecord, DuplicateDecision, Lead } from '@/types/domain';

export interface DeduplicationMatchResult {
  action: 'create_new' | 'merge_into_existing' | 'create_with_phone_notice';
  matchedLeadId?: string;
  reasons: string[];
}

export class DeduplicationService {
  /**
   * Pure deterministic matcher used both in-process and unit tests.
   * CRITICAL RULE: Never auto-merge solely on a shared phone number.
   */
  static evaluateCandidate(
    candidate: DiscoveredBusinessRecord,
    existingLeads: Array<
      Pick<
        Lead,
        | 'id'
        | 'business_name'
        | 'address'
        | 'city'
        | 'normalized_domain'
        | 'normalized_phone'
      >
    >,
    existingSourceKeys: Map<string, string>
  ): DeduplicationMatchResult {
    const reasons: string[] = [];

    if (candidate.source_identifier) {
      const sourceKey = `${candidate.source_name}::${candidate.source_identifier}`;
      const matchedId = existingSourceKeys.get(sourceKey);
      if (matchedId) {
        return {
          action: 'merge_into_existing',
          matchedLeadId: matchedId,
          reasons: ['exact_source_identifier'],
        };
      }
    }

    const candDomain = normalizeDomain(candidate.website_url);
    const candPhone = normalizePhone(candidate.public_phone);
    const candName = normalizeComparableText(candidate.business_name);
    const candAddress = normalizeComparableText(
      [candidate.address, candidate.city].filter(Boolean).join(' ')
    );

    let phoneOnlyLeadId: string | undefined;

    for (const lead of existingLeads) {
      const leadReasons: string[] = [];

      if (candDomain && lead.normalized_domain && candDomain === lead.normalized_domain) {
        leadReasons.push('normalized_website_domain');
      }

      const existingName = normalizeComparableText(lead.business_name);
      const existingAddress = normalizeComparableText(
        [lead.address, lead.city].filter(Boolean).join(' ')
      );

      if (candName && existingName && candName === existingName) {
        if (candAddress && existingAddress && candAddress === existingAddress) {
          leadReasons.push('normalized_name_and_address');
        } else if (!candAddress && !existingAddress) {
          leadReasons.push('normalized_business_name');
        }
      }

      if (candPhone && lead.normalized_phone && candPhone === lead.normalized_phone) {
        if (leadReasons.length > 0) {
          leadReasons.push('normalized_phone');
        } else {
          phoneOnlyLeadId = lead.id;
        }
      }

      if (leadReasons.length > 0) {
        return {
          action: 'merge_into_existing',
          matchedLeadId: lead.id,
          reasons: leadReasons,
        };
      }
    }

    if (phoneOnlyLeadId) {
      reasons.push('shared_phone_kept_separate');
      return {
        action: 'create_with_phone_notice',
        matchedLeadId: phoneOnlyLeadId,
        reasons,
      };
    }

    return {
      action: 'create_new',
      reasons: [],
    };
  }

  static async undoDecision(
    db: FirestoreRestClient,
    organisationId: string,
    decisionId: string,
    actorId: string
  ): Promise<{ restoredLeadId: string }> {
    const decision = await db.getDoc<DuplicateDecision>(
      'duplicate_decisions',
      decisionId
    );

    if (!decision || decision.organisation_id !== organisationId) {
      throw new Error('Duplicate decision record not found.');
    }

    if (decision.decision === 'undone') {
      throw new Error('This duplicate merge has already been undone.');
    }

    const payload = decision.duplicate_payload as Partial<DiscoveredBusinessRecord>;
    const normalizedDomain = normalizeDomain(payload.website_url);
    const normalizedPhone = normalizePhone(payload.public_phone);
    const nowIso = new Date().toISOString();

    const businessPayload = buildCanonicalBusinessCreatePayload({
      organisationId,
      campaignId: decision.campaign_id,
      businessName: payload.business_name || 'Restored Business',
      category: payload.category || 'General Business',
      address: payload.address,
      locality: payload.locality,
      city: payload.city,
      state: payload.state,
      country: payload.country,
      websiteUrl: payload.website_url,
      normalizedDomain,
      publicPhone: payload.public_phone,
      normalizedPhone,
      publicEmail: payload.public_email,
      sourceName: payload.source_name || 'Duplicate Restore',
      sourceUrl: payload.source_url,
      sourceIdentifier: payload.source_identifier || null,
      evidenceType: payload.evidence_type || 'restored_duplicate',
    });

    const business = await db.createDoc('businesses', businessPayload, { hasUpdatedAt: false });

    const leadPayload = buildCanonicalLeadCreatePayload({
      organisationId,
      campaignId: decision.campaign_id,
      businessId: business.id,
      businessName: payload.business_name || 'Restored Business',
      category: payload.category || 'General Business',
      address: payload.address,
      locality: payload.locality,
      city: payload.city,
      state: payload.state,
      country: payload.country,
      websiteUrl: payload.website_url,
      normalizedDomain,
      publicPhone: payload.public_phone,
      normalizedPhone,
      publicEmail: payload.public_email,
      sourceProvider: payload.source_provider || 'duplicate_restore',
      sourceRecordId: payload.source_identifier || null,
      sourceUrl: payload.source_url,
      sourceVerifiedAt: payload.source_verified_at || nowIso,
      latitude: payload.latitude ?? null,
      longitude: payload.longitude ?? null,
      verificationStatus: payload.verification_status || 'source_listed',
      websiteConfidence: payload.website_confidence ?? null,
      websiteDiscoverySource: payload.website_discovery_source ?? null,
      websiteVerifiedAt: payload.website_verified_at ?? null,
      status: 'new',
      pipelineStage: 'New',
      notes: 'Restored by undoing duplicate merge.',
      ownerId: null,
      serviceInterest: '',
      dealValue: null,
      lostReason: '',
      lastActivityAt: nowIso,
      nextFollowupAt: null,
    });

    const shapeCheck = validateLeadCreatePayloadShape(leadPayload);
    if (!shapeCheck.ok) {
      await db.deleteDoc('businesses', business.id).catch(() => null);
      throw new Error(`Restored lead payload invalid: ${shapeCheck.violations.join(', ')}`);
    }

    let createdLead: Lead;
    try {
      createdLead = await db.createDoc<Lead>('leads', leadPayload);
    } catch (err) {
      await db.deleteDoc('businesses', business.id).catch(() => null);
      throw err;
    }

    if (payload.source_name) {
      await db.createDoc(
        'research_evidence',
        {
          organisation_id: organisationId,
          lead_id: createdLead.id,
          business_id: business.id,
          evidence_kind: 'source',
          source_name: payload.source_name.slice(0, 120),
          source_url: payload.source_url ? payload.source_url.slice(0, 500) : null,
          source_identifier: null,
          evidence_type: (payload.evidence_type || 'restored_duplicate').slice(0, 80),
          collected_at: nowIso,
        },
        { hasUpdatedAt: false }
      );
    }

    await db.patchDoc(
      'duplicate_decisions',
      decisionId,
      {
        decision: 'undone',
        undone_at: nowIso,
      },
      { hasUpdatedAt: false }
    );

    await db.createDoc(
      'activities',
      {
        organisation_id: organisationId,
        campaign_id: decision.campaign_id,
        lead_id: createdLead.id,
        activity_type: 'duplicate_undone',
        description: `Restored "${payload.business_name || 'Lead'}" as a separate record.`,
        actor_id: actorId,
      },
      { hasUpdatedAt: false }
    );

    return { restoredLeadId: createdLead.id };
  }
}
