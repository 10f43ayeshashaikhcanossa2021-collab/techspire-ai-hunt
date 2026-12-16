'use client';

import React, { Suspense, useCallback, useEffect, useState } from 'react';
import Link from 'next/link';
import { useSearchParams } from 'next/navigation';
import {
  Check,
  CheckCircle2,
  Copy,
  FileText,
  History,
  RefreshCw,
  Save,
  Sparkles,
} from 'lucide-react';
import { Badge } from '@/components/ui/badge';
import { Button } from '@/components/ui/button';
import { Card, CardContent, CardHeader, CardTitle } from '@/components/ui/card';
import { EmptyState } from '@/components/ui/empty-state';
import { Input } from '@/components/ui/input';
import { Label } from '@/components/ui/label';
import { PageHeader } from '@/components/ui/page-header';
import { Select } from '@/components/ui/select';
import { Tabs } from '@/components/ui/tabs';
import { Textarea } from '@/components/ui/textarea';
import { PITCH_STYLES } from '@/lib/constants';
import { useAuth } from '@/hooks/useAuth';
import { useOrgRealtime } from '@/hooks/useOrgRealtime';
import { useToast } from '@/hooks/useToast';
import { apiFetch, readApiJson } from '@/lib/firebase/apiFetch';
import type { Lead, PitchStyle, SalesPitch } from '@/types/domain';

