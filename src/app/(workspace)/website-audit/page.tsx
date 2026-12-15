'use client';

import React, { useCallback, useEffect, useState } from 'react';
import Link from 'next/link';
import { ExternalLink, Globe, PlayCircle } from 'lucide-react';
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

export default function WebsiteAuditPage() {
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

  useOrgRealtime(['leads', 'research_evidence'], () => {
    void loadLeads();
  });

  const runAudit = async (leadId: string) => {
    setRunningId(leadId);
    try {
      const res = await apiFetch(`/api/leads/${leadId}/research`, { method: 'POST' });
      const { errorMessage } = await readApiJson(res);
      if (!res.ok) {
        toast({ title: 'Audit failed', description: errorMessage || undefined, variant: 'error' });
        return;
      }
      toast({ title: 'Website audit completed', variant: 'success' });
      loadLeads();
    } catch (err) {
      toast({ title: 'Audit failed', description: err instanceof Error ? err.message : 'Network error.', variant: 'error' });
    } finally {
      setRunningId(null);
    }
  };

  return (
    <div className="space-y-6">
      <PageHeader
        title="Website Research & Audit"
        description="Server-side, robots.txt-aware Cheerio audits checking homepage, /about, /contact, /services, and /booking pages."
      />

      {loading ? (
        <Card className="h-48 animate-pulse bg-slate-100" />
      ) : leads.length === 0 ? (
        <EmptyState
          icon={Globe}
          title="No leads available to audit"
          description="Discover or import business leads first before running website audits."
          action={
            <Link href="/find-leads">
              <Button>Find Leads</Button>
            </Link>
          }
        />
      ) : (
        <div className="space-y-4">
          {leads.map((lead) => {
            const audit = lead.latest_audit;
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
                      <div className="flex flex-wrap items-center gap-2 text-xs text-slate-500 mt-0.5">
                        <span>{lead.category}</span>
                        {lead.website_url ? (
                          <a
                            href={lead.website_url}
                            target="_blank"
                            rel="noreferrer"
                            className="inline-flex items-center gap-1 text-indigo-600 hover:underline"
                          >
                            {lead.website_url} <ExternalLink className="w-3 h-3" />
                          </a>
                        ) : (
                          <span>No website URL</span>
                        )}
                      </div>
                    </div>

                    <div className="flex items-center gap-2 shrink-0">
                      {audit && (
                        <Badge variant={audit.site_status === 'reachable' ? 'success' : 'warning'}>
                          {audit.site_status}
                        </Badge>
                      )}
                      <Button
                        size="sm"
                        variant={audit ? 'outline' : 'default'}
                        disabled={runningId === lead.id}
                        onClick={() => runAudit(lead.id)}
                      >
                        <PlayCircle className="w-3.5 h-3.5" />
                        {runningId === lead.id
                          ? 'Auditing...'
                          : audit
                          ? 'Re-Audit'
                          : 'Run Audit'}
                      </Button>
                    </div>
                  </div>

                  {audit && (
                    <div className="rounded-lg border border-slate-200 bg-slate-50 p-3.5 space-y-2 text-xs">
                      <div className="flex flex-wrap gap-2">
                        <Badge variant="secondary">
                          Pages checked: {audit.pages_checked.length}
                        </Badge>
                        <Badge variant={audit.extracted_content.has_ssl ? 'success' : 'warning'}>
                          HTTPS: {audit.extracted_content.has_ssl ? 'Enabled' : 'Missing'}
                        </Badge>
                        <Badge variant={audit.extracted_content.has_contact_form ? 'success' : 'secondary'}>
                          Contact Form: {audit.extracted_content.has_contact_form ? 'Yes' : 'No'}
                        </Badge>
                        <Badge variant={audit.extracted_content.has_booking_link ? 'success' : 'secondary'}>
                          Booking Link: {audit.extracted_content.has_booking_link ? 'Yes' : 'No'}
                        </Badge>
                      </div>
                      {audit.findings.length > 0 && (
                        <ul className="space-y-1 text-slate-700 pt-1">
                          {audit.findings.map((f, idx) => (
                            <li key={idx}>
                              <strong>{f.title}:</strong> {f.detail}{' '}
                              <span className="font-mono text-[11px] text-slate-400">
                                ({f.evidence_url})
                              </span>
                            </li>
                          ))}
                        </ul>
                      )}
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
