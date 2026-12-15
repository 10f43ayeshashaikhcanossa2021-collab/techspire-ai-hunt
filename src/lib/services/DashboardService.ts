import type { FirestoreRestClient } from '@/lib/firebase/firestoreRest';
import type { Activity, Campaign, DashboardMetrics, Deal, Followup, Lead } from '@/types/domain';

interface EvidenceDoc {
  id: string;
  lead_id: string;
  evidence_kind: string;
}

interface AiReportDoc {
  id: string;
  lead_id: string;
  priority_band: string;
  created_at: string;
}

export class DashboardService {
  constructor(private readonly db: FirestoreRestClient) {}

  async getMetrics(organisationId: string): Promise<DashboardMetrics> {
    const [
      campaigns,
      leads,
      evidenceDocs,
      aiReports,
      pitches,
      followups,
      deals,
      activities,
    ] = await Promise.all([
      this.db.listByOrg<Campaign>('campaigns', organisationId),
      this.db.listByOrg<Lead>('leads', organisationId),
      this.db.listByOrg<EvidenceDoc>('research_evidence', organisationId),
      this.db.listByOrg<AiReportDoc>('ai_reports', organisationId, {
        orderBy: { field: 'created_at', direction: 'desc' },
      }),
      this.db.listByOrg<{ id: string }>('pitch_drafts', organisationId),
      this.db.listByOrg<Followup>('follow_ups', organisationId),
      this.db.listByOrg<Deal>('deals', organisationId),
      this.db.listByOrg<Activity>('activities', organisationId, {
        orderBy: { field: 'created_at', direction: 'desc' },
      }),
    ]);

    const auditedLeadIds = new Set(
      evidenceDocs
        .filter((e) => e.evidence_kind === 'website_audit')
        .map((e) => e.lead_id)
    );

    const latestPriorityByLead = new Map<string, string>();
    for (const row of aiReports) {
      if (!latestPriorityByLead.has(row.lead_id)) {
        latestPriorityByLead.set(row.lead_id, row.priority_band);
      }
    }
    const priorities = Array.from(latestPriorityByLead.values());
    const highPriorityCount = priorities.filter((b) => b === 'high').length;
    const mediumPriorityCount = priorities.filter((b) => b === 'medium').length;
    const lowPriorityCount = priorities.filter((b) => b === 'low').length;

    const interestedCount = leads.filter((l) =>
      ['Interested', 'Meeting Scheduled', 'Proposal Shared', 'Won'].includes(
        l.pipeline_stage
      )
    ).length;

    const now = Date.now();
    const dueFollowupsCount = followups.filter((f) => {
      if (f.status === 'completed') return false;
      const dueMs = new Date(f.due_at).getTime();
      return f.status === 'due' || f.status === 'overdue' || dueMs < now;
    }).length;

    const wonDeals = deals.filter((d) => d.stage === 'Won').length;
    const lostDeals = deals.filter((d) => d.stage === 'Lost').length;
    const pipelineValue = deals
      .filter((d) => d.stage !== 'Lost')
      .reduce((acc, d) => acc + Number(d.value || 0), 0);

    const locationMap = new Map<string, number>();
    const categoryMap = new Map<string, number>();
    const stageMap = new Map<string, number>();
    const campaignLeadCountMap = new Map<string, number>();

    for (const l of leads) {
      const loc = l.city || l.country || 'Unspecified';
      locationMap.set(loc, (locationMap.get(loc) || 0) + 1);
      categoryMap.set(l.category, (categoryMap.get(l.category) || 0) + 1);
      stageMap.set(l.pipeline_stage, (stageMap.get(l.pipeline_stage) || 0) + 1);
      campaignLeadCountMap.set(
        l.campaign_id,
        (campaignLeadCountMap.get(l.campaign_id) || 0) + 1
      );
    }

    const sortTop = (map: Map<string, number>) =>
      Array.from(map.entries())
        .map(([label, count]) => ({ label, count }))
        .sort((a, b) => b.count - a.count)
        .slice(0, 6);

    return {
      total_campaigns: campaigns.length,
      active_campaigns: campaigns.filter((c) => c.status === 'active').length,
      businesses_discovered: leads.length,
      leads_researched: auditedLeadIds.size,
      high_priority_leads: highPriorityCount,
      medium_priority_leads: mediumPriorityCount,
      low_priority_leads: lowPriorityCount,
      pitches_generated: pitches.length,
      followups_due: dueFollowupsCount,
      interested_leads: interestedCount,
      won_deals: wonDeals,
      lost_deals: lostDeals,
      pipeline_value: pipelineValue,
      breakdowns: {
        by_location: sortTop(locationMap),
        by_category: sortTop(categoryMap),
        by_stage: sortTop(stageMap),
        by_campaign: campaigns
          .map((c) => ({
            id: c.id,
            name: c.name,
            status: c.status,
            lead_count: campaignLeadCountMap.get(c.id) || 0,
          }))
          .slice(0, 6),
      },
      recent_activities: activities.slice(0, 12),
    };
  }
}
