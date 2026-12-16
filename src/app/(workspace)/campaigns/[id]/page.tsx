'use client';

import React, { useCallback, useEffect, useState } from 'react';
import Link from 'next/link';
import { useParams } from 'next/navigation';
import {
  Archive,
  ArrowLeft,
  ExternalLink,
  History,
  Loader2,
  Pause,
  Pencil,
  Play,
  Save,
  Search,
  X,
  Zap,
} from 'lucide-react';
import { Badge } from '@/components/ui/badge';
import { Button } from '@/components/ui/button';
import { Card, CardContent, CardHeader, CardTitle } from '@/components/ui/card';
import { Input } from '@/components/ui/input';
import { Label } from '@/components/ui/label';
import { PageHeader } from '@/components/ui/page-header';
import { Select } from '@/components/ui/select';
import { Table, TableBody, TableCell, TableHead, TableHeader, TableRow } from '@/components/ui/table';
import { Textarea } from '@/components/ui/textarea';
import {
  BUSINESS_CATEGORIES,
  BUSINESS_SIZES,
  CAMPAIGN_OBJECTIVES,
  TECHSPIRE_SERVICES,
} from '@/lib/constants';
import { useAuth } from '@/hooks/useAuth';
import { useOrgRealtime } from '@/hooks/useOrgRealtime';
import { useToast } from '@/hooks/useToast';
import { apiFetch, readApiJson } from '@/lib/firebase/apiFetch';
import type { Activity, Campaign, DiscoveryJob, Lead } from '@/types/domain';

