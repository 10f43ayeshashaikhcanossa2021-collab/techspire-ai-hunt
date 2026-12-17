'use client';

import React, { useCallback, useEffect, useState } from 'react';
import Link from 'next/link';
import { useParams } from 'next/navigation';
import {
  ArrowLeft,
  CalendarClock,
  ClipboardCheck,
  ExternalLink,
  FileText,
  Globe,
  RefreshCw,
  Sparkles,
} from 'lucide-react';
import { Badge } from '@/components/ui/badge';
import { Button } from '@/components/ui/button';
import { Card, CardContent, CardHeader, CardTitle } from '@/components/ui/card';
import { Input } from '@/components/ui/input';
import { Label } from '@/components/ui/label';
import { PageHeader } from '@/components/ui/page-header';
import { Select } from '@/components/ui/select';
import { Textarea } from '@/components/ui/textarea';
import {
  MANUAL_ACTIVITY_OPTIONS,
  PIPELINE_STAGES,
  SCORE_DISCLAIMER,
  TECHSPIRE_SERVICES,
} from '@/lib/constants';
import { useAuth } from '@/hooks/useAuth';
import { useOrgRealtime } from '@/hooks/useOrgRealtime';
import { useToast } from '@/hooks/useToast';
import { apiFetch, readApiJson } from '@/lib/firebase/apiFetch';
import type { Activity, Lead, ManualActivityType } from '@/types/domain';

