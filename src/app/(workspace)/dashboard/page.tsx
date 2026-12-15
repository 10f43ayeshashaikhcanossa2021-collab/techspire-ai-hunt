'use client';

import React, { useCallback, useEffect, useState } from 'react';
import Link from 'next/link';
import {
  Activity,
  Award,
  Briefcase,
  CalendarClock,
  CheckCircle2,
  FileText,
  FolderKanban,
  Globe,
  PlusCircle,
  Search,
  Sparkles,
  Star,
  TrendingUp,
  XCircle,
} from 'lucide-react';
import { Badge } from '@/components/ui/badge';
import { Button } from '@/components/ui/button';
import { Card, CardContent, CardHeader, CardTitle } from '@/components/ui/card';
import { EmptyState } from '@/components/ui/empty-state';
import { PageHeader } from '@/components/ui/page-header';
import { useAuth } from '@/hooks/useAuth';
import { useOrgRealtime } from '@/hooks/useOrgRealtime';
import { apiFetch, readApiJson } from '@/lib/firebase/apiFetch';
import { useToast } from '@/hooks/useToast';
import type { DashboardMetrics } from '@/types/domain';

const EMPTY_METRICS: DashboardMetrics = {
  total_campaigns: 0,
  active_campaigns: 0,
  businesses_discovered: 0,
  leads_researched: 0,
  high_priority_leads: 0,
  medium_priority_leads: 0,
  low_priority_leads: 0,
  pitches_generated: 0,
  followups_due: 0,
  interested_leads: 0,
  won_deals: 0,
  lost_deals: 0,
  pipeline_value: 0,
  breakdowns: {
    by_location: [],
    by_category: [],
    by_stage: [],
    by_campaign: [],
  },
  recent_activities: [],
};