export default function CampaignDetailPage() {
  const params = useParams<{ id: string }>();
  const { firebaseConfigured, user } = useAuth();
  const { toast } = useToast();
  const [campaign, setCampaign] = useState<Campaign | null>(null);
  const [leads, setLeads] = useState<Lead[]>([]);
  const [jobs, setJobs] = useState<DiscoveryJob[]>([]);
  const [activities, setActivities] = useState<Activity[]>([]);
  const [loading, setLoading] = useState(true);
  const [runningPipeline, setRunningPipeline] = useState(false);
  const [pipelineProgress, setPipelineProgress] = useState<string | null>(null);

  const [editing, setEditing] = useState(false);
  const [saving, setSaving] = useState(false);
  const [editName, setEditName] = useState('');
  const [editLocation, setEditLocation] = useState('');
  const [editCountry, setEditCountry] = useState('');
  const [editCategory, setEditCategory] = useState('');
  const [editKeywords, setEditKeywords] = useState('');
  const [editMaxRecords, setEditMaxRecords] = useState('50');
  const [editDescription, setEditDescription] = useState('');
  const [editServices, setEditServices] = useState<string[]>([]);
  const [editBusinessSize, setEditBusinessSize] = useState('');
  const [editObjective, setEditObjective] = useState('');
  const [editIcp, setEditIcp] = useState('');
  const [editWebsiteOnly, setEditWebsiteOnly] = useState(false);
  const [editPhoneOnly, setEditPhoneOnly] = useState(false);
  const [editLocalityFilter, setEditLocalityFilter] = useState('');
  const [editMinScore, setEditMinScore] = useState('');

  const populateEditForm = (c: Campaign) => {
    setEditName(c.name);
    setEditLocation(c.location);
    setEditCountry(c.country || '');
    setEditCategory(c.category);
    setEditKeywords(c.keywords || '');
    setEditMaxRecords(String(c.max_records || 50));
    setEditDescription(c.description || '');
    setEditServices(c.services || []);
    setEditBusinessSize(c.business_size || BUSINESS_SIZES[0]);
    setEditObjective(c.objective || CAMPAIGN_OBJECTIVES[0]);
    setEditIcp(c.ideal_customer_profile || '');
    setEditWebsiteOnly(Boolean(c.website_available_only));
    setEditPhoneOnly(Boolean(c.phone_available_only));
    setEditLocalityFilter(c.locality_filter || '');
    setEditMinScore(c.min_score_filter != null ? String(c.min_score_filter) : '');
  };

  const loadData = useCallback(async () => {
    if (!firebaseConfigured || !user || !user.emailVerified) {
      setLoading(false);
      return;
    }
    setLoading(true);
    try {
      const res = await apiFetch(`/api/campaigns/${params.id}`, { cache: 'no-store' });
      const { data, errorMessage } = await readApiJson<{
        campaign?: Campaign;
        leads?: Lead[];
        jobs?: DiscoveryJob[];
        activities?: Activity[];
      }>(res);
      if (res.ok && data) {
        setCampaign(data.campaign || null);
        if (data.campaign) populateEditForm(data.campaign);
        setLeads(data.leads || []);
        setJobs(data.jobs || []);
        setActivities(data.activities || []);
      } else if (errorMessage) {
        toast({ title: 'Failed to load campaign', description: errorMessage, variant: 'error' });
      }
    } catch (err) {
      toast({ title: 'Failed to load campaign', description: err instanceof Error ? err.message : 'Network error.', variant: 'error' });
    } finally {
      setLoading(false);
    }
  }, [firebaseConfigured, user, params.id, toast]);

  useEffect(() => {
    void loadData();
  }, [loadData]);

  useOrgRealtime(['campaigns', 'leads', 'research_jobs', 'activities'], () => {
    void loadData();
  });

  const toggleStatus = async () => {
    if (!campaign) return;
    const action = campaign.status === 'active' ? 'pause' : 'start';
    try {
      const res = await apiFetch(`/api/campaigns/${campaign.id}/${action}`, {
        method: 'POST',
      });
      const { errorMessage } = await readApiJson(res);
      if (!res.ok) {
        toast({
          title: action === 'pause' ? 'Failed to pause campaign' : 'Failed to start campaign',
          description: errorMessage || undefined,
          variant: 'error',
        });
        return;
      }
      toast({
        title: action === 'pause' ? 'Campaign paused' : 'Campaign started',
        variant: 'success',
      });
      void loadData();
    } catch (err) {
      toast({
        title: action === 'pause' ? 'Failed to pause campaign' : 'Failed to start campaign',
        description: err instanceof Error ? err.message : 'Network error.',
        variant: 'error',
      });
    }
  };

  const handleArchive = async () => {
    if (!campaign) return;
    const nextStatus = campaign.status === 'archived' ? 'active' : 'archived';
    try {
      const res = await apiFetch(`/api/campaigns/${campaign.id}`, {
        method: 'PATCH',
        headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify({ status: nextStatus }),
      });
      const { errorMessage } = await readApiJson(res);
      if (!res.ok) {
        toast({
          title: nextStatus === 'archived' ? 'Failed to archive campaign' : 'Failed to restore campaign',
          description: errorMessage || undefined,
          variant: 'error',
        });
        return;
      }
      toast({
        title: nextStatus === 'archived' ? 'Campaign archived' : 'Campaign restored',
        variant: 'info',
      });
      void loadData();
    } catch (err) {
      toast({
        title: nextStatus === 'archived' ? 'Failed to archive campaign' : 'Failed to restore campaign',
        description: err instanceof Error ? err.message : 'Network error.',
        variant: 'error',
      });
    }
  };

  const toggleService = (service: string) => {
    setEditServices((prev) =>
      prev.includes(service) ? prev.filter((s) => s !== service) : [...prev, service]
    );
  };

  const handleSaveEdit = async (e: React.FormEvent) => {
    e.preventDefault();
    if (!campaign) return;
    if (editServices.length === 0) {
      toast({ title: 'Select at least one service', variant: 'error' });
      return;
    }

    setSaving(true);
    try {
      const res = await apiFetch(`/api/campaigns/${campaign.id}`, {
        method: 'PATCH',
        headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify({
          name: editName,
          location: editLocation,
          country: editCountry,
          category: editCategory,
          keywords: editKeywords,
          max_records: Number(editMaxRecords) || 50,
          description: editDescription,
          services: editServices,
          business_size: editBusinessSize,
          objective: editObjective,
          ideal_customer_profile: editIcp,
          website_available_only: editWebsiteOnly,
          phone_available_only: editPhoneOnly,
          locality_filter: editLocalityFilter,
          min_score_filter: editMinScore ? Number(editMinScore) : null,
        }),
      });
      const { errorMessage } = await readApiJson(res);
      if (!res.ok) {
        toast({ title: 'Update failed', description: errorMessage || undefined, variant: 'error' });
        return;
      }
      toast({ title: 'Campaign updated', variant: 'success' });
      setEditing(false);
      void loadData();
    } catch (err) {
      toast({ title: 'Update failed', description: err instanceof Error ? err.message : 'Network error.', variant: 'error' });
    } finally {
      setSaving(false);
    }
  };

  const handleRunPipeline = async () => {
    if (!campaign) return;
    setRunningPipeline(true);
    setPipelineProgress(`Running full pipeline across ${leads.length} lead(s)...`);
    try {
      const res = await apiFetch(`/api/campaigns/${campaign.id}/run-pipeline`, {
        method: 'POST',
      });
      const { data, errorMessage } = await readApiJson<{
        cancelled?: boolean;
        processed_count?: number;
        remaining_count?: number;
      }>(res);
      if (!res.ok) {
        toast({
          title: 'Pipeline notice',
          description: errorMessage || 'Failed to complete pipeline.',
          variant: 'error',
        });
      } else if (data?.cancelled) {
        toast({
          title: 'Pipeline Cancelled',
          description: `Processed ${data.processed_count || 0} lead(s) before cancellation.`,
          variant: 'info',
        });
        void loadData();
      } else if ((data?.remaining_count || 0) > 0) {
        toast({
          title: 'Batch Completed (More Queued)',
          description: `Processed ${data?.processed_count || 0} lead(s). ${data?.remaining_count} remaining lead(s) queued in Campaign Monitor.`,
          variant: 'info',
        });
        void loadData();
      } else {
        toast({
          title: 'Pipeline Completed',
          description: `Processed ${data?.processed_count || 0} lead(s) through research, scoring, and pitch drafting.`,
          variant: 'success',
        });
        void loadData();
      }
    } catch (err) {
      toast({
        title: 'Pipeline error',
        description: err instanceof Error ? err.message : 'Error executing pipeline.',
        variant: 'error',
      });
    } finally {
      setRunningPipeline(false);
      setPipelineProgress(null);
    }
  };

  if (loading) {
    return <Card className="h-48 animate-pulse bg-slate-100" />;
  }

  if (!campaign) {
    return (
      <Card>
        <CardContent className="p-6 text-sm text-slate-600">
          Campaign not found.{' '}
          <Link href="/campaigns" className="text-indigo-600 underline">
            Return to campaigns
          </Link>
        </CardContent>
      </Card>
    );
  }

  const researchedCount = leads.filter((l) => l.pipeline_stage !== 'New').length;
  const qualifiedOrHigher = leads.filter((l) =>
    ['Qualified', 'Pitch Ready', 'Contacted Manually', 'Responded', 'Interested', 'Meeting Scheduled', 'Proposal Shared', 'Won'].includes(l.pipeline_stage)
  ).length;

  return (
    <div className="space-y-6">
      <PageHeader
        title={campaign.name}
        description={`${campaign.category} in ${campaign.location} · Max ${campaign.max_records} records`}
        actions={
          <>
            <Link href="/campaigns">
              <Button variant="outline">
                <ArrowLeft className="w-4 h-4" />
                Campaigns
              </Button>
            </Link>
            <Button variant="outline" onClick={() => setEditing((v) => !v)}>
              {editing ? <X className="w-4 h-4" /> : <Pencil className="w-4 h-4" />}
              {editing ? 'Cancel Edit' : 'Edit'}
            </Button>
            <Button variant="outline" onClick={toggleStatus} disabled={campaign.status === 'archived'}>
              {campaign.status === 'active' ? (
                <>
                  <Pause className="w-4 h-4" /> Pause
                </>
              ) : (
                <>
                  <Play className="w-4 h-4" /> Start
                </>
              )}
            </Button>
            <Button variant="outline" onClick={handleArchive}>
              <Archive className="w-4 h-4" />
              {campaign.status === 'archived' ? 'Restore' : 'Archive'}
            </Button>
            <Link href={`/find-leads?campaign_id=${campaign.id}`}>
              <Button variant="outline">
                <Search className="w-4 h-4" />
                Discover Leads
              </Button>
            </Link>
            <Button
              onClick={handleRunPipeline}
              disabled={runningPipeline || campaign.status === 'paused' || campaign.status === 'archived' || leads.length === 0}
              className="bg-indigo-600 hover:bg-indigo-700 text-white"
            >
              {runningPipeline ? (
                <>
                  <Loader2 className="w-4 h-4 animate-spin" />
                  Running Pipeline...
                </>
              ) : (
                <>
                  <Zap className="w-4 h-4" />
                  Run Pipeline
                </>
              )}
            </Button>
          </>
        }
      />

      {pipelineProgress && (
        <Card className="border-indigo-300 bg-indigo-50/50">
          <CardContent className="p-4 flex items-center gap-3">
            <Loader2 className="w-5 h-5 animate-spin text-indigo-600" />
            <div className="text-sm font-medium text-indigo-900">
              {pipelineProgress}
            </div>
          </CardContent>
        </Card>
      )}

      {editing && (
        <Card className="border-indigo-200">
          <CardHeader>
            <CardTitle>Edit Campaign Settings</CardTitle>
          </CardHeader>
          <CardContent>
            <form onSubmit={handleSaveEdit} className="space-y-4">
              <div className="grid grid-cols-1 sm:grid-cols-2 gap-4">
                <div>
                  <Label htmlFor="editName">Campaign Name *</Label>
                  <Input
                    id="editName"
                    required
                    value={editName}
                    onChange={(e) => setEditName(e.target.value)}
                  />
                </div>
                <div>
                  <Label htmlFor="editCategory">Business Category *</Label>
                  <Select
                    id="editCategory"
                    value={editCategory}
                    onChange={(e) => setEditCategory(e.target.value)}
                  >
                    {BUSINESS_CATEGORIES.map((cat) => (
                      <option key={cat} value={cat}>
                        {cat}
                      </option>
                    ))}
                  </Select>
                </div>
              </div>

              <div className="grid grid-cols-1 sm:grid-cols-3 gap-4">
                <div>
                  <Label htmlFor="editLocation">Target Location *</Label>
                  <Input
                    id="editLocation"
                    required
                    value={editLocation}
                    onChange={(e) => setEditLocation(e.target.value)}
                  />
                </div>
                <div>
                  <Label htmlFor="editCountry">Country</Label>
                  <Input
                    id="editCountry"
                    value={editCountry}
                    onChange={(e) => setEditCountry(e.target.value)}
                  />
                </div>
                <div>
                  <Label htmlFor="editMax">Max Records</Label>
                  <Input
                    id="editMax"
                    type="number"
                    min={1}
                    max={500}
                    value={editMaxRecords}
                    onChange={(e) => setEditMaxRecords(e.target.value)}
                  />
                </div>
              </div>

              <div>
                <Label htmlFor="editKeywords">Relevant Keywords</Label>
                <Input
                  id="editKeywords"
                  value={editKeywords}
                  onChange={(e) => setEditKeywords(e.target.value)}
                  placeholder="Comma-separated search keywords"
                />
              </div>

              <div>
                <Label>TechSpire Services Offered *</Label>
                <div className="grid grid-cols-1 sm:grid-cols-2 gap-2 mt-1">
                  {TECHSPIRE_SERVICES.map((svc) => (
                    <label
                      key={svc}
                      className={`flex items-center gap-2 rounded-lg border px-3 py-2 text-xs cursor-pointer ${
                        editServices.includes(svc)
                          ? 'border-indigo-400 bg-indigo-50 text-indigo-900'
                          : 'border-slate-200 bg-white text-slate-700'
                      }`}
                    >
                      <input
                        type="checkbox"
                        checked={editServices.includes(svc)}
                        onChange={() => toggleService(svc)}
                      />
                      <span>{svc}</span>
                    </label>
                  ))}
                </div>
              </div>

              <div className="grid grid-cols-1 sm:grid-cols-2 gap-4">
                <div>
                  <Label htmlFor="editSize">Business Size</Label>
                  <Select
                    id="editSize"
                    value={editBusinessSize}
                    onChange={(e) => setEditBusinessSize(e.target.value)}
                  >
                    {BUSINESS_SIZES.map((s) => (
                      <option key={s} value={s}>
                        {s}
                      </option>
                    ))}
                  </Select>
                </div>
                <div>
                  <Label htmlFor="editObjective">Objective</Label>
                  <Select
                    id="editObjective"
                    value={editObjective}
                    onChange={(e) => setEditObjective(e.target.value)}
                  >
                    {CAMPAIGN_OBJECTIVES.map((o) => (
                      <option key={o} value={o}>
                        {o}
                      </option>
                    ))}
                  </Select>
                </div>
              </div>

              <div>
                <Label htmlFor="editIcp">Ideal Customer Profile (ICP)</Label>
                <Input
                  id="editIcp"
                  value={editIcp}
                  onChange={(e) => setEditIcp(e.target.value)}
                />
              </div>

              <div className="grid grid-cols-1 sm:grid-cols-2 gap-4">
                <label className="flex items-center gap-2 rounded-lg border border-slate-200 px-3 py-2 text-xs text-slate-700 cursor-pointer">
                  <input
                    type="checkbox"
                    checked={editWebsiteOnly}
                    onChange={(e) => setEditWebsiteOnly(e.target.checked)}
                  />
                  <span>Website available only</span>
                </label>
                <label className="flex items-center gap-2 rounded-lg border border-slate-200 px-3 py-2 text-xs text-slate-700 cursor-pointer">
                  <input
                    type="checkbox"
                    checked={editPhoneOnly}
                    onChange={(e) => setEditPhoneOnly(e.target.checked)}
                  />
                  <span>Phone number available only</span>
                </label>
              </div>

              <div className="grid grid-cols-1 sm:grid-cols-2 gap-4">
                <div>
                  <Label htmlFor="editLocality">Locality Filter</Label>
                  <Input
                    id="editLocality"
                    value={editLocalityFilter}
                    onChange={(e) => setEditLocalityFilter(e.target.value)}
                  />
                </div>
                <div>
                  <Label htmlFor="editMinScore">Minimum Score Threshold (0-100)</Label>
                  <Input
                    id="editMinScore"
                    type="number"
                    min={0}
                    max={100}
                    value={editMinScore}
                    onChange={(e) => setEditMinScore(e.target.value)}
                  />
                </div>
              </div>

              <div>
                <Label htmlFor="editDesc">Campaign Brief</Label>
                <Textarea
                  id="editDesc"
                  value={editDescription}
                  onChange={(e) => setEditDescription(e.target.value)}
                />
              </div>

              <div className="flex justify-end gap-2">
                <Button type="button" variant="outline" onClick={() => setEditing(false)}>
                  Cancel
                </Button>
                <Button type="submit" disabled={saving}>
                  <Save className="w-4 h-4" />
                  {saving ? 'Saving...' : 'Save Campaign Changes'}
                </Button>
              </div>
            </form>
          </CardContent>
        </Card>
      )}

      <div className="grid grid-cols-2 md:grid-cols-4 gap-4">
        <Card>
          <CardContent className="p-4">
            <p className="text-xs text-slate-500">Status</p>
            <Badge
              className="mt-1"
              variant={
                campaign.status === 'active'
                  ? 'success'
                  : campaign.status === 'paused'
                  ? 'warning'
                  : 'secondary'
              }
            >
              {campaign.status}
            </Badge>
          </CardContent>
        </Card>
        <Card>
          <CardContent className="p-4">
            <p className="text-xs text-slate-500">Saved Leads</p>
            <p className="font-display text-2xl font-bold text-slate-900 mt-1">{leads.length}</p>
          </CardContent>
        </Card>
        <Card>
          <CardContent className="p-4">
            <p className="text-xs text-slate-500">Progressed / Researched</p>
            <p className="font-display text-2xl font-bold text-indigo-600 mt-1">
              {researchedCount} <span className="text-xs font-normal text-slate-400">({qualifiedOrHigher} qualified+)</span>
            </p>
          </CardContent>
        </Card>
        <Card>
          <CardContent className="p-4">
            <p className="text-xs text-slate-500">Discovery Runs</p>
            <p className="font-display text-2xl font-bold text-slate-900 mt-1">{jobs.length}</p>
          </CardContent>
        </Card>
      </div>

      <Card>
        <CardHeader>
          <CardTitle>Campaign Parameters &amp; Metadata</CardTitle>
        </CardHeader>
        <CardContent className="grid grid-cols-1 md:grid-cols-2 gap-4 text-xs">
          <div className="space-y-1.5">
            <p className="text-slate-500">Services Offered</p>
            <div className="flex flex-wrap gap-1.5">
              {campaign.services.map((s) => (
                <Badge key={s} variant="default">
                  {s}
                </Badge>
              ))}
            </div>
          </div>
          <div className="space-y-1 text-slate-600">
            <p>
              <strong className="text-slate-900">Keywords:</strong>{' '}
              {campaign.keywords || 'Unspecified'}
            </p>
            <p>
              <strong className="text-slate-900">Objective:</strong> {campaign.objective}
            </p>
            <p>
              <strong className="text-slate-900">Target Business Size:</strong>{' '}
              {campaign.business_size}
            </p>
            <p>
              <strong className="text-slate-900">Created:</strong>{' '}
              {new Date(campaign.created_at).toLocaleDateString()} &middot;{' '}
              <strong className="text-slate-900">Updated:</strong>{' '}
              {new Date(campaign.updated_at).toLocaleDateString()}
            </p>
          </div>
          {campaign.description && (
            <div className="md:col-span-2 rounded-lg border border-slate-100 bg-slate-50 p-3 text-slate-700">
              {campaign.description}
            </div>
          )}
        </CardContent>
      </Card>

      <Card>
        <CardHeader>
          <CardTitle>Campaign Leads ({leads.length})</CardTitle>
        </CardHeader>
        <CardContent className="p-0">
          {leads.length === 0 ? (
            <div className="p-6 text-sm text-slate-500">
              No leads saved to this campaign yet.{' '}
              <Link
                href={`/find-leads?campaign_id=${campaign.id}`}
                className="text-indigo-600 font-medium underline"
              >
                Run lead discovery
              </Link>
            </div>
          ) : (
            <Table>
              <TableHeader>
                <TableRow>
                  <TableHead>Business</TableHead>
                  <TableHead>Location</TableHead>
                  <TableHead>Contact</TableHead>
                  <TableHead>Stage</TableHead>
                  <TableHead className="text-right">Action</TableHead>
                </TableRow>
              </TableHeader>
              <TableBody>
                {leads.map((lead) => (
                  <TableRow key={lead.id}>
                    <TableCell className="font-medium text-slate-900">
                      {lead.business_name}
                    </TableCell>
                    <TableCell className="text-xs text-slate-500">
                      {[lead.city, lead.country].filter(Boolean).join(', ') || lead.address || '—'}
                    </TableCell>
                    <TableCell className="text-xs">
                      {lead.website_url && (
                        <a
                          href={lead.website_url}
                          target="_blank"
                          rel="noreferrer"
                          className="inline-flex items-center gap-1 text-indigo-600 hover:underline mr-3"
                        >
                          Website <ExternalLink className="w-3 h-3" />
                        </a>
                      )}
                      {lead.public_phone || '—'}
                    </TableCell>
                    <TableCell>
                      <Badge>{lead.pipeline_stage}</Badge>
                    </TableCell>
                    <TableCell className="text-right">
                      <Link href={`/leads/${lead.id}`}>
                        <Button variant="outline" size="sm">
                          Inspect
                        </Button>
                      </Link>
                    </TableCell>
                  </TableRow>
                ))}
              </TableBody>
            </Table>
          )}
        </CardContent>
      </Card>

      {jobs.length > 0 && (
        <Card>
          <CardHeader>
            <CardTitle className="flex items-center gap-2">
              <History className="w-4 h-4 text-indigo-600" />
              Campaign Discovery History ({jobs.length})
            </CardTitle>
          </CardHeader>
          <CardContent className="p-0">
            <Table>
              <TableHeader>
                <TableRow>
                  <TableHead>Provider</TableHead>
                  <TableHead>Status</TableHead>
                  <TableHead>Found / Saved</TableHead>
                  <TableHead>Duplicates</TableHead>
                  <TableHead>Timestamp</TableHead>
                </TableRow>
              </TableHeader>
              <TableBody>
                {jobs.map((job) => (
                  <TableRow key={job.id}>
                    <TableCell className="text-xs font-medium">{job.provider}</TableCell>
                    <TableCell>
                      <Badge
                        variant={
                          job.status === 'completed'
                            ? 'success'
                            : job.status === 'failed'
                            ? 'destructive'
                            : 'secondary'
                        }
                      >
                        {job.status}
                      </Badge>
                    </TableCell>
                    <TableCell className="text-xs">
                      {job.results_count} / <strong className="text-emerald-700">{job.saved_count}</strong>
                    </TableCell>
                    <TableCell className="text-xs">{job.duplicate_count}</TableCell>
                    <TableCell className="text-xs text-slate-500">
                      {new Date(job.created_at).toLocaleString()}
                    </TableCell>
                  </TableRow>
                ))}
              </TableBody>
            </Table>
          </CardContent>
        </Card>
      )}

      {activities.length > 0 && (
        <Card>
          <CardHeader>
            <CardTitle>Recent Campaign Activity</CardTitle>
          </CardHeader>
          <CardContent className="space-y-2">
            {activities.map((a) => (
              <div
                key={a.id}
                className="text-xs flex items-center justify-between py-1.5 border-b border-slate-100 last:border-0"
              >
                <span className="text-slate-700">{a.description}</span>
                <span className="text-slate-400 shrink-0 ml-4">
                  {new Date(a.created_at).toLocaleString()}
                </span>
              </div>
            ))}
          </CardContent>
        </Card>
      )}
    </div>
  );
}
