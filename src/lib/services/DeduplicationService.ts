import type { SupabaseClient } from '@supabase/supabase-js';
import {
  normalizeComparableText,
  normalizeDomain,
  normalizePhone,
} from '@/lib/utils/normalization';
import type { DiscoveredBusinessRecord, Lead } from '@/types/domain';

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
    existingSourceKeys: Map<string, string> // `${source_name}::${source_identifier}` -> lead_id
  ): DeduplicationMatchResult {
    const reasons: string[] = [];

    // 1. Exact source identifier match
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
    supabase: SupabaseClient,
    organisationId: string,
    decisionId: string,
    actorId: string
  ): Promise<{ restoredLeadId: string }> {
    const { data: decision, error } = await supabase
      .from('duplicate_decisions')
      .select('*')
      .eq('id', decisionId)
      .eq('organisation_id', organisationId)
      .maybeSingle();

    if (error || !decision) {
      throw new Error('Duplicate decision record not found.');
    }

    if (decision.decision === 'undone') {
      throw new Error('This duplicate merge has already been undone.');
    }

    const payload = decision.duplicate_payload as Partial<DiscoveredBusinessRecord>;
    const normalizedDomain = normalizeDomain(payload.website_url);
    const normalizedPhone = normalizePhone(payload.public_phone);

    const { data: createdLead, error: insertErr } = await supabase
      .from('leads')
      .insert({
        organisation_id: organisationId,
        campaign_id: decision.campaign_id,
        business_name: payload.business_name || 'Restored Business',
        category: payload.category || 'General Business',
        address: payload.address || '',
        locality: payload.locality || '',
        city: payload.city || '',
        state: payload.state || '',
        country: payload.country || '',
        website_url: payload.website_url || null,
        normalized_domain: normalizedDomain,
        public_phone: payload.public_phone || null,
        normalized_phone: normalizedPhone,
        public_email: payload.public_email || null,
        status: 'new',
        pipeline_stage: 'New',
        notes: 'Restored by undoing duplicate merge.',
      })
      .select('id')
      .single();

    if (insertErr || !createdLead) {
      throw new Error(insertErr?.message || 'Failed to restore lead from duplicate decision.');
    }

    if (payload.source_name) {
      await supabase.from('lead_sources').insert({
        organisation_id: organisationId,
        lead_id: createdLead.id,
        source_name: payload.source_name,
        source_url: payload.source_url || null,
        source_identifier: null, // avoid conflict with existing source identifier on primary
        evidence_type: payload.evidence_type || 'restored_duplicate',
      });
    }

    await supabase
      .from('duplicate_decisions')
      .update({ decision: 'undone', undone_at: new Date().toISOString() })
      .eq('id', decisionId)
      .eq('organisation_id', organisationId);

    await supabase.from('activities').insert({
      organisation_id: organisationId,
      campaign_id: decision.campaign_id,
      lead_id: createdLead.id,
      activity_type: 'duplicate_undone',
      description: `Restored "${payload.business_name || 'Lead'}" as a separate record.`,
      actor_id: actorId,
    });

    return { restoredLeadId: createdLead.id as string };
  }
}
