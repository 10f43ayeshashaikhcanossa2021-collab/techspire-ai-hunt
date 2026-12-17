'use client';

import React, { useCallback, useEffect, useState } from 'react';
import Link from 'next/link';
import { BookmarkCheck, ExternalLink, Globe, Search, Sparkles } from 'lucide-react';
import { Badge } from '@/components/ui/badge';
import { Button } from '@/components/ui/button';
import { Card, CardContent } from '@/components/ui/card';
import { EmptyState } from '@/components/ui/empty-state';
import { Input } from '@/components/ui/input';
import { PageHeader } from '@/components/ui/page-header';
import { Select } from '@/components/ui/select';
import { Table, TableBody, TableCell, TableHead, TableHeader, TableRow } from '@/components/ui/table';
import { useAuth } from '@/hooks/useAuth';
import { useOrgRealtime } from '@/hooks/useOrgRealtime';
import { useToast } from '@/hooks/useToast';
import { apiFetch, readApiJson } from '@/lib/firebase/apiFetch';
import type { Campaign, Lead } from '@/types/domain';

export default function SavedLeadsPage() {
  const { firebaseConfigured, user } = useAuth();
  const { toast } = useToast();
  const [leads, setLeads] = useState<Lead[]>([]);
  const [campaigns, setCampaigns] = useState<Campaign[]>([]);
  const [campaignId, setCampaignId] = useState('all');
  const [search, setSearch] = useState('');
  const [loading, setLoading] = useState(true);
  const [busyId, setBusyId] = useState<string | null>(null);

  const loadData = useCallback(async () => {
    if (!firebaseConfigured || !user || !user.emailVerified) {
      setLoading(false);
      return;
    }
    setLoading(true);
    try {
      const qs = new URLSearchParams();
      if (campaignId !== 'all') qs.set('campaign_id', campaignId);
      if (search.trim()) qs.set('search', search.trim());

      const [lRes, cRes] = await Promise.all([
        apiFetch(`/api/leads?${qs.toString()}`, { cache: 'no-store' }),
        apiFetch('/api/campaigns', { cache: 'no-store' }),
      ]);
      const [{ data: lData, errorMessage: lErr }, { data: cData }] = await Promise.all([
        readApiJson<{ leads?: Lead[] }>(lRes),
        readApiJson<{ campaigns?: Campaign[] }>(cRes),
      ]);
      if (lRes.ok) {
        setLeads(lData?.leads || []);
      } else if (lErr) {
        toast({ title: 'Failed to load leads', description: lErr, variant: 'error' });
      }
      if (cRes.ok) {
        setCampaigns(cData?.campaigns || []);
      }
    } catch (err) {
      toast({ title: 'Failed to load leads', description: err instanceof Error ? err.message : 'Network error.', variant: 'error' });
    } finally {
      setLoading(false);
    }
  }, [firebaseConfigured, user, campaignId, search, toast]);

  useEffect(() => {
    void loadData();
  }, [loadData]);

  useOrgRealtime(['leads', 'campaigns'], () => {
    void loadData();
  });

  const runQuickAction = async (leadId: string, action: 'research' | 'analyse') => {
    setBusyId(leadId);
    try {
      const res = await apiFetch(`/api/leads/${leadId}/${action}`, { method: 'POST' });
      const { errorMessage } = await readApiJson(res);
      if (!res.ok) {
        toast({ title: 'Action failed', description: errorMessage || undefined, variant: 'error' });
        return;
      }
      toast({
        title: action === 'research' ? 'Website audit saved' : 'AI analysis complete',
        variant: 'success',
      });
      loadData();
    } catch (err) {
      toast({ title: 'Action failed', description: err instanceof Error ? err.message : 'Network error.', variant: 'error' });
    } finally {
      setBusyId(null);
    }
  };

  return (
    <div className="space-y-6">
      <PageHeader
        title="Saved Leads"
        description="Manage discovered and imported business records, run website audits, and launch Gemini AI analysis."
        actions={
          <Link href="/find-leads">
            <Button>
              <Search className="w-4 h-4" />
              Discover More Leads
            </Button>
          </Link>
        }
      />

      <Card>
        <CardContent className="p-4 grid grid-cols-1 md:grid-cols-3 gap-3">
          <Input
            placeholder="Search business name, category, city, or website..."
            value={search}
            onChange={(e) => setSearch(e.target.value)}
          />
          <Select value={campaignId} onChange={(e) => setCampaignId(e.target.value)}>
            <option value="all">All Campaigns</option>
            {campaigns.map((c) => (
              <option key={c.id} value={c.id}>
                {c.name}
              </option>
            ))}
          </Select>
          <div className="flex items-center justify-end text-xs text-slate-500">
            Showing <strong className="mx-1 text-slate-900">{leads.length}</strong> saved lead(s)
          </div>
        </CardContent>
      </Card>

      {loading ? (
        <Card className="h-48 animate-pulse bg-slate-100" />
      ) : leads.length === 0 ? (
        <EmptyState
          icon={BookmarkCheck}
          title="No saved leads yet"
          description="Run OpenStreetMap discovery or upload a CSV in Find Leads to populate your lead workspace."
          action={
            <Link href="/find-leads">
              <Button>Open Find Leads</Button>
            </Link>
          }
        />
      ) : (
        <Card>
          <CardContent className="p-0">
            <Table>
              <TableHeader>
                <TableRow>
                  <TableHead>Business</TableHead>
                  <TableHead>Campaign</TableHead>
                  <TableHead>Website / Phone</TableHead>
                  <TableHead>Audit</TableHead>
                  <TableHead>AI Score</TableHead>
                  <TableHead>Stage</TableHead>
                  <TableHead className="text-right">Actions</TableHead>
                </TableRow>
              </TableHeader>
              <TableBody>
                {leads.map((lead) => (
                  <TableRow key={lead.id}>
                    <TableCell>
                      <Link
                        href={`/leads/${lead.id}`}
                        className="font-semibold text-slate-900 hover:text-indigo-600 block"
                      >
                        {lead.business_name}
                      </Link>
                      <span className="text-xs text-slate-500">
                        {lead.category} &middot; {lead.city || lead.locality || lead.address || 'Coordinates / directory only'}
                      </span>
                      {lead.source_url && (
                        <a
                          href={lead.source_url}
                          target="_blank"
                          rel="noreferrer"
                          className="block text-[11px] font-mono text-slate-400 hover:text-indigo-600 mt-0.5"
                        >
                          {lead.source_record_id || lead.source_provider || 'Source'}
                        </a>
                      )}
                    </TableCell>
                    <TableCell className="text-xs text-slate-600">
                      {lead.campaign?.name || '—'}
                    </TableCell>
                    <TableCell className="text-xs">
                      {lead.website_url ? (
                        <div className="space-y-0.5">
                          <a
                            href={lead.website_url}
                            target="_blank"
                            rel="noreferrer"
                            className="inline-flex items-center gap-1 text-indigo-600 hover:underline"
                          >
                            {lead.normalized_domain || 'Website'}
                            <ExternalLink className="w-3 h-3" />
                          </a>
                          {(lead.verification_status === 'website_verified' ||
                            lead.verification_status === 'contact_verified' ||
                            lead.verification_status === 'website_unverified') && (
                            <div>
                              <Badge
                                variant={
                                  lead.verification_status === 'website_unverified'
                                    ? 'warning'
                                    : 'success'
                                }
                              >
                                {lead.verification_status.replace(/_/g, ' ')}
                              </Badge>
                            </div>
                          )}
                        </div>
                      ) : (
                        <span className="text-slate-400">
                          {lead.verification_status === 'website_not_found'
                            ? 'Website not found'
                            : 'Unavailable'}
                        </span>
                      )}
                      <span className="block text-slate-500 mt-0.5">
                        {lead.public_phone || 'Unavailable'}
                      </span>
                    </TableCell>
                    <TableCell>
                      {lead.latest_audit ? (
                        <Badge variant="success">{lead.latest_audit.site_status}</Badge>
                      ) : (
                        <Badge variant="secondary">Not audited</Badge>
                      )}
                    </TableCell>
                    <TableCell>
                      {lead.latest_analysis ? (
                        <Badge
                          variant={
                            lead.latest_analysis.priority_band === 'high'
                              ? 'success'
                              : lead.latest_analysis.priority_band === 'medium'
                              ? 'default'
                              : 'secondary'
                          }
                        >
                          {lead.latest_analysis.score}/100
                        </Badge>
                      ) : (
                        <span className="text-xs text-slate-400">—</span>
                      )}
                    </TableCell>
                    <TableCell>
                      <Badge>{lead.pipeline_stage}</Badge>
                    </TableCell>
                    <TableCell className="text-right">
                      <div className="inline-flex items-center gap-1.5">
                        <Button
                          variant="outline"
                          size="sm"
                          disabled={busyId === lead.id}
                          onClick={() => runQuickAction(lead.id, 'research')}
                          title="Run Website Audit"
                        >
                          <Globe className="w-3.5 h-3.5" />
                        </Button>
                        <Button
                          variant="outline"
                          size="sm"
                          disabled={busyId === lead.id}
                          onClick={() => runQuickAction(lead.id, 'analyse')}
                          title="Run Gemini AI Research"
                        >
                          <Sparkles className="w-3.5 h-3.5" />
                        </Button>
                        <Link href={`/leads/${lead.id}`}>
                          <Button size="sm" variant="secondary">
                            Details
                          </Button>
                        </Link>
                      </div>
                    </TableCell>
                  </TableRow>
                ))}
              </TableBody>
            </Table>
          </CardContent>
        </Card>
      )}
    </div>
  );
}
