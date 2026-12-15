import type { SupabaseClient } from '@supabase/supabase-js';
import type { Activity, Campaign, DashboardMetrics, Lead } from '@/types/domain';

export class DashboardService {
  constructor(private readonly supabase: SupabaseClient) {}

  async getMetrics(organisationId: string): Promise<DashboardMetrics> {
    const [
      { data: campaignsData },
      { data: leadsData },
      { data: auditsData },
      { data: analysesData },
      { data: pitchesData },
      { data: followupsData },
      { data: dealsData },
      { data: activitiesData },
    ] = await Promise.all([
      this.supabase
        .from('campaigns')
        .select('id, name, status, location, category')
        .eq('organisation_id', organisationId),
      this.supabase
        .from('leads')
        .select('id, campaign_id, category, city, country, pipeline_stage')
        .eq('organisation_id', organisationId),
      this.supabase
        .from('website_audits')
        .select('lead_id')
        .eq('organisation_id', organisationId),
      this.supabase
        .from('ai_analyses')
        .select('lead_id, priority_band, created_at')
        .eq('organisation_id', organisationId)
        .order('created_at', { ascending: false }),
      this.supabase
        .from('sales_pitches')
        .select('id')
        .eq('organisation_id', organisationId),
      this.supabase
        .from('followups')
        .select('id, status')
        .eq('organisation_id', organisationId)
        .in('status', ['due', 'overdue']),
      this.supabase
        .from('deals')
        .select('id, stage, value')
        .eq('organisation_id', organisationId),
      this.supabase
        .from('activities')
        .select('*')
        .eq('organisation_id', organisationId)
        .order('created_at', { ascending: false })
        .limit(12),
    ]);

    const campaigns = (campaignsData || []) as Array<
      Pick<Campaign, 'id' | 'name' | 'status' | 'location' | 'category'>
    >;
    const leads = (leadsData || []) as Array<
      Pick<Lead, 'id' | 'campaign_id' | 'category' | 'city' | 'country' | 'pipeline_stage'>
    >;

    const auditedLeadIds = new Set((auditsData || []).map((a) => a.lead_id as string));

    // Latest analysis priority per lead
    const latestPriorityByLead = new Map<string, string>();
    for (const row of analysesData || []) {
      const leadId = row.lead_id as string;
      if (!latestPriorityByLead.has(leadId)) {
        latestPriorityByLead.set(leadId, row.priority_band as string);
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

    const deals = (dealsData || []) as Array<{ id: string; stage: string; value: number }>;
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
      pitches_generated: (pitchesData || []).length,
      followups_due: (followupsData || []).length,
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
      recent_activities: (activitiesData || []) as Activity[],
    };
  }
}