function SalesPitchesInner() {
  const searchParams = useSearchParams();
  const initialLeadId = searchParams.get('lead_id') || '';
  const { firebaseConfigured, user } = useAuth();
  const { toast } = useToast();

  const [leads, setLeads] = useState<Lead[]>([]);
  const [selectedLeadId, setSelectedLeadId] = useState(initialLeadId);
  const [pitches, setPitches] = useState<SalesPitch[]>([]);
  const [activeStyle, setActiveStyle] = useState<PitchStyle>('professional');

  const [subjectLine, setSubjectLine] = useState('');
  const [pitchText, setPitchText] = useState('');
  const [changeNote, setChangeNote] = useState('');
  const [approved, setApproved] = useState(false);
  const [isDirty, setIsDirty] = useState(false);
  const [loadedPitchKey, setLoadedPitchKey] = useState('');

  const [loading, setLoading] = useState(true);
  const [generating, setGenerating] = useState(false);
  const [saving, setSaving] = useState(false);
  const [copiedId, setCopiedId] = useState<string | null>(null);

  const loadLeadsAndPitches = useCallback(async () => {
    if (!firebaseConfigured || !user || !user.emailVerified) {
      setLoading(false);
      return;
    }
    setLoading(true);
    try {
      const lRes = await apiFetch('/api/leads', { cache: 'no-store' });
      const { data: lData, errorMessage } = await readApiJson<{ leads?: Lead[] }>(lRes);
      if (lRes.ok) {
        const lList = lData?.leads || [];
        setLeads(lList);
        if (lList[0]) {
          setSelectedLeadId((prev) => prev || lList[0].id);
        }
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
    void loadLeadsAndPitches();
  }, [loadLeadsAndPitches]);

  const loadPitchesForLead = useCallback(async () => {
    if (!selectedLeadId || !firebaseConfigured || !user || !user.emailVerified) return;
    try {
      const res = await apiFetch(`/api/pitches?lead_id=${selectedLeadId}`, {
        cache: 'no-store',
      });
      const { data } = await readApiJson<{ pitches?: SalesPitch[] }>(res);
      if (res.ok) {
        setPitches(data?.pitches || []);
      }
    } catch {
      // handled gracefully
    }
  }, [selectedLeadId, firebaseConfigured, user]);

  useEffect(() => {
    void loadPitchesForLead();
  }, [loadPitchesForLead]);

  useOrgRealtime(['pitch_drafts', 'leads'], () => {
    void loadLeadsAndPitches();
    void loadPitchesForLead();
  });

  const currentPitch = pitches.find((p) => p.style === activeStyle) || null;
  const currentPitchKey = currentPitch
    ? `${currentPitch.id}:${currentPitch.updated_at}`
    : `none:${selectedLeadId}:${activeStyle}`;

  useEffect(() => {
    const contextChanged =
      !loadedPitchKey ||
      loadedPitchKey.split(':')[0] !== currentPitchKey.split(':')[0];

    if (!contextChanged && isDirty) {
      return;
    }

    if (currentPitch) {
      setSubjectLine(currentPitch.subject_line);
      setPitchText(currentPitch.pitch_text);
      setApproved(currentPitch.approved_by_founder);
      setChangeNote('');
    } else {
      setSubjectLine('');
      setPitchText('');
      setApproved(false);
    }
    setIsDirty(false);
    setLoadedPitchKey(currentPitchKey);
  }, [currentPitch, currentPitchKey, loadedPitchKey, isDirty]);

  const handleGenerate = async (styles?: PitchStyle[]) => {
    if (!selectedLeadId) return;
    setGenerating(true);
    try {
      const res = await apiFetch('/api/pitches', {
        method: 'POST',
        headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify({
          lead_id: selectedLeadId,
          styles,
        }),
      });
      const { errorMessage } = await readApiJson(res);
      if (!res.ok) {
        toast({ title: 'Pitch generation failed', description: errorMessage || undefined, variant: 'error' });
        return;
      }
      toast({
        title: styles ? `Regenerated ${styles[0]} pitch` : 'Generated 3 pitch styles',
        description: 'Review, edit, approve, and copy manually.',
        variant: 'success',
      });
      setIsDirty(false);
      await loadPitchesForLead();
    } catch (err) {
      toast({ title: 'Pitch generation failed', description: err instanceof Error ? err.message : 'Network error.', variant: 'error' });
    } finally {
      setGenerating(false);
    }
  };

  const handleSaveVersion = async (e: React.FormEvent) => {
    e.preventDefault();
    if (!currentPitch) return;
    setSaving(true);
    try {
      const res = await apiFetch(`/api/pitches/${currentPitch.id}`, {
        method: 'PATCH',
        headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify({
          subject_line: subjectLine,
          pitch_text: pitchText,
          approved_by_founder: approved,
          change_note: changeNote || 'Founder edit',
        }),
      });
      const { errorMessage } = await readApiJson(res);
      if (!res.ok) {
        toast({ title: 'Failed to save pitch', description: errorMessage || undefined, variant: 'error' });
        return;
      }
      setIsDirty(false);
      toast({ title: 'Pitch version saved', variant: 'success' });
      await loadPitchesForLead();
    } catch (err) {
      toast({ title: 'Failed to save pitch', description: err instanceof Error ? err.message : 'Network error.', variant: 'error' });
    } finally {
      setSaving(false);
    }
  };

  const handleCopyOnly = async () => {
    if (!currentPitch) return;
    const textToCopy = subjectLine
      ? `Subject: ${subjectLine}\n\n${pitchText}`
      : pitchText;
    try {
      await navigator.clipboard.writeText(textToCopy);
    } catch {
      toast({
        title: 'Clipboard copy blocked',
        description: 'Copy the text manually from the editor.',
        variant: 'error',
      });
      return;
    }
    setCopiedId(currentPitch.id);
    setTimeout(() => setCopiedId(null), 2500);

    // Record manual copy event in CRM without sending any automated message
    try {
      const res = await apiFetch(`/api/pitches/${currentPitch.id}`, {
        method: 'PATCH',
        headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify({
          subject_line: subjectLine,
          pitch_text: pitchText,
          record_copy: true,
        }),
      });

      const { errorMessage } = await readApiJson(res);
      if (!res.ok) {
        toast({ title: 'Copied locally, but failed to log copy count', description: errorMessage || undefined, variant: 'error' });
        return;
      }

      setIsDirty(false);
      toast({
        title: 'Pitch copied to clipboard',
        description: 'Copied locally for your manual contact. No automated message was sent.',
        variant: 'success',
      });
      await loadPitchesForLead();
    } catch (err) {
      toast({
        title: 'Copied locally, but failed to log copy count',
        description: err instanceof Error ? err.message : 'Network error.',
        variant: 'error',
      });
    }
  };

  const selectedLead = leads.find((l) => l.id === selectedLeadId) || null;

  return (
    <div className="space-y-6">
      <PageHeader
        title="AI Sales Pitches"
        description="Generate personalised pitches in 3 writing styles from verified research. Review, edit, approve, and copy manually—nothing is ever sent automatically."
      />

      {loading ? (
        <Card className="h-48 animate-pulse bg-slate-100" />
      ) : leads.length === 0 ? (
        <EmptyState
          icon={FileText}
          title="No leads available for pitch generation"
          description="Discover and research leads first so Gemini can craft personalised, evidence-backed sales pitches."
          action={
            <Link href="/find-leads">
              <Button>Find Leads</Button>
            </Link>
          }
        />
      ) : (
        <>
          <Card>
            <CardContent className="p-5 flex flex-col md:flex-row md:items-end justify-between gap-4">
              <div className="flex-1 min-w-0">
                <Label htmlFor="leadPicker">Select Researched Lead</Label>
                <Select
                  id="leadPicker"
                  value={selectedLeadId}
                  onChange={(e) => setSelectedLeadId(e.target.value)}
                >
                  {leads.map((l) => (
                    <option key={l.id} value={l.id}>
                      {l.business_name} ({l.category} &middot; {l.city || 'No city'})
                      {l.latest_analysis ? ` — Score ${l.latest_analysis.score}/100` : ''}
                    </option>
                  ))}
                </Select>
              </div>
              <div className="flex items-center gap-2 shrink-0">
                {selectedLead && (
                  <Link href={`/leads/${selectedLead.id}`}>
                    <Button variant="outline">View Lead Research</Button>
                  </Link>
                )}
                <Button onClick={() => handleGenerate()} disabled={generating || !selectedLeadId}>
                  <Sparkles className="w-4 h-4" />
                  {generating ? 'Generating Pitches...' : 'Generate All 3 Styles'}
                </Button>
              </div>
            </CardContent>
          </Card>

          <Tabs
            value={activeStyle}
            onChange={(v) => setActiveStyle(v as PitchStyle)}
            tabs={PITCH_STYLES.map((st) => ({
              id: st.id,
              label: st.label,
            }))}
          />

          {!currentPitch ? (
            <EmptyState
              icon={Sparkles}
              title={`No ${activeStyle} pitch generated yet`}
              description="Click Generate All 3 Styles above to create Short, Professional, and Friendly pitches grounded in this lead's research."
              action={
                <Button onClick={() => handleGenerate([activeStyle])} disabled={generating}>
                  Generate {activeStyle} pitch
                </Button>
              }
            />
          ) : (
            <div className="grid grid-cols-1 lg:grid-cols-3 gap-6">
              {/* Editable Pitch Composer + Copy */}
              <div className="lg:col-span-2 space-y-6">
                <Card>
                  <CardHeader>
                    <div className="flex flex-wrap items-center justify-between gap-2">
                      <CardTitle className="flex items-center gap-2">
                        <FileText className="w-4 h-4 text-indigo-600" />
                        Pitch Preview &amp; Editor ({activeStyle})
                      </CardTitle>
                      <div className="flex items-center gap-2">
                        {currentPitch.approved_by_founder && (
                          <Badge variant="success">Founder Approved</Badge>
                        )}
                        <Badge variant="secondary">
                          Copied {currentPitch.copied_count}x
                        </Badge>
                      </div>
                    </div>
                  </CardHeader>
                  <CardContent>
                    {currentPitch.grounding_verified === false &&
                      (currentPitch.ungrounded_claims?.length || 0) > 0 && (
                        <div className="mb-4 rounded-lg border border-amber-300 bg-amber-50 p-3 text-xs text-amber-900 space-y-1">
                          <p className="font-semibold">
                            Grounding Review Needed ({currentPitch.ungrounded_claims!.length} flagged claim(s))
                          </p>
                          <ul className="list-disc pl-4 space-y-0.5">
                            {currentPitch.ungrounded_claims!.map((claim, idx) => (
                              <li key={idx}>{claim}</li>
                            ))}
                          </ul>
                        </div>
                      )}
                    <form onSubmit={handleSaveVersion} className="space-y-4">
                      <div>
                        <Label htmlFor="subj">Subject / Opening Line</Label>
                        <Input
                          id="subj"
                          value={subjectLine}
                          onChange={(e) => {
                            setSubjectLine(e.target.value);
                            setIsDirty(true);
                          }}
                        />
                      </div>

                      <div>
                        <Label htmlFor="body">Personalised Pitch Body (Editable)</Label>
                        <Textarea
                          id="body"
                          className="min-h-[220px] leading-relaxed"
                          value={pitchText}
                          onChange={(e) => {
                            setPitchText(e.target.value);
                            setIsDirty(true);
                          }}
                          required
                        />
                      </div>

                      <div className="grid grid-cols-1 sm:grid-cols-2 gap-3 items-center">
                        <div>
                          <Label htmlFor="note">Revision Note (Optional)</Label>
                          <Input
                            id="note"
                            value={changeNote}
                            onChange={(e) => setChangeNote(e.target.value)}
                            placeholder="e.g. Tailored call-to-action"
                          />
                        </div>
                        <label className="flex items-center gap-2 pt-5 text-sm font-medium text-slate-700 cursor-pointer">
                          <input
                            type="checkbox"
                            checked={approved}
                            onChange={(e) => {
                              setApproved(e.target.checked);
                              setIsDirty(true);
                            }}
                            className="rounded border-slate-300 text-indigo-600"
                          />
                          <CheckCircle2 className="w-4 h-4 text-emerald-600" />
                          <span>Founder approved for manual contact</span>
                        </label>
                      </div>

                      <div className="flex flex-wrap items-center justify-between gap-3 pt-2 border-t border-slate-100">
                        <div className="flex flex-wrap items-center gap-2">
                          <Button type="submit" disabled={saving}>
                            <Save className="w-4 h-4" />
                            {saving ? 'Saving...' : 'Save Pitch Version'}
                          </Button>
                          <Button
                            type="button"
                            variant="outline"
                            disabled={generating}
                            onClick={() => handleGenerate([activeStyle])}
                          >
                            <RefreshCw className="w-4 h-4" />
                            Regenerate {activeStyle}
                          </Button>
                        </div>

                        <Button type="button" variant="navy" onClick={handleCopyOnly}>
                          {copiedId === currentPitch.id ? (
                            <>
                              <Check className="w-4 h-4" /> Copied!
                            </>
                          ) : (
                            <>
                              <Copy className="w-4 h-4" /> Copy Pitch Text
                            </>
                          )}
                        </Button>
                      </div>
                    </form>
                  </CardContent>
                </Card>
              </div>

              {/* Structural Breakdown + Version History */}
              <div className="space-y-6">
                <Card>
                  <CardHeader>
                    <CardTitle className="text-sm">Pitch Structure Breakdown</CardTitle>
                  </CardHeader>
                  <CardContent className="space-y-3 text-xs">
                    <div>
                      <p className="font-semibold text-slate-700">1. Introduction</p>
                      <p className="text-slate-600 mt-0.5">{currentPitch.introduction}</p>
                    </div>
                    <div>
                      <p className="font-semibold text-slate-700">2. Evidence Observation</p>
                      <p className="text-slate-600 mt-0.5">{currentPitch.observation}</p>
                    </div>
                    <div>
                      <p className="font-semibold text-slate-700">3. Recommended Service</p>
                      <Badge className="mt-1">{currentPitch.recommended_service}</Badge>
                    </div>
                    <div>
                      <p className="font-semibold text-slate-700">4. Value Proposition</p>
                      <p className="text-slate-600 mt-0.5">{currentPitch.value_proposition}</p>
                    </div>
                    <div>
                      <p className="font-semibold text-slate-700">5. Call to Action</p>
                      <p className="text-slate-600 mt-0.5">{currentPitch.call_to_action}</p>
                    </div>
                  </CardContent>
                </Card>

                <Card>
                  <CardHeader>
                    <CardTitle className="flex items-center gap-2 text-sm">
                      <History className="w-4 h-4 text-indigo-600" />
                      Pitch Version History ({currentPitch.versions?.length || 0})
                    </CardTitle>
                  </CardHeader>
                  <CardContent className="space-y-3">
                    {(currentPitch.versions || []).length === 0 ? (
                      <p className="text-xs text-slate-500">No saved revisions yet.</p>
                    ) : (
                      currentPitch.versions!.map((ver) => (
                        <div
                          key={ver.id}
                          className="rounded-lg border border-slate-200 bg-slate-50 p-2.5 text-xs space-y-1"
                        >
                          <div className="flex items-center justify-between font-semibold text-slate-800">
                            <span>Version {ver.version_number}</span>
                            <span className="text-[11px] font-normal text-slate-400">
                              {new Date(ver.created_at).toLocaleString()}
                            </span>
                          </div>
                          <p className="text-[11px] text-indigo-600">{ver.change_note}</p>
                          <button
                            type="button"
                            onClick={() => setPitchText(ver.pitch_text)}
                            className="text-[11px] font-medium text-slate-600 hover:text-indigo-600 underline cursor-pointer"
                          >
                            Load this version into editor
                          </button>
                        </div>
                      ))
                    )}
                  </CardContent>
                </Card>
              </div>
            </div>
          )}
        </>
      )}
    </div>
  );
}

export default function SalesPitchesPage() {
  return (
    <Suspense fallback={<Card className="h-48 animate-pulse bg-slate-100" />}>
      <SalesPitchesInner />
    </Suspense>
  );
}