export default function DashboardPage() {
  const { firebaseConfigured, user } = useAuth();
  const { toast } = useToast();
  const [metrics, setMetrics] = useState<DashboardMetrics>(EMPTY_METRICS);
  const [loading, setLoading] = useState(true);
  const [loadError, setLoadError] = useState<string | null>(null);

  const loadMetrics = useCallback(async () => {
    if (!firebaseConfigured || !user || !user.emailVerified) {
      setLoading(false);
      return;
    }

    try {
      const res = await apiFetch('/api/dashboard/stats', { cache: 'no-store' });
      const { data, errorMessage } = await readApiJson<{ metrics?: DashboardMetrics }>(res);
      if (!res.ok) {
        setLoadError(errorMessage || 'Failed to load dashboard statistics.');
        return;
      }
      setLoadError(null);
      if (data?.metrics) setMetrics(data.metrics);
    } catch (err) {
      const msg = err instanceof Error ? err.message : 'Unable to reach dashboard API.';
      setLoadError(msg);
      toast({ title: 'Dashboard load error', description: msg, variant: 'error' });
    } finally {
      setLoading(false);
    }
  }, [firebaseConfigured, user, toast]);

  useEffect(() => {
    void loadMetrics();
  }, [loadMetrics]);

  useOrgRealtime(
    ['campaigns', 'leads', 'research_evidence', 'ai_reports', 'pitch_drafts', 'activities', 'follow_ups', 'deals'],
    () => {
      void loadMetrics();
    }
  );

  const kpiCards = [
    { label: 'Total Campaigns', value: metrics.total_campaigns, href: '/campaigns', icon: FolderKanban },
    { label: 'Active Campaigns', value: metrics.active_campaigns, href: '/campaigns/monitor', icon: Activity },
    { label: 'Businesses Discovered', value: metrics.businesses_discovered, href: '/leads', icon: Search },
    { label: 'Leads Researched', value: metrics.leads_researched, href: '/website-audit', icon: Globe },
    { label: 'High-Priority Leads', value: metrics.high_priority_leads, href: '/lead-scoring', icon: Award },
    { label: 'Medium-Priority Leads', value: metrics.medium_priority_leads, href: '/lead-scoring', icon: Sparkles },
    { label: 'Low-Priority Leads', value: metrics.low_priority_leads, href: '/lead-scoring', icon: Award },
    { label: 'Pitches Generated', value: metrics.pitches_generated, href: '/sales-pitches', icon: FileText },
    { label: 'Follow-ups Due', value: metrics.followups_due, href: '/followups', icon: CalendarClock },
    { label: 'Interested Leads', value: metrics.interested_leads, href: '/interested-leads', icon: Star },
    { label: 'Won Deals', value: metrics.won_deals, href: '/deals', icon: CheckCircle2 },
    { label: 'Lost Deals', value: metrics.lost_deals, href: '/deals', icon: XCircle },
    {
      label: 'Pipeline Value',
      value: `$${metrics.pipeline_value.toLocaleString()}`,
      href: '/deals',
      icon: Briefcase,
    },
  ];

  return (
    <div className="space-y-6">
      <PageHeader
        title="Sales Intelligence Dashboard"
        description="Real-time overview across campaigns, business discovery, website research, AI scoring, personalised pitches, and manual CRM."
        actions={
          <>
            <Link href="/find-leads">
              <Button variant="outline">
                <Search className="w-4 h-4" />
                Find Leads
              </Button>
            </Link>
            <Link href="/campaigns/new">
              <Button>
                <PlusCircle className="w-4 h-4" />
                New Campaign
              </Button>
            </Link>
          </>
        }
      />

      {/* Official Tracker KPI Cards */}
      {loadError && (
        <div className="rounded-lg border border-red-200 bg-red-50 px-4 py-3 text-xs text-red-700">
          {loadError}
        </div>
      )}
      <div className="grid grid-cols-2 sm:grid-cols-3 lg:grid-cols-4 xl:grid-cols-7 gap-3.5">
        {kpiCards.map((card) => {
          const Icon = card.icon;
          return (
            <Link key={card.label} href={card.href} className="group block">
              <Card className="h-full transition-all group-hover:border-indigo-300 group-hover:shadow-sm">
                <CardContent className="p-4 flex flex-col justify-between h-full">
                  <div className="flex items-center justify-between gap-2">
                    <span className="text-[11px] font-medium text-slate-500 leading-tight">
                      {card.label}
                    </span>
                    <Icon className="w-4 h-4 text-indigo-600 shrink-0" />
                  </div>
                  <p className="mt-2 font-display text-2xl font-bold text-slate-900">
                    {loading ? '—' : card.value}
                  </p>
                </CardContent>
              </Card>
            </Link>
          );
        })}
      </div>

      {/* Official 8-Stage Research & Pitch Workflow */}
      <Card>
        <CardHeader>
          <CardTitle className="flex items-center gap-2 text-sm">
            <TrendingUp className="w-4 h-4 text-indigo-600" />
            Core Sales Research &amp; Manual Outreach Workflow
          </CardTitle>
        </CardHeader>
        <CardContent className="p-4">
          <div className="grid grid-cols-2 md:grid-cols-4 lg:grid-cols-8 gap-2 text-xs">
            {[
              { step: '1. Campaign', href: '/campaigns/new' },
              { step: '2. Discover', href: '/find-leads' },
              { step: '3. Website Research', href: '/website-audit' },
              { step: '4. AI Analysis', href: '/ai-research' },
              { step: '5. Lead Scoring', href: '/lead-scoring' },
              { step: '6. Sales Pitch', href: '/sales-pitches' },
              { step: '7. Manual Contact', href: '/crm' },
              { step: '8. Follow-ups & Deals', href: '/followups' },
            ].map((item) => (
              <Link
                key={item.step}
                href={item.href}
                className="rounded-lg border border-slate-200 bg-slate-50 px-3 py-2 font-medium text-slate-700 hover:border-indigo-300 hover:bg-indigo-50/60 hover:text-indigo-700 transition-colors text-center"
              >
                {item.step}
              </Link>
            ))}
          </div>
        </CardContent>
      </Card>

      {/* Breakdowns & Activity */}
      <div className="grid grid-cols-1 lg:grid-cols-3 gap-6">
        <Card>
          <CardHeader>
            <CardTitle>Leads by Location &amp; Category</CardTitle>
          </CardHeader>
          <CardContent className="space-y-4">
            {metrics.businesses_discovered === 0 ? (
              <p className="text-xs text-slate-500">
                No discovered leads yet. Launch a campaign and run discovery or CSV import.
              </p>
            ) : (
              <>
                <div>
                  <p className="text-[11px] font-semibold uppercase text-slate-400 mb-2">
                    Top Locations
                  </p>
                  <div className="space-y-1.5">
                    {metrics.breakdowns.by_location.map((item) => (
                      <div key={item.label} className="flex items-center justify-between text-xs">
                        <span className="text-slate-700 truncate">{item.label}</span>
                        <Badge>{item.count}</Badge>
                      </div>
                    ))}
                  </div>
                </div>
                <div>
                  <p className="text-[11px] font-semibold uppercase text-slate-400 mb-2">
                    Top Categories
                  </p>
                  <div className="space-y-1.5">
                    {metrics.breakdowns.by_category.map((item) => (
                      <div key={item.label} className="flex items-center justify-between text-xs">
                        <span className="text-slate-700 truncate">{item.label}</span>
                        <Badge variant="secondary">{item.count}</Badge>
                      </div>
                    ))}
                  </div>
                </div>
              </>
            )}
          </CardContent>
        </Card>

        <Card>
          <CardHeader>
            <CardTitle>Pipeline &amp; Campaign Breakdown</CardTitle>
          </CardHeader>
          <CardContent className="space-y-4">
            {metrics.total_campaigns === 0 ? (
              <EmptyState
                icon={FolderKanban}
                title="No campaigns created"
                description="Start by creating your first B2B discovery campaign."
                action={
                  <Link href="/campaigns/new">
                    <Button size="sm">Create Campaign</Button>
                  </Link>
                }
              />
            ) : (
              <>
                <div>
                  <p className="text-[11px] font-semibold uppercase text-slate-400 mb-2">
                    Campaigns
                  </p>
                  <div className="space-y-2">
                    {metrics.breakdowns.by_campaign.map((c) => (
                      <Link
                        key={c.id}
                        href={`/campaigns/${c.id}`}
                        className="flex items-center justify-between rounded-lg border border-slate-100 px-3 py-2 hover:bg-slate-50 text-xs"
                      >
                        <span className="font-medium text-slate-800 truncate">{c.name}</span>
                        <span className="text-slate-500 shrink-0">{c.lead_count} leads</span>
                      </Link>
                    ))}
                  </div>
                </div>
                {metrics.breakdowns.by_stage.length > 0 && (
                  <div>
                    <p className="text-[11px] font-semibold uppercase text-slate-400 mb-2">
                      CRM Stages
                    </p>
                    <div className="flex flex-wrap gap-1.5">
                      {metrics.breakdowns.by_stage.map((s) => (
                        <Badge key={s.label} variant="secondary">
                          {s.label}: {s.count}
                        </Badge>
                      ))}
                    </div>
                  </div>
                )}
              </>
            )}
          </CardContent>
        </Card>

        <Card>
          <CardHeader>
            <CardTitle>Recent Workspace Activity</CardTitle>
          </CardHeader>
          <CardContent>
            {metrics.recent_activities.length === 0 ? (
              <p className="text-xs text-slate-500">
                Activity history populates as you discover leads, research websites, generate pitches, and log manual contact.
              </p>
            ) : (
              <ul className="space-y-3">
                {metrics.recent_activities.map((act) => (
                  <li key={act.id} className="text-xs border-l-2 border-indigo-200 pl-3 py-0.5">
                    <p className="text-slate-800 leading-relaxed">{act.description}</p>
                    <p className="text-[11px] text-slate-400 mt-0.5">
                      {new Date(act.created_at).toLocaleString()}
                    </p>
                  </li>
                ))}
              </ul>
            )}
          </CardContent>
        </Card>
      </div>
    </div>
  );
}