export default function LeadDetailsPage() {
  const params = useParams<{ id: string }>();
  const { firebaseConfigured, user } = useAuth();
  const { toast } = useToast();

  const [lead, setLead] = useState<Lead | null>(null);
  const [activities, setActivities] = useState<Activity[]>([]);
  const [loading, setLoading] = useState(true);
  const [runningAudit, setRunningAudit] = useState(false);
  const [discoveringWebsite, setDiscoveringWebsite] = useState(false);
  const [runningAi, setRunningAi] = useState(false);
  const [generatingPitches, setGeneratingPitches] = useState(false);

  // CRM edit states
  const [pipelineStage, setPipelineStage] = useState('New');
  const [notes, setNotes] = useState('');
  const [serviceInterest, setServiceInterest] = useState('');
  const [dealValue, setDealValue] = useState('');
  const [lostReason, setLostReason] = useState('');
  const [savingCrm, setSavingCrm] = useState(false);

  // Manual CRM activity logging
  const [manualActivityType, setManualActivityType] = useState<ManualActivityType>('contacted_manually');
  const [manualActivityNotes, setManualActivityNotes] = useState('');
  const [savingActivity, setSavingActivity] = useState(false);

  // Followup form
  const [followupDue, setFollowupDue] = useState('');
  const [followupNotes, setFollowupNotes] = useState('');

  const loadLead = useCallback(async () => {
    if (!firebaseConfigured || !user || !user.emailVerified) {
      setLoading(false);
      return;
    }
    setLoading(true);
    try {
      const res = await apiFetch(`/api/leads/${params.id}`, { cache: 'no-store' });
      const { data, errorMessage } = await readApiJson<{ lead?: Lead; activities?: Activity[] }>(res);
      if (res.ok && data?.lead) {
        const l = data.lead;
        setLead(l);
        setActivities(data.activities || []);
        setPipelineStage(l.pipeline_stage);
        setNotes(l.notes || '');
        setServiceInterest(l.service_interest || '');
        setDealValue(l.deal_value != null ? String(l.deal_value) : '');
        setLostReason(l.lost_reason || '');
      } else if (errorMessage) {
        toast({ title: 'Failed to load lead', description: errorMessage, variant: 'error' });
      }
    } catch (err) {
      toast({ title: 'Failed to load lead', description: err instanceof Error ? err.message : 'Network error.', variant: 'error' });
    } finally {
      setLoading(false);
    }
  }, [firebaseConfigured, user, params.id, toast]);

  useEffect(() => {
    void loadLead();
  }, [loadLead]);

  useOrgRealtime(
    ['leads', 'research_evidence', 'ai_reports', 'pitch_drafts', 'activities', 'follow_ups', 'deals'],
    () => {
      void loadLead();
    }
  );

  const handleAudit = async () => {
    setRunningAudit(true);
    try {
      const res = await apiFetch(`/api/leads/${params.id}/research`, { method: 'POST' });
      const { errorMessage } = await readApiJson(res);
      if (!res.ok) {
        toast({ title: 'Audit error', description: errorMessage || undefined, variant: 'error' });
        return;
      }
      toast({ title: 'Website audit completed', variant: 'success' });
      void loadLead();
    } catch (err) {
      toast({ title: 'Audit error', description: err instanceof Error ? err.message : 'Network error.', variant: 'error' });
    } finally {
      setRunningAudit(false);
    }
  };

  const handleDiscoverWebsite = async () => {
    setDiscoveringWebsite(true);
    try {
      const res = await apiFetch(`/api/leads/${params.id}/discover-website`, { method: 'POST' });
      const { data, errorMessage } = await readApiJson<{
        discovery?: {
          websiteUrl?: string | null;
          verificationStatus?: string;
          confidenceScore?: number;
        };
      }>(res);
      if (!res.ok) {
        toast({
          title: 'Website discovery failed',
          description: errorMessage || undefined,
          variant: 'error',
        });
        return;
      }

      const d = data?.discovery;
      if (d?.verificationStatus === 'website_verified' && d.websiteUrl) {
        toast({
          title: 'Official website verified',
          description: `${d.websiteUrl} (${d.confidenceScore ?? 0}/100 confidence)`,
          variant: 'success',
        });
      } else if (d?.websiteUrl) {
        toast({
          title: 'Candidate website found (unverified)',
          description: `${d.websiteUrl} (${d.confidenceScore ?? 0}/100 confidence)`,
        });
      } else {
        toast({
          title: 'No official website found',
          description: 'Checked OpenStreetMap tags, web search, and brand domains.',
        });
      }
      void loadLead();
    } catch (err) {
      toast({
        title: 'Website discovery failed',
        description: err instanceof Error ? err.message : 'Network error.',
        variant: 'error',
      });
    } finally {
      setDiscoveringWebsite(false);
    }
  };

  const handleAnalyse = async () => {
    setRunningAi(true);
    try {
      const res = await apiFetch(`/api/leads/${params.id}/analyse`, { method: 'POST' });
      const { errorMessage } = await readApiJson(res);
      if (!res.ok) {
        toast({ title: 'AI analysis error', description: errorMessage || undefined, variant: 'error' });
        return;
      }
      toast({ title: 'Gemini AI research complete', variant: 'success' });
      loadLead();
    } catch (err) {
      toast({ title: 'AI analysis error', description: err instanceof Error ? err.message : 'Network error.', variant: 'error' });
    } finally {
      setRunningAi(false);
    }
  };

  const handleGeneratePitches = async () => {
    setGeneratingPitches(true);
    try {
      const res = await apiFetch('/api/pitches', {
        method: 'POST',
        headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify({
          lead_id: params.id,
          styles: ['short', 'professional', 'friendly'],
        }),
      });
      const { errorMessage } = await readApiJson(res);
      if (!res.ok) {
        toast({ title: 'Pitch generation failed', description: errorMessage || undefined, variant: 'error' });
        return;
      }
      toast({
        title: 'AI Sales Pitches ready',
        description: 'Generated Short, Professional, and Friendly drafts for review.',
        variant: 'success',
      });
      loadLead();
    } catch (err) {
      toast({ title: 'Pitch generation failed', description: err instanceof Error ? err.message : 'Network error.', variant: 'error' });
    } finally {
      setGeneratingPitches(false);
    }
  };

  const handleSaveCrm = async (e: React.FormEvent) => {
    e.preventDefault();
    setSavingCrm(true);
    try {
      const res = await apiFetch(`/api/leads/${params.id}`, {
        method: 'PATCH',
        headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify({
          pipeline_stage: pipelineStage,
          notes,
          service_interest: serviceInterest,
          deal_value: dealValue ? Number(dealValue) : null,
          lost_reason: lostReason,
        }),
      });
      const { errorMessage } = await readApiJson(res);
      if (!res.ok) {
        toast({ title: 'CRM update failed', description: errorMessage || undefined, variant: 'error' });
        return;
      }
      toast({ title: 'CRM details updated', variant: 'success' });
      loadLead();
    } catch (err) {
      toast({ title: 'CRM update failed', description: err instanceof Error ? err.message : 'Network error.', variant: 'error' });
    } finally {
      setSavingCrm(false);
    }
  };

  const handleRecordManualActivity = async (e: React.FormEvent) => {
    e.preventDefault();
    setSavingActivity(true);
    try {
      const selectedOpt = MANUAL_ACTIVITY_OPTIONS.find((o) => o.type === manualActivityType);
      const res = await apiFetch('/api/activities', {
        method: 'POST',
        headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify({
          lead_id: params.id,
          activity_type: manualActivityType,
          notes: manualActivityNotes,
          next_stage: selectedOpt?.defaultStage,
        }),
      });
      const { errorMessage } = await readApiJson(res);
      if (!res.ok) {
        toast({ title: 'Failed to log activity', description: errorMessage || undefined, variant: 'error' });
        return;
      }
      toast({ title: 'Manual activity recorded', variant: 'success' });
      setManualActivityNotes('');
      loadLead();
    } catch (err) {
      toast({ title: 'Failed to log activity', description: err instanceof Error ? err.message : 'Network error.', variant: 'error' });
    } finally {
      setSavingActivity(false);
    }
  };

  const handleScheduleFollowup = async (e: React.FormEvent) => {
    e.preventDefault();
    if (!followupDue) return;
    try {
      const res = await apiFetch('/api/followups', {
        method: 'POST',
        headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify({
          lead_id: params.id,
          due_at: new Date(followupDue).toISOString(),
          notes: followupNotes,
        }),
      });
      const { errorMessage } = await readApiJson(res);
      if (!res.ok) {
        toast({ title: 'Failed to schedule follow-up', description: errorMessage || undefined, variant: 'error' });
        return;
      }
      toast({ title: 'Follow-up scheduled', variant: 'success' });
      setFollowupDue('');
      setFollowupNotes('');
      loadLead();
    } catch (err) {
      toast({ title: 'Failed to schedule follow-up', description: err instanceof Error ? err.message : 'Network error.', variant: 'error' });
    }
  };

  if (loading) return <Card className="h-64 animate-pulse bg-slate-100" />;
  if (!lead) {
    return (
      <Card>
        <CardContent className="p-6 text-sm text-slate-600">
          Lead not found. <Link href="/leads" className="text-indigo-600 underline">Return to leads</Link>
        </CardContent>
      </Card>
    );
  }

  const audit = lead.latest_audit;
  const websiteDiscovery = lead.latest_website_discovery;
  const analysis = lead.latest_analysis;
  const pitches = lead.pitches || [];
  const confidenceScore =
    typeof lead.website_confidence === 'number'
      ? lead.website_confidence
      : websiteDiscovery?.extracted_content?.confidence_score ?? null;
  const showRetryWebsiteDiscovery =
    !lead.website_url ||
    lead.verification_status === 'website_not_found' ||
    lead.verification_status === 'website_unverified';

  return (
    <div className="space-y-6">
      <PageHeader
        title={lead.business_name}
        description={`${lead.category} · ${[lead.address, lead.city, lead.country].filter(Boolean).join(', ') || 'No address listed'}`}
        actions={
          <>
            <Link href="/leads">
              <Button variant="outline">
                <ArrowLeft className="w-4 h-4" />
                Leads
              </Button>
            </Link>
            <Button variant="outline" onClick={handleAudit} disabled={runningAudit}>
              <Globe className="w-4 h-4" />
              {runningAudit ? 'Auditing...' : 'Audit Website'}
            </Button>
            <Button onClick={handleAnalyse} disabled={runningAi}>
              <Sparkles className="w-4 h-4" />
              {runningAi ? 'Analysing...' : 'Run AI Analysis'}
            </Button>
          </>
        }
      />

      <div className="grid grid-cols-1 lg:grid-cols-3 gap-6">
        {/* Left 2 Columns: Research, AI Brief, Evidence, Pitches */}
        <div className="lg:col-span-2 space-y-6">
          <Card>
            <CardHeader>
              <CardTitle>Public Contact &amp; Source Attribution</CardTitle>
            </CardHeader>
            <CardContent className="grid grid-cols-1 sm:grid-cols-2 gap-4 text-sm">
              <div>
                <p className="text-xs text-slate-500">Website</p>
                {lead.website_url ? (
                  <a
                    href={lead.website_url}
                    target="_blank"
                    rel="noreferrer"
                    className="inline-flex items-center gap-1 text-indigo-600 font-medium hover:underline break-all"
                  >
                    {lead.website_url} <ExternalLink className="w-3.5 h-3.5 shrink-0" />
                  </a>
                ) : (
                  <span className="text-slate-500">No verified official website found</span>
                )}
                {showRetryWebsiteDiscovery && (
                  <div className="mt-2">
                    <Button
                      size="sm"
                      variant="outline"
                      onClick={handleDiscoverWebsite}
                      disabled={discoveringWebsite}
                    >
                      <RefreshCw
                        className={`w-3.5 h-3.5 ${discoveringWebsite ? 'animate-spin' : ''}`}
                      />
                      {discoveringWebsite ? 'Searching Website...' : 'Retry Website Discovery'}
                    </Button>
                  </div>
                )}
              </div>
              <div>
                <p className="text-xs text-slate-500">Public Phone / Email</p>
                <p className="font-medium text-slate-900">
                  {lead.public_phone || 'No phone'} &middot; {lead.public_email || 'No email'}
                </p>
              </div>
              <div className="sm:col-span-2 space-y-1.5">
                <p className="text-xs text-slate-500">Source Provenance &amp; Website Verification</p>
                <div className="flex flex-wrap gap-2 items-center">
                  {lead.verification_status && (
                    <Badge
                      variant={
                        lead.verification_status === 'contact_verified' ||
                        lead.verification_status === 'website_verified'
                          ? 'success'
                          : lead.verification_status === 'website_unverified' ||
                            lead.verification_status === 'insufficient_evidence'
                          ? 'warning'
                          : 'secondary'
                      }
                    >
                      {lead.verification_status.replace(/_/g, ' ')}
                    </Badge>
                  )}
                  {confidenceScore !== null && (
                    <Badge
                      variant={
                        confidenceScore >= 65
                          ? 'success'
                          : confidenceScore >= 35
                          ? 'warning'
                          : 'secondary'
                      }
                    >
                      Confidence: {confidenceScore}/100
                    </Badge>
                  )}
                  {(lead.website_discovery_source ||
                    websiteDiscovery?.extracted_content?.discovery_source) && (
                    <Badge variant="secondary">
                      Website Source:{' '}
                      {(
                        lead.website_discovery_source ||
                        websiteDiscovery?.extracted_content?.discovery_source ||
                        ''
                      ).replace(/_/g, ' ')}
                    </Badge>
                  )}
                  {lead.website_verified_at && (
                    <Badge variant="secondary">
                      Checked: {new Date(lead.website_verified_at).toLocaleDateString()}
                    </Badge>
                  )}
                  {lead.source_provider && (
                    <Badge variant="secondary">Provider: {lead.source_provider}</Badge>
                  )}
                  {lead.source_record_id && (
                    <Badge variant="secondary" className="font-mono">
                      ID: {lead.source_record_id}
                    </Badge>
                  )}
                  {typeof lead.latitude === 'number' && typeof lead.longitude === 'number' && (
                    <Badge variant="secondary" className="font-mono">
                      {lead.latitude.toFixed(5)}, {lead.longitude.toFixed(5)}
                    </Badge>
                  )}
                  {lead.source_url && (
                    <a
                      href={lead.source_url}
                      target="_blank"
                      rel="noreferrer"
                      className="inline-flex items-center gap-1 text-xs text-indigo-600 hover:underline"
                    >
                      Source Link <ExternalLink className="w-3 h-3" />
                    </a>
                  )}
                  {(lead.sources || []).map((s) => (
                    <Badge key={s.id} variant="secondary">
                      {s.source_name} ({new Date(s.collected_at).toLocaleDateString()})
                    </Badge>
                  ))}
                </div>
                {websiteDiscovery?.extracted_content && (
                  <div className="rounded-lg border border-slate-200 bg-slate-50 p-2.5 text-xs text-slate-600 space-y-1 mt-2">
                    {websiteDiscovery.extracted_content.site_title && (
                      <p>
                        <strong className="text-slate-800">Verified Title:</strong>{' '}
                        {websiteDiscovery.extracted_content.site_title}
                      </p>
                    )}
                    {websiteDiscovery.extracted_content.matched_signals?.length > 0 && (
                      <p>
                        <strong className="text-slate-800">Matched Signals:</strong>{' '}
                        {websiteDiscovery.extracted_content.matched_signals
                          .map((s) => s.replace(/_/g, ' '))
                          .join(', ')}
                      </p>
                    )}
                    {websiteDiscovery.extracted_content.rejected_candidates &&
                      websiteDiscovery.extracted_content.rejected_candidates.length > 0 && (
                        <p className="text-slate-500">
                          Filtered/rejected{' '}
                          {websiteDiscovery.extracted_content.rejected_candidates.length}{' '}
                          non-official or mismatched candidate URL(s).
                        </p>
                      )}
                  </div>
                )}
              </div>
            </CardContent>
          </Card>

          {/* Website Audit Card */}
          <Card>
            <CardHeader>
              <CardTitle>Website Research &amp; Audit</CardTitle>
            </CardHeader>
            <CardContent className="space-y-4">
              {!audit ? (
                <p className="text-sm text-slate-500">
                  No website audit run yet. Click &ldquo;Audit Website&rdquo; to inspect permitted public pages.
                </p>
              ) : (
                <>
                  <div className="flex flex-wrap gap-2">
                    <Badge variant={audit.site_status === 'reachable' ? 'success' : 'warning'}>
                      Status: {audit.site_status}
                    </Badge>
                    <Badge variant="secondary">
                      Pages checked: {audit.pages_checked.length}
                    </Badge>
                    <Badge variant={audit.extracted_content.has_ssl ? 'success' : 'warning'}>
                      HTTPS: {audit.extracted_content.has_ssl ? 'Yes' : 'No'}
                    </Badge>
                    <Badge variant={audit.extracted_content.has_contact_form ? 'success' : 'secondary'}>
                      Contact Form: {audit.extracted_content.has_contact_form ? 'Detected' : 'None'}
                    </Badge>
                    <Badge variant={audit.extracted_content.has_booking_link ? 'success' : 'secondary'}>
                      Online Booking: {audit.extracted_content.has_booking_link ? 'Detected' : 'None'}
                    </Badge>
                  </div>

                  {audit.findings.length > 0 && (
                    <div className="space-y-2">
                      {audit.findings.map((f, idx) => (
                        <div key={idx} className="rounded-lg border border-slate-200 bg-slate-50 p-3 text-xs">
                          <p className="font-semibold text-slate-900">{f.title}</p>
                          <p className="text-slate-600 mt-0.5">{f.detail}</p>
                          <p className="text-[11px] text-slate-400 mt-1 font-mono">
                            Evidence: {f.evidence_url}
                          </p>
                        </div>
                      ))}
                    </div>
                  )}
                </>
              )}
            </CardContent>
          </Card>

          {/* Gemini AI Analysis & Transparent Score Breakdown */}
          <Card>
            <CardHeader>
              <CardTitle>Gemini AI Research &amp; Lead Score Breakdown</CardTitle>
            </CardHeader>
            <CardContent className="space-y-4">
              {!analysis ? (
                <p className="text-sm text-slate-500">
                  Run AI Analysis after auditing the website to generate structured observations, opportunities, unknowns, and a 5-factor score.
                </p>
              ) : (
                <>
                  <div className="flex flex-wrap items-center justify-between gap-2 rounded-lg border border-indigo-100 bg-indigo-50/50 p-4">
                    <div>
                      <p className="text-xs text-slate-600">Research Priority Score</p>
                      <p className="font-display text-3xl font-bold text-slate-900">
                        {analysis.score} <span className="text-sm font-normal text-slate-500">/ 100</span>
                      </p>
                    </div>
                    <div className="flex items-center gap-2">
                      <Badge
                        variant={
                          analysis.priority_band === 'high'
                            ? 'success'
                            : analysis.priority_band === 'medium'
                            ? 'default'
                            : 'secondary'
                        }
                      >
                        {analysis.priority_band.toUpperCase()} PRIORITY
                      </Badge>
                      <Badge variant="warning">Human Review Required</Badge>
                    </div>
                  </div>

                  <p className="text-xs text-slate-500 italic">{SCORE_DISCLAIMER}</p>

                  <div className="grid grid-cols-1 sm:grid-cols-2 gap-2.5 text-xs">
                    {[
                      ['Category Fit', analysis.score_breakdown.category_fit],
                      ['Website Opportunity', analysis.score_breakdown.website_opportunity],
                      ['Service Opportunity', analysis.score_breakdown.service_opportunity],
                      ['Contact Evidence', analysis.score_breakdown.contact_evidence],
                      ['Info Currency', analysis.score_breakdown.info_currency],
                    ].map(([label, factor]) => {
                      const f = factor as { score: number; max: number; reason: string };
                      return (
                        <div key={String(label)} className="rounded-lg border border-slate-200 p-3">
                          <div className="flex justify-between font-semibold text-slate-900">
                            <span>{String(label)}</span>
                            <span>
                              {f.score}/{f.max}
                            </span>
                          </div>
                          <p className="text-slate-600 mt-1">{f.reason}</p>
                        </div>
                      );
                    })}
                  </div>

                  <div>
                    <h4 className="text-xs font-semibold uppercase text-slate-500 mb-1">
                      Business Summary
                    </h4>
                    <p className="text-sm text-slate-800 leading-relaxed">
                      {analysis.output_json.business_summary}
                    </p>
                  </div>

                  {analysis.output_json.observations.length > 0 && (
                    <div>
                      <h4 className="text-xs font-semibold uppercase text-slate-500 mb-1.5">
                        Evidence-Backed Observations
                      </h4>
                      <ul className="space-y-1.5 text-xs">
                        {analysis.output_json.observations.map((obs, i) => (
                          <li key={i} className="rounded bg-slate-50 p-2 border border-slate-100">
                            <span className="text-slate-800">{obs.point}</span>
                            <span className="block text-[11px] font-mono text-indigo-600 mt-0.5">
                              Source: {obs.evidence_url}
                            </span>
                          </li>
                        ))}
                      </ul>
                    </div>
                  )}

                  {analysis.output_json.unknowns.length > 0 && (
                    <div>
                      <h4 className="text-xs font-semibold uppercase text-slate-500 mb-1">
                        Explicit Unknowns (Not Observed)
                      </h4>
                      <ul className="list-disc pl-5 text-xs text-slate-600 space-y-1">
                        {analysis.output_json.unknowns.map((u, i) => (
                          <li key={i}>{u}</li>
                        ))}
                      </ul>
                    </div>
                  )}

                  <div>
                    <h4 className="text-xs font-semibold uppercase text-slate-500 mb-1">
                      AI Pitch Angle Preview (For Human Review)
                    </h4>
                    <div className="rounded-lg border border-slate-200 bg-slate-50 p-3 text-xs text-slate-800 whitespace-pre-wrap">
                      {analysis.output_json.message_draft}
                    </div>
                  </div>
                </>
              )}
            </CardContent>
          </Card>

          {/* AI Sales Pitches Summary Card */}
          <Card>
            <CardHeader>
              <div className="flex flex-wrap items-center justify-between gap-2">
                <CardTitle className="flex items-center gap-2">
                  <FileText className="w-4 h-4 text-indigo-600" />
                  Personalised AI Sales Pitches ({pitches.length})
                </CardTitle>
                <div className="flex items-center gap-2">
                  <Button
                    size="sm"
                    variant="outline"
                    onClick={handleGeneratePitches}
                    disabled={generatingPitches}
                  >
                    <Sparkles className="w-3.5 h-3.5" />
                    {generatingPitches ? 'Generating...' : 'Generate 3 Styles'}
                  </Button>
                  <Link href={`/sales-pitches?lead_id=${lead.id}`}>
                    <Button size="sm">Open Pitch Studio</Button>
                  </Link>
                </div>
              </div>
            </CardHeader>
            <CardContent className="space-y-2.5 text-xs">
              {pitches.length === 0 ? (
                <p className="text-slate-500">
                  No sales pitches generated yet. Generate Short, Professional, and Friendly drafts to review, edit, and copy for manual contact.
                </p>
              ) : (
                pitches.map((p) => (
                  <div
                    key={p.id}
                    className="rounded-lg border border-slate-200 bg-slate-50 p-3 space-y-1.5"
                  >
                    <div className="flex items-center justify-between gap-2">
                      <span className="font-semibold uppercase text-slate-900">{p.style}</span>
                      <div className="flex items-center gap-1.5">
                        {p.grounding_verified === false && (
                          <Badge variant="warning">Review Grounding</Badge>
                        )}
                        {p.approved_by_founder && <Badge variant="success">Approved</Badge>}
                        <Badge variant="secondary">Copied {p.copied_count}x</Badge>
                      </div>
                    </div>
                    {p.subject_line && (
                      <p className="font-medium text-slate-800">{p.subject_line}</p>
                    )}
                    <p className="text-slate-600 line-clamp-2">{p.pitch_text}</p>
                  </div>
                ))
              )}
            </CardContent>
          </Card>
        </div>

        {/* Right Column: CRM Stage, Manual Activity Logging, Follow-ups, Timeline */}
        <div className="space-y-6">
          <Card>
            <CardHeader>
              <CardTitle>CRM Management</CardTitle>
            </CardHeader>
            <CardContent>
              <form onSubmit={handleSaveCrm} className="space-y-3.5">
                <div>
                  <Label htmlFor="stage">Pipeline Stage</Label>
                  <Select
                    id="stage"
                    value={pipelineStage}
                    onChange={(e) => setPipelineStage(e.target.value)}
                  >
                    {PIPELINE_STAGES.map((s) => (
                      <option key={s} value={s}>
                        {s}
                      </option>
                    ))}
                  </Select>
                </div>

                <div>
                  <Label htmlFor="svcInterest">Primary Service Interest</Label>
                  <Select
                    id="svcInterest"
                    value={serviceInterest}
                    onChange={(e) => setServiceInterest(e.target.value)}
                  >
                    <option value="">Unspecified</option>
                    {TECHSPIRE_SERVICES.map((svc) => (
                      <option key={svc} value={svc}>
                        {svc}
                      </option>
                    ))}
                  </Select>
                </div>

                <div>
                  <Label htmlFor="dealVal">Estimated Deal Value (USD)</Label>
                  <Input
                    id="dealVal"
                    type="number"
                    min={0}
                    value={dealValue}
                    onChange={(e) => setDealValue(e.target.value)}
                    placeholder="e.g. 2500"
                  />
                </div>

                {pipelineStage === 'Lost' && (
                  <div>
                    <Label htmlFor="lostReason">Lost Reason</Label>
                    <Input
                      id="lostReason"
                      value={lostReason}
                      onChange={(e) => setLostReason(e.target.value)}
                    />
                  </div>
                )}

                <div>
                  <Label htmlFor="notes">Notes</Label>
                  <Textarea
                    id="notes"
                    value={notes}
                    onChange={(e) => setNotes(e.target.value)}
                    placeholder="Discovery call notes, decision maker details..."
                  />
                </div>

                <Button type="submit" className="w-full" disabled={savingCrm}>
                  {savingCrm ? 'Saving...' : 'Save CRM Updates'}
                </Button>
              </form>
            </CardContent>
          </Card>

          <Card>
            <CardHeader>
              <CardTitle className="flex items-center gap-2">
                <ClipboardCheck className="w-4 h-4 text-indigo-600" />
                Record Manual Activity
              </CardTitle>
            </CardHeader>
            <CardContent>
              <form onSubmit={handleRecordManualActivity} className="space-y-3">
                <div>
                  <Label htmlFor="manualType">Founder Interaction Outcome</Label>
                  <Select
                    id="manualType"
                    value={manualActivityType}
                    onChange={(e) => setManualActivityType(e.target.value as ManualActivityType)}
                  >
                    {MANUAL_ACTIVITY_OPTIONS.map((opt) => (
                      <option key={opt.type} value={opt.type}>
                        {opt.label}
                      </option>
                    ))}
                  </Select>
                </div>
                <div>
                  <Label htmlFor="manualNotes">Activity Notes</Label>
                  <Textarea
                    id="manualNotes"
                    value={manualActivityNotes}
                    onChange={(e) => setManualActivityNotes(e.target.value)}
                    placeholder="e.g. Sent edited email pitch manually, scheduled intro call..."
                  />
                </div>
                <Button type="submit" variant="outline" className="w-full" disabled={savingActivity}>
                  {savingActivity ? 'Logging...' : 'Log Manual Activity'}
                </Button>
              </form>
            </CardContent>
          </Card>

          <Card>
            <CardHeader>
              <CardTitle className="flex items-center gap-2">
                <CalendarClock className="w-4 h-4 text-indigo-600" />
                Schedule Follow-up
              </CardTitle>
            </CardHeader>
            <CardContent>
              <form onSubmit={handleScheduleFollowup} className="space-y-3">
                <div>
                  <Label htmlFor="dueAt">Due Date &amp; Time</Label>
                  <Input
                    id="dueAt"
                    type="datetime-local"
                    required
                    value={followupDue}
                    onChange={(e) => setFollowupDue(e.target.value)}
                  />
                </div>
                <div>
                  <Label htmlFor="fuNotes">Reminder Notes</Label>
                  <Input
                    id="fuNotes"
                    value={followupNotes}
                    onChange={(e) => setFollowupNotes(e.target.value)}
                    placeholder="e.g. Follow up after sharing proposal"
                  />
                </div>
                <Button type="submit" variant="outline" className="w-full">
                  Create Follow-up
                </Button>
              </form>
            </CardContent>
          </Card>

          {activities.length > 0 && (
            <Card>
              <CardHeader>
                <CardTitle>Lead Activity Timeline</CardTitle>
              </CardHeader>
              <CardContent className="space-y-2.5">
                {activities.map((a) => (
                  <div key={a.id} className="text-xs border-l-2 border-indigo-200 pl-2.5">
                    <p className="text-slate-800">{a.description}</p>
                    <p className="text-[11px] text-slate-400">
                      {new Date(a.created_at).toLocaleString()}
                    </p>
                  </div>
                ))}
              </CardContent>
            </Card>
          )}
        </div>
      </div>
    </div>
  );
}
