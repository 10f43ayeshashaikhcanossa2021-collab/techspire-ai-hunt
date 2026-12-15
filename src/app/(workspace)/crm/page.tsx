'use client';

import React, { Suspense, useCallback, useEffect, useState } from 'react';
import Link from 'next/link';
import { useSearchParams } from 'next/navigation';
import { Kanban } from 'lucide-react';
import { Badge } from '@/components/ui/badge';
import { Button } from '@/components/ui/button';
import { Card, CardContent } from '@/components/ui/card';
import { EmptyState } from '@/components/ui/empty-state';
import { PageHeader } from '@/components/ui/page-header';
import { Select } from '@/components/ui/select';
import { Table, TableBody, TableCell, TableHead, TableHeader, TableRow } from '@/components/ui/table';
import { PIPELINE_STAGES } from '@/lib/constants';
import { useAuth } from '@/hooks/useAuth';
import { useOrgRealtime } from '@/hooks/useOrgRealtime';
import { useToast } from '@/hooks/useToast';
import { apiFetch, readApiJson } from '@/lib/firebase/apiFetch';
import type { Lead, PipelineStage } from '@/types/domain';

function CrmInner() {
  const searchParams = useSearchParams();
  const initialStage = searchParams.get('stage') || 'all';
  const { firebaseConfigured, user } = useAuth();
  const { toast } = useToast();

  const [leads, setLeads] = useState<Lead[]>([]);
  const [stageFilter, setStageFilter] = useState(initialStage);
  const [loading, setLoading] = useState(true);

  const loadLeads = useCallback(async () => {
    if (!firebaseConfigured || !user || !user.emailVerified) {
      setLoading(false);
      return;
    }
    setLoading(true);
    try {
      const res = await apiFetch('/api/leads', { cache: 'no-store' });
      const { data, errorMessage } = await readApiJson<{ leads?: Lead[] }>(res);
      if (res.ok) {
        setLeads(data?.leads || []);
      } else if (errorMessage) {
        toast({ title: 'Failed to load pipeline', description: errorMessage, variant: 'error' });
      }
    } catch (err) {
      toast({ title: 'Failed to load pipeline', description: err instanceof Error ? err.message : 'Network error.', variant: 'error' });
    } finally {
      setLoading(false);
    }
  }, [firebaseConfigured, user, toast]);

  useEffect(() => {
    void loadLeads();
  }, [loadLeads]);

  useOrgRealtime(['leads', 'activities'], () => {
    void loadLeads();
  });

  const updateStage = async (leadId: string, nextStage: PipelineStage) => {
    try {
      const res = await apiFetch(`/api/leads/${leadId}`, {
        method: 'PATCH',
        headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify({ pipeline_stage: nextStage }),
      });
      const { errorMessage } = await readApiJson(res);
      if (res.ok) {
        toast({ title: `Moved lead to ${nextStage}`, variant: 'success' });
        loadLeads();
      } else {
        toast({ title: 'Stage update failed', description: errorMessage || undefined, variant: 'error' });
      }
    } catch (err) {
      toast({ title: 'Stage update failed', description: err instanceof Error ? err.message : 'Network error.', variant: 'error' });
    }
  };

  const stageCounts = PIPELINE_STAGES.map((st) => ({
    stage: st,
    count: leads.filter((l) => l.pipeline_stage === st).length,
  }));

  const visibleLeads =
    stageFilter === 'all'
      ? leads
      : leads.filter((l) => l.pipeline_stage === stageFilter);

  return (
    <div className="space-y-6">
      <PageHeader
        title="CRM Pipeline"
        description="Track every lead from discovery through research, pitch preparation, manual contact, meetings, proposals, and closed deals."
      />

      {/* 12-Stage Summary Strip */}
      <div className="flex flex-wrap gap-2">
        <button
          type="button"
          onClick={() => setStageFilter('all')}
          className={`rounded-lg border px-3 py-1.5 text-xs font-medium cursor-pointer transition-colors ${
            stageFilter === 'all'
              ? 'border-indigo-500 bg-indigo-600 text-white'
              : 'border-slate-200 bg-white text-slate-700 hover:bg-slate-50'
          }`}
        >
          All ({leads.length})
        </button>
        {stageCounts.map(({ stage, count }) => (
          <button
            key={stage}
            type="button"
            onClick={() => setStageFilter(stage)}
            className={`rounded-lg border px-3 py-1.5 text-xs font-medium cursor-pointer transition-colors ${
              stageFilter === stage
                ? 'border-indigo-500 bg-indigo-600 text-white'
                : 'border-slate-200 bg-white text-slate-700 hover:bg-slate-50'
            }`}
          >
            {stage} ({count})
          </button>
        ))}
      </div>

      {loading ? (
        <Card className="h-48 animate-pulse bg-slate-100" />
      ) : visibleLeads.length === 0 ? (
        <EmptyState
          icon={Kanban}
          title="No leads in this CRM stage"
          description="Select another stage or discover business leads to populate your sales pipeline."
          action={
            <Link href="/find-leads">
              <Button>Find Leads</Button>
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
                  <TableHead>Service Interest</TableHead>
                  <TableHead>Score</TableHead>
                  <TableHead>Deal Value</TableHead>
                  <TableHead>Pipeline Stage</TableHead>
                  <TableHead className="text-right">Action</TableHead>
                </TableRow>
              </TableHeader>
              <TableBody>
                {visibleLeads.map((lead) => (
                  <TableRow key={lead.id}>
                    <TableCell>
                      <Link
                        href={`/leads/${lead.id}`}
                        className="font-semibold text-slate-900 hover:text-indigo-600 block"
                      >
                        {lead.business_name}
                      </Link>
                      <span className="text-xs text-slate-500">
                        {lead.category} &middot; {lead.city || '—'}
                      </span>
                    </TableCell>
                    <TableCell className="text-xs text-slate-600">
                      {lead.service_interest || '—'}
                    </TableCell>
                    <TableCell>
                      {lead.latest_analysis ? (
                        <Badge variant="default">{lead.latest_analysis.score}/100</Badge>
                      ) : (
                        <span className="text-xs text-slate-400">—</span>
                      )}
                    </TableCell>
                    <TableCell className="text-xs font-mono">
                      {lead.deal_value != null ? `$${Number(lead.deal_value).toLocaleString()}` : '—'}
                    </TableCell>
                    <TableCell className="w-48">
                      <Select
                        value={lead.pipeline_stage}
                        onChange={(e) =>
                          updateStage(lead.id, e.target.value as PipelineStage)
                        }
                      >
                        {PIPELINE_STAGES.map((st) => (
                          <option key={st} value={st}>
                            {st}
                          </option>
                        ))}
                      </Select>
                    </TableCell>
                    <TableCell className="text-right">
                      <Link href={`/leads/${lead.id}`}>
                        <Button size="sm" variant="outline">
                          Open
                        </Button>
                      </Link>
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

export default function CrmPage() {
  return (
    <Suspense fallback={<Card className="h-48 animate-pulse bg-slate-100" />}>
      <CrmInner />
    </Suspense>
  );
}
