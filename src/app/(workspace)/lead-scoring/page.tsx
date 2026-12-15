'use client';

import React, { useCallback, useEffect, useState } from 'react';
import Link from 'next/link';
import { Award } from 'lucide-react';
import { Badge } from '@/components/ui/badge';
import { Button } from '@/components/ui/button';
import { Card, CardContent } from '@/components/ui/card';
import { EmptyState } from '@/components/ui/empty-state';
import { PageHeader } from '@/components/ui/page-header';
import { Tabs } from '@/components/ui/tabs';
import { SCORE_DISCLAIMER } from '@/lib/constants';
import { useAuth } from '@/hooks/useAuth';
import { useOrgRealtime } from '@/hooks/useOrgRealtime';
import { apiFetch, readApiJson } from '@/lib/firebase/apiFetch';
import type { Campaign, Lead } from '@/types/domain';

export default function LeadScoringPage() {
  const { firebaseConfigured, user } = useAuth();
  const [leads, setLeads] = useState<Lead[]>([]);
  const [campaigns, setCampaigns] = useState<Campaign[]>([]);
  const [band, setBand] = useState('all');
  const [meetsThresholdOnly, setMeetsThresholdOnly] = useState(false);
  const [loading, setLoading] = useState(true);

  const loadLeads = useCallback(async () => {
    if (!firebaseConfigured || !user || !user.emailVerified) {
      setLoading(false);
      return;
    }
    try {
      const [lRes, cRes] = await Promise.all([
        apiFetch('/api/leads', { cache: 'no-store' }),
        apiFetch('/api/campaigns', { cache: 'no-store' }),
      ]);
      const [{ data }, { data: cData }] = await Promise.all([
        readApiJson<{ leads?: Lead[] }>(lRes),
        readApiJson<{ campaigns?: Campaign[] }>(cRes),
      ]);
      if (lRes.ok && data?.leads) {
        setLeads(data.leads);
      }
      if (cRes.ok && cData?.campaigns) {
        setCampaigns(cData.campaigns);
      }
    } finally {
      setLoading(false);
    }
  }, [firebaseConfigured, user]);

  useEffect(() => {
    void loadLeads();
  }, [loadLeads]);

  useOrgRealtime(['leads', 'ai_reports'], () => {
    void loadLeads();
  });

  const campaignMinScoreMap = new Map<string, number>();
  for (const c of campaigns) {
    if (c.min_score_filter != null) {
      campaignMinScoreMap.set(c.id, c.min_score_filter);
    }
  }

  const scoredLeads = leads
    .filter((l) => Boolean(l.latest_analysis))
    .filter((l) => band === 'all' || l.latest_analysis?.priority_band === band)
    .filter((l) => {
      if (!meetsThresholdOnly) return true;
      const minScore = campaignMinScoreMap.get(l.campaign_id);
      if (minScore == null) return true;
      return (l.latest_analysis?.score || 0) >= minScore;
    })
    .sort((a, b) => (b.latest_analysis?.score || 0) - (a.latest_analysis?.score || 0));

  return (
    <div className="space-y-6">
      <PageHeader
        title="Transparent Lead Scoring"
        description="5-factor research priority scoring (0–100) across category fit, website opportunity, TechSpire service fit, contact evidence, and info currency."
      />

      <div className="rounded-lg border border-slate-200 bg-white px-4 py-3 text-xs text-slate-600">
        {SCORE_DISCLAIMER}
      </div>

      <div className="flex flex-wrap items-center justify-between gap-3">
        <Tabs
          value={band}
          onChange={setBand}
          tabs={[
            { id: 'all', label: 'All Scored Leads' },
            { id: 'high', label: 'High Priority (80–100)' },
            { id: 'medium', label: 'Medium Priority (60–79)' },
            { id: 'low', label: 'Low Priority (<60)' },
          ]}
        />
        {campaignMinScoreMap.size > 0 && (
          <label className="flex items-center gap-2 text-xs text-slate-700 cursor-pointer rounded-lg border border-slate-200 bg-white px-3 py-2">
            <input
              type="checkbox"
              checked={meetsThresholdOnly}
              onChange={(e) => setMeetsThresholdOnly(e.target.checked)}
            />
            <span>Meets campaign min-score filter</span>
          </label>
        )}
      </div>

      {loading ? (
        <Card className="h-48 animate-pulse bg-slate-100" />
      ) : scoredLeads.length === 0 ? (
        <EmptyState
          icon={Award}
          title="No scored leads in this band"
          description="Run Gemini AI Research on your saved leads to generate transparent 5-factor priority scores."
          action={
            <Link href="/ai-research">
              <Button>Open AI Research</Button>
            </Link>
          }
        />
      ) : (
        <div className="space-y-4">
          {scoredLeads.map((lead) => {
            const a = lead.latest_analysis!;
            const b = a.score_breakdown;
            return (
              <Card key={lead.id}>
                <CardContent className="p-5 space-y-4">
                  <div className="flex flex-col sm:flex-row sm:items-center justify-between gap-3">
                    <div>
                      <Link
                        href={`/leads/${lead.id}`}
                        className="font-display text-base font-semibold text-slate-900 hover:text-indigo-600"
                      >
                        {lead.business_name}
                      </Link>
                      <p className="text-xs text-slate-500">
                        {lead.category} &middot; {lead.city || 'No city'}
                      </p>
                    </div>
                    <div className="flex items-center gap-2">
                      <Badge
                        variant={
                          a.priority_band === 'high'
                            ? 'success'
                            : a.priority_band === 'medium'
                            ? 'default'
                            : 'secondary'
                        }
                      >
                        {a.score}/100 ({a.priority_band.toUpperCase()})
                      </Badge>
                      <Link href={`/leads/${lead.id}`}>
                        <Button size="sm" variant="outline">
                          Inspect Lead
                        </Button>
                      </Link>
                    </div>
                  </div>

                  <div className="grid grid-cols-1 sm:grid-cols-5 gap-2 text-xs">
                    {[
                      ['Category Fit', b.category_fit],
                      ['Website Opp.', b.website_opportunity],
                      ['Service Opp.', b.service_opportunity],
                      ['Contact Evidence', b.contact_evidence],
                      ['Info Currency', b.info_currency],
                    ].map(([label, factor]) => {
                      const f = factor as { score: number; max: number; reason: string };
                      return (
                        <div key={String(label)} className="rounded-lg bg-slate-50 border border-slate-200 p-2.5">
                          <div className="flex justify-between font-semibold text-slate-900">
                            <span>{String(label)}</span>
                            <span>
                              {f.score}/{f.max}
                            </span>
                          </div>
                          <p className="text-[11px] text-slate-500 mt-1 line-clamp-2">{f.reason}</p>
                        </div>
                      );
                    })}
                  </div>
                </CardContent>
              </Card>
            );
          })}
        </div>
      )}
    </div>
  );
}
