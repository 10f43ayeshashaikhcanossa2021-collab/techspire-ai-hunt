'use client';

import React, { useCallback, useEffect, useState } from 'react';
import Link from 'next/link';
import { Sparkles } from 'lucide-react';
import { Badge } from '@/components/ui/badge';
import { Button } from '@/components/ui/button';
import { Card, CardContent } from '@/components/ui/card';
import { EmptyState } from '@/components/ui/empty-state';
import { PageHeader } from '@/components/ui/page-header';
import { useAuth } from '@/hooks/useAuth';
import { useOrgRealtime } from '@/hooks/useOrgRealtime';
import { useToast } from '@/hooks/useToast';
import { apiFetch, readApiJson } from '@/lib/firebase/apiFetch';
import type { Lead } from '@/types/domain';

export default function AiResearchPage() {
  const { firebaseConfigured, user } = useAuth();
  const { toast } = useToast();
  const [leads, setLeads] = useState<Lead[]>([]);
  const [loading, setLoading] = useState(true);
  const [runningId, setRunningId] = useState<string | null>(null);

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
        toast({ title: 'Failed to load leads', description: errorMessage, variant: 'error' });
      }
    } catch (err) {
      toast({ title: 'Failed to load leads', description: err instanceof Error ? err.message : 'Network error.', variant: 'error' });
    } finally {
      setLoading(false);
    }
  }, [firebaseConfigured, user, toast]);

  useEffect(() => {
    void loadLeads();
  }, [loadLeads]);

  useOrgRealtime(['leads', 'ai_reports'], () => {
    void loadLeads();
  });

  const runAi = async (leadId: string) => {
    setRunningId(leadId);
    try {
      const res = await apiFetch(`/api/leads/${leadId}/analyse`, { method: 'POST' });
      const { errorMessage } = await readApiJson(res);
      if (!res.ok) {
        toast({ title: 'AI Analysis Failed', description: errorMessage || undefined, variant: 'error' });
        return;
      }
      toast({ title: 'Gemini AI brief generated', variant: 'success' });
      loadLeads();
    } catch (err) {
      toast({ title: 'AI Analysis Failed', description: err instanceof Error ? err.message : 'Network error.', variant: 'error' });
    } finally {
      setRunningId(null);
    }
  };

  return (
    <div className="space-y-6">
      <PageHeader
        title="Gemini AI Business Research"
        description="Structured, evidence-strict business briefs, TechSpire opportunities, explicit unknowns, and human-reviewed sales pitch angles."
      />

      {loading ? (
        <Card className="h-48 animate-pulse bg-slate-100" />
      ) : leads.length === 0 ? (
        <EmptyState
          icon={Sparkles}
          title="No leads ready for AI analysis"
          description="Discover leads and run website audits first so Gemini AI has verified public evidence to evaluate."
          action={
            <Link href="/find-leads">
              <Button>Find Leads</Button>
            </Link>
          }
        />
      ) : (
        <div className="space-y-4">
          {leads.map((lead) => {
            const analysis = lead.latest_analysis;
            return (
              <Card key={lead.id}>
                <CardContent className="p-5 space-y-3">
                  <div className="flex flex-col sm:flex-row sm:items-center justify-between gap-3">
                    <div>
                      <Link
                        href={`/leads/${lead.id}`}
                        className="font-display text-base font-semibold text-slate-900 hover:text-indigo-600"
                      >
                        {lead.business_name}
                      </Link>
                      <p className="text-xs text-slate-500">
                        {lead.category} &middot;{' '}
                        {lead.latest_audit
                          ? `Audited (${lead.latest_audit.site_status})`
                          : 'Not audited yet (directory evidence only)'}
                      </p>
                    </div>

                    <div className="flex items-center gap-2">
                      {analysis && (
                        <Badge variant="default">Score: {analysis.score}/100</Badge>
                      )}
                      <Button
                        size="sm"
                        variant={analysis ? 'outline' : 'default'}
                        disabled={runningId === lead.id}
                        onClick={() => runAi(lead.id)}
                      >
                        <Sparkles className="w-3.5 h-3.5" />
                        {runningId === lead.id
                          ? 'Analysing...'
                          : analysis
                          ? 'Re-Analyse'
                          : 'Run AI Research'}
                      </Button>
                    </div>
                  </div>

                  {analysis && (
                    <div className="rounded-lg border border-slate-200 bg-slate-50 p-4 space-y-3 text-xs">
                      <p className="text-sm text-slate-800">
                        {analysis.output_json.business_summary}
                      </p>
                      <div className="grid grid-cols-1 md:grid-cols-2 gap-3">
                        <div>
                          <p className="font-semibold text-slate-700 mb-1">
                            TechSpire Opportunities ({analysis.output_json.opportunities.length})
                          </p>
                          <ul className="space-y-1 text-slate-600">
                            {analysis.output_json.opportunities.map((opp, i) => (
                              <li key={i}>
                                <strong className="text-slate-900">{opp.service}:</strong>{' '}
                                {opp.rationale}
                              </li>
                            ))}
                          </ul>
                        </div>
                        <div>
                          <p className="font-semibold text-slate-700 mb-1">
                            Unknowns / Human Verification ({analysis.output_json.unknowns.length})
                          </p>
                          <ul className="list-disc pl-4 space-y-1 text-slate-600">
                            {analysis.output_json.unknowns.map((u, i) => (
                              <li key={i}>{u}</li>
                            ))}
                          </ul>
                        </div>
                      </div>
                    </div>
                  )}
                </CardContent>
              </Card>
            );
          })}
        </div>
      )}
    </div>
  );
}
