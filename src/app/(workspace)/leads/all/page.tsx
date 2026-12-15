'use client';

import React, { useCallback, useEffect, useState } from 'react';
import Link from 'next/link';
import { ListChecks, RotateCcw } from 'lucide-react';
import { Badge } from '@/components/ui/badge';
import { Button } from '@/components/ui/button';
import { Card, CardContent } from '@/components/ui/card';
import { EmptyState } from '@/components/ui/empty-state';
import { PageHeader } from '@/components/ui/page-header';
import { Select } from '@/components/ui/select';
import { Table, TableBody, TableCell, TableHead, TableHeader, TableRow } from '@/components/ui/table';
import { Tabs } from '@/components/ui/tabs';
import { PIPELINE_STAGES } from '@/lib/constants';
import { useAuth } from '@/hooks/useAuth';
import { useOrgRealtime } from '@/hooks/useOrgRealtime';
import { useToast } from '@/hooks/useToast';
import { apiFetch, readApiJson } from '@/lib/firebase/apiFetch';
import type { DuplicateDecision, Lead } from '@/types/domain';

export default function AllLeadsPage() {
  const { firebaseConfigured, user } = useAuth();
  const { toast } = useToast();
  const [tab, setTab] = useState('leads');
  const [stageFilter, setStageFilter] = useState('all');
  const [leads, setLeads] = useState<Lead[]>([]);
  const [decisions, setDecisions] = useState<DuplicateDecision[]>([]);

  const loadAll = useCallback(async () => {
    if (!firebaseConfigured || !user || !user.emailVerified) return;
    try {
      const [lRes, dRes] = await Promise.all([
        apiFetch(`/api/leads?stage=${encodeURIComponent(stageFilter)}`, { cache: 'no-store' }),
        apiFetch('/api/leads/duplicates', { cache: 'no-store' }),
      ]);
      const [{ data: lData, errorMessage: lErr }, { data: dData }] = await Promise.all([
        readApiJson<{ leads?: Lead[] }>(lRes),
        readApiJson<{ decisions?: DuplicateDecision[] }>(dRes),
      ]);
      if (lRes.ok) {
        setLeads(lData?.leads || []);
      } else if (lErr) {
        toast({ title: 'Failed to load leads', description: lErr, variant: 'error' });
      }
      if (dRes.ok) {
        setDecisions(dData?.decisions || []);
      }
    } catch (err) {
      toast({ title: 'Failed to load leads', description: err instanceof Error ? err.message : 'Network error.', variant: 'error' });
    }
  }, [firebaseConfigured, user, stageFilter, toast]);

  useEffect(() => {
    void loadAll();
  }, [loadAll]);

  useOrgRealtime(['leads', 'duplicate_decisions'], () => {
    void loadAll();
  });

  const handleUndo = async (decisionId: string) => {
    try {
      const res = await apiFetch(`/api/leads/duplicates/${decisionId}/undo`, {
        method: 'POST',
      });
      const { errorMessage } = await readApiJson(res);
      if (!res.ok) {
        toast({ title: 'Undo failed', description: errorMessage || undefined, variant: 'error' });
        return;
      }
      toast({
        title: 'Merge undone',
        description: 'Restored record as a separate lead.',
        variant: 'success',
      });
      loadAll();
    } catch (err) {
      toast({ title: 'Undo failed', description: err instanceof Error ? err.message : 'Network error.', variant: 'error' });
    }
  };

  return (
    <div className="space-y-6">
      <PageHeader
        title="All Leads & Deduplication Log"
        description="Complete cross-campaign repository plus auditable duplicate merge history with undo support."
      />

      <div className="flex flex-wrap items-center justify-between gap-3">
        <Tabs
          value={tab}
          onChange={setTab}
          tabs={[
            { id: 'leads', label: 'All Leads', count: leads.length },
            { id: 'duplicates', label: 'Duplicate Decisions', count: decisions.length },
          ]}
        />
        {tab === 'leads' && (
          <div className="w-56">
            <Select value={stageFilter} onChange={(e) => setStageFilter(e.target.value)}>
              <option value="all">All Pipeline Stages</option>
              {PIPELINE_STAGES.map((st) => (
                <option key={st} value={st}>
                  {st}
                </option>
              ))}
            </Select>
          </div>
        )}
      </div>

      {tab === 'leads' ? (
        leads.length === 0 ? (
          <EmptyState
            icon={ListChecks}
            title="No leads match this filter"
            description="Try selecting another stage or discover leads inside a campaign."
          />
        ) : (
          <Card>
            <CardContent className="p-0">
              <Table>
                <TableHeader>
                  <TableRow>
                    <TableHead>Business</TableHead>
                    <TableHead>Category</TableHead>
                    <TableHead>Stage</TableHead>
                    <TableHead>Score</TableHead>
                    <TableHead>Created</TableHead>
                    <TableHead className="text-right">Open</TableHead>
                  </TableRow>
                </TableHeader>
                <TableBody>
                  {leads.map((l) => (
                    <TableRow key={l.id}>
                      <TableCell className="font-medium text-slate-900">
                        {l.business_name}
                      </TableCell>
                      <TableCell className="text-xs text-slate-600">{l.category}</TableCell>
                      <TableCell>
                        <Badge>{l.pipeline_stage}</Badge>
                      </TableCell>
                      <TableCell className="text-xs">
                        {l.latest_analysis ? `${l.latest_analysis.score}/100` : '—'}
                      </TableCell>
                      <TableCell className="text-xs text-slate-500">
                        {new Date(l.created_at).toLocaleDateString()}
                      </TableCell>
                      <TableCell className="text-right">
                        <Link href={`/leads/${l.id}`}>
                          <Button size="sm" variant="outline">
                            View
                          </Button>
                        </Link>
                      </TableCell>
                    </TableRow>
                  ))}
                </TableBody>
              </Table>
            </CardContent>
          </Card>
        )
      ) : decisions.length === 0 ? (
        <EmptyState
          icon={RotateCcw}
          title="No duplicate merges recorded"
          description="When discovery encounters matching domains, source IDs, or business names & addresses, decisions are logged here for audit and undo."
        />
      ) : (
        <Card>
          <CardContent className="p-0">
            <Table>
              <TableHeader>
                <TableRow>
                  <TableHead>Candidate Business</TableHead>
                  <TableHead>Match Reasons</TableHead>
                  <TableHead>Decision</TableHead>
                  <TableHead className="text-right">Action</TableHead>
                </TableRow>
              </TableHeader>
              <TableBody>
                {decisions.map((d) => {
                  const payload = d.duplicate_payload as { business_name?: string; website_url?: string };
                  return (
                    <TableRow key={d.id}>
                      <TableCell>
                        <p className="font-medium text-slate-900">
                          {payload.business_name || 'Unknown'}
                        </p>
                        <p className="text-xs text-slate-500">{payload.website_url || '—'}</p>
                      </TableCell>
                      <TableCell className="text-xs">
                        <div className="flex flex-wrap gap-1">
                          {d.match_reasons.map((r) => (
                            <Badge key={r} variant="secondary">
                              {r}
                            </Badge>
                          ))}
                        </div>
                      </TableCell>
                      <TableCell>
                        <Badge variant={d.decision === 'undone' ? 'warning' : 'default'}>
                          {d.decision}
                        </Badge>
                      </TableCell>
                      <TableCell className="text-right">
                        {d.decision !== 'undone' && (
                          <Button
                            size="sm"
                            variant="outline"
                            onClick={() => handleUndo(d.id)}
                          >
                            <RotateCcw className="w-3.5 h-3.5" />
                            Undo Merge
                          </Button>
                        )}
                      </TableCell>
                    </TableRow>
                  );
                })}
              </TableBody>
            </Table>
          </CardContent>
        </Card>
      )}
    </div>
  );
}
