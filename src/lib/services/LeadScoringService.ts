import { SCORE_BANDS, SCORE_DISCLAIMER } from '@/lib/constants';
import { normalizeComparableText } from '@/lib/utils/normalization';
import type {
  Campaign,
  Lead,
  PriorityBand,
  ScoreBreakdown,
  WebsiteAudit,
} from '@/types/domain';

export function getPriorityBand(score: number): PriorityBand {
  if (score >= SCORE_BANDS.HIGH_MIN) return 'high';
  if (score >= SCORE_BANDS.MEDIUM_MIN) return 'medium';
  return 'low';
}

export class LeadScoringService {
  /**
   * Computes a transparent 0-100 research priority score using exact 5-factor weights:
   * - Target category fit: 0-20
   * - Website opportunity with evidence: 0-25
   * - TechSpire service opportunity with evidence: 0-25
   * - Contact availability & evidence: 0-15
   * - Public info currency/usability: 0-15
   */
  static computeScore(params: {
    lead: Lead;
    campaign: Campaign;
    audit?: WebsiteAudit | null;
    aiOpportunitiesCount?: number;
  }): ScoreBreakdown {
    const { lead, campaign, audit, aiOpportunitiesCount = 0 } = params;

    // 1. Target category fit (0-20)
    const leadCat = normalizeComparableText(lead.category);
    const campCat = normalizeComparableText(campaign.category);
    let categoryScore = 10;
    let categoryReason = 'Partial match to campaign category.';
    if (leadCat && campCat && (leadCat === campCat || leadCat.includes(campCat) || campCat.includes(leadCat))) {
      categoryScore = 20;
      categoryReason = `Matches campaign target category "${campaign.category}".`;
    }

    // 2. Website opportunity with evidence (0-25)
    let websiteScore = 5;
    let websiteReason = 'Website has not been audited yet.';
    if (!lead.website_url) {
      websiteScore = 22;
      websiteReason = 'No public website listed; clear foundational digital opportunity.';
    } else if (audit) {
      const oppFindings = (audit.findings || []).filter(
        (f) => f.severity === 'opportunity' || f.severity === 'warning'
      );
      if (audit.site_status === 'unreachable') {
        websiteScore = 20;
        websiteReason = 'Listed website is currently unreachable, indicating technical opportunity.';
      } else if (oppFindings.length >= 2) {
        websiteScore = 25;
        websiteReason = `${oppFindings.length} evidence-backed website gaps detected (e.g. ${oppFindings[0]?.title}).`;
      } else if (oppFindings.length === 1) {
        websiteScore = 17;
        websiteReason = `1 website improvement opportunity found: ${oppFindings[0]?.title}.`;
      } else {
        websiteScore = 10;
        websiteReason = 'Website is active with standard contact/booking elements present.';
      }
    }

    // 3. TechSpire service opportunity with evidence (0-25)
    let serviceScore = 8;
    let serviceReason = `Campaign targets ${campaign.services.join(', ')}.`;
    if (audit) {
      const ext = audit.extracted_content;
      let signals = 0;
      if (!ext.has_booking_link) signals++;
      if (!ext.has_contact_form) signals++;
      if (!ext.has_ssl) signals++;
      if (aiOpportunitiesCount > 0) signals++;

      serviceScore = Math.min(25, 10 + signals * 4);
      serviceReason = `Identified ${signals} digital workflow/service signal(s) aligned with TechSpire offerings.`;
    } else if (!lead.website_url) {
      serviceScore = 20;
      serviceReason = 'Missing website aligns directly with TechSpire Web Design & Lead Capture services.';
    }

    // 4. Contact availability and evidence (0-15)
    let contactScore = 0;
    const contactParts: string[] = [];
    if (lead.public_phone) {
      contactScore += 7;
      contactParts.push('public phone');
    }
    if (lead.public_email) {
      contactScore += 5;
      contactParts.push('public email');
    }
    if (audit?.extracted_content?.phones_found?.length || audit?.extracted_content?.emails_found?.length) {
      contactScore += 3;
      contactParts.push('verified on website');
    }
    contactScore = Math.min(15, contactScore);
    const contactReason =
      contactParts.length > 0
        ? `Available evidence: ${contactParts.join(', ')}.`
        : 'No public phone or email verified yet.';

    // 5. Public info currency / usability (0-15)
    let infoScore = 0;
    if (lead.address || lead.city) infoScore += 5;
    if (lead.website_url) infoScore += 5;
    if (audit && audit.pages_checked.some((p) => p.reachable)) infoScore += 5;
    infoScore = Math.min(15, infoScore);
    const infoReason =
      infoScore >= 12
        ? 'Complete public address, active domain, and reachable site content.'
        : 'Partial public listing information available.';

    const total = categoryScore + websiteScore + serviceScore + contactScore + infoScore;

    return {
      category_fit: { score: categoryScore, max: 20, reason: categoryReason },
      website_opportunity: { score: websiteScore, max: 25, reason: websiteReason },
      service_opportunity: { score: serviceScore, max: 25, reason: serviceReason },
      contact_evidence: { score: contactScore, max: 15, reason: contactReason },
      info_currency: { score: infoScore, max: 15, reason: infoReason },
      total,
      priority_band: getPriorityBand(total),
      disclaimer: SCORE_DISCLAIMER,
    };
  }
}
