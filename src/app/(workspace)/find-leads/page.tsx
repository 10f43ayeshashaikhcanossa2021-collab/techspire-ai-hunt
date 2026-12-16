'use client';

import React, { Suspense, useCallback, useEffect, useState } from 'react';
import Link from 'next/link';
import { useSearchParams } from 'next/navigation';
import { AlertCircle, CheckCircle2, FileSpreadsheet, Globe, PlusCircle, Search, Upload } from 'lucide-react';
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
import { useAuth } from '@/hooks/useAuth';
import { useOrgRealtime } from '@/hooks/useOrgRealtime';
import { useToast } from '@/hooks/useToast';
import { apiFetch, readApiJson } from '@/lib/firebase/apiFetch';
import type { Campaign } from '@/types/domain';
import type { DiscoveryRunSummary } from '@/lib/services/DiscoveryService';

interface CsvPreviewState {
  headers: string[];
  suggestedMapping: Record<string, string>;
  totalRows: number;
  validCount: number;
  invalidCount: number;
  sampleValid: Array<{
    business_name: string;
    category: string;
    city: string;
    website_url: string | null;
    public_phone: string | null;
  }>;
  invalidRows: Array<{
    rowNumber: number;
    errors: string[];
  }>;
}

function FindLeadsInner() {
  const searchParams = useSearchParams();
  const initialCampaignId = searchParams.get('campaign_id') || '';
  const { firebaseConfigured, user } = useAuth();
  const { toast } = useToast();

  const [campaigns, setCampaigns] = useState<Campaign[]>([]);
  const [selectedCampaignId, setSelectedCampaignId] = useState(initialCampaignId);
  const [mode, setMode] = useState('overpass');

  // Overpass form
  const [locationOverride, setLocationOverride] = useState('');
  const [categoryOverride, setCategoryOverride] = useState('');
  const [keywordsOverride, setKeywordsOverride] = useState('');
  const [maxRecordsOverride, setMaxRecordsOverride] = useState('25');
  const [runningOverpass, setRunningOverpass] = useState(false);

  // CSV form
  const [csvText, setCsvText] = useState('');
  const [csvPreview, setCsvPreview] = useState<CsvPreviewState | null>(null);
  const [columnMapping, setColumnMapping] = useState<Record<string, string>>({});
  const [runningCsv, setRunningCsv] = useState(false);

  const [summary, setSummary] = useState<DiscoveryRunSummary | null>(null);
  const [error, setError] = useState('');

  const loadCampaigns = useCallback(async () => {
    if (!firebaseConfigured || !user || !user.emailVerified) return;
    try {
      const res = await apiFetch('/api/campaigns', { cache: 'no-store' });
      const { data, errorMessage } = await readApiJson<{ campaigns?: Campaign[] }>(res);
      if (res.ok) {
        const list = data?.campaigns || [];
        setCampaigns(list);
        if (list.length > 0) {
          setSelectedCampaignId((prev) => prev || list[0].id);
        }
      } else if (errorMessage) {
        setError(errorMessage);
      }
    } catch (err) {
      setError(err instanceof Error ? err.message : 'Failed to load campaigns.');
    }
  }, [firebaseConfigured, user]);

  useEffect(() => {
    void loadCampaigns();
  }, [loadCampaigns]);

  useOrgRealtime(['campaigns', 'research_jobs'], () => {
    void loadCampaigns();
  });

  const activeCampaign = campaigns.find((c) => c.id === selectedCampaignId) || null;

  useEffect(() => {
    if (activeCampaign) {
      setLocationOverride(activeCampaign.location);
      setCategoryOverride(activeCampaign.category);
      setKeywordsOverride(activeCampaign.keywords || '');
      setMaxRecordsOverride(String(Math.min(activeCampaign.max_records || 50, 50)));
    }
  }, [activeCampaign]);

  const handleOverpassRun = async (e: React.FormEvent) => {
    e.preventDefault();
    if (!selectedCampaignId) return;
    setError('');
    setSummary(null);
    setRunningOverpass(true);

    try {
      const res = await apiFetch('/api/discovery/run', {
        method: 'POST',
        headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify({
          campaign_id: selectedCampaignId,
          location_override: locationOverride,
          category_override: categoryOverride,
          keywords_override: keywordsOverride,
          max_records_override: Number(maxRecordsOverride) || 25,
        }),
      });
      const { data, errorMessage } = await readApiJson<{ summary?: DiscoveryRunSummary }>(res);
      if (!res.ok || !data?.summary) {
        setError(errorMessage || 'OpenStreetMap discovery failed.');
        return;
      }
      setSummary(data.summary);
      toast({
        title: 'Discovery complete',
        description: `Saved ${data.summary.savedCount} new lead(s) to campaign.`,
        variant: 'success',
      });
    } catch (err) {
      setError(err instanceof Error ? err.message : 'OpenStreetMap discovery failed.');
    } finally {
      setRunningOverpass(false);
    }
  };

  const handleCsvFileUpload = async (e: React.ChangeEvent<HTMLInputElement>) => {
    const file = e.target.files?.[0];
    if (!file) return;
    const content = await file.text();
    setCsvText(content);
    setCsvPreview(null);
  };

  const handleCsvPreview = async () => {
    if (!selectedCampaignId || !csvText.trim()) return;
    setError('');
    setRunningCsv(true);
    try {
      const res = await apiFetch('/api/discovery/csv', {
        method: 'POST',
        headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify({
          campaign_id: selectedCampaignId,
          csv_text: csvText,
          column_mapping: Object.keys(columnMapping).length > 0 ? columnMapping : undefined,
          preview_only: true,
        }),
      });
      const { data, errorMessage } = await readApiJson<{ preview?: CsvPreviewState }>(res);
      if (!res.ok || !data?.preview) {
        setError(errorMessage || 'CSV preview failed.');
        return;
      }
      setCsvPreview(data.preview);
      if (Object.keys(columnMapping).length === 0) {
        setColumnMapping(data.preview.suggestedMapping || {});
      }
    } catch (err) {
      setError(err instanceof Error ? err.message : 'CSV preview failed.');
    } finally {
      setRunningCsv(false);
    }
  };

  const handleCsvCommit = async () => {
    if (!selectedCampaignId || !csvText.trim()) return;
    setError('');
    setSummary(null);
    setRunningCsv(true);
    try {
      const res = await apiFetch('/api/discovery/csv', {
        method: 'POST',
        headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify({
          campaign_id: selectedCampaignId,
          csv_text: csvText,
          column_mapping: Object.keys(columnMapping).length > 0 ? columnMapping : undefined,
          preview_only: false,
        }),
      });
      const { data, errorMessage } = await readApiJson<{ summary?: DiscoveryRunSummary }>(res);
      if (!res.ok || !data?.summary) {
        setError(errorMessage || 'CSV import failed.');
        return;
      }
      setSummary(data.summary);
      toast({
        title: 'CSV import complete',
        description: `Saved ${data.summary.savedCount} lead(s).`,
        variant: 'success',
      });
    } catch (err) {
      setError(err instanceof Error ? err.message : 'CSV import failed.');
    } finally {
      setRunningCsv(false);
    }
  };

  return (
    <div className="space-y-6">
      <PageHeader
        title="Find Business Leads"
        description="Discover businesses inside a campaign using OpenStreetMap / Overpass API or validated CSV upload."
        actions={
          <Link href="/leads">
            <Button variant="outline">View Saved Leads</Button>
          </Link>
        }
      />

      {campaigns.length === 0 ? (
        <EmptyState
          icon={Search}
          title="Create a campaign first"
          description="TechSpire uses a campaign-first workflow. Define your target location, category, and TechSpire services before discovering leads."
          action={
            <Link href="/campaigns/new">
              <Button>
                <PlusCircle className="w-4 h-4" />
                Create Campaign
              </Button>
            </Link>
          }
        />
      ) : (
        <>
          <Card>
            <CardContent className="p-5 grid grid-cols-1 md:grid-cols-2 gap-4 items-end">
              <div>
                <Label htmlFor="campaignSelect">Active Campaign *</Label>
                <Select
                  id="campaignSelect"
                  value={selectedCampaignId}
                  onChange={(e) => setSelectedCampaignId(e.target.value)}
                >
                  {campaigns.map((c) => (
                    <option key={c.id} value={c.id}>
                      {c.name} ({c.category} &middot; {c.location}) [{c.status}]
                    </option>
                  ))}
                </Select>
              </div>
              <div className="flex flex-wrap gap-1.5">
                {activeCampaign?.services.map((svc) => (
                  <Badge key={svc} variant="default">
                    {svc}
                  </Badge>
                ))}
              </div>
            </CardContent>
          </Card>

          <Tabs
            value={mode}
            onChange={setMode}
            tabs={[
              { id: 'overpass', label: 'OpenStreetMap / Overpass API' },
              { id: 'csv', label: 'CSV Upload Fallback' },
            ]}
          />

          {error && (
            <div className="rounded-lg border border-red-200 bg-red-50 px-4 py-3 text-sm text-red-700 flex items-center gap-2">
              <AlertCircle className="w-4 h-4 shrink-0" />
              <span>{error}</span>
            </div>
          )}

          {mode === 'overpass' ? (
            <Card>
              <CardHeader>
                <CardTitle className="flex items-center gap-2">
                  <Globe className="w-4 h-4 text-indigo-600" />
                  OpenStreetMap / Overpass Business Discovery
                </CardTitle>
              </CardHeader>
              <CardContent>
                <form onSubmit={handleOverpassRun} className="space-y-4">
                  <div className="grid grid-cols-1 md:grid-cols-4 gap-4">
                    <div>
                      <Label htmlFor="loc">City / Location</Label>
                      <Input
                        id="loc"
                        required
                        value={locationOverride}
                        onChange={(e) => setLocationOverride(e.target.value)}
                      />
                    </div>
                    <div>
                      <Label htmlFor="cat">Business Category</Label>
                      <Input
                        id="cat"
                        required
                        value={categoryOverride}
                        onChange={(e) => setCategoryOverride(e.target.value)}
                      />
                    </div>
                    <div>
                      <Label htmlFor="kw">Keywords (Optional)</Label>
                      <Input
                        id="kw"
                        value={keywordsOverride}
                        onChange={(e) => setKeywordsOverride(e.target.value)}
                        placeholder="e.g. cosmetic, implant"
                      />
                    </div>
                    <div>
                      <Label htmlFor="limit">Max Records (1-200)</Label>
                      <Input
                        id="limit"
                        type="number"
                        min={1}
                        max={200}
                        value={maxRecordsOverride}
                        onChange={(e) => setMaxRecordsOverride(e.target.value)}
                      />
                    </div>
                  </div>
                  <p className="text-xs text-slate-500">
                    Attribution: Results are queried live from public OpenStreetMap contributors via Nominatim + Overpass API and deduplicated before saving.
                  </p>
                  <Button type="submit" disabled={runningOverpass}>
                    <Search className="w-4 h-4" />
                    {runningOverpass ? 'Querying Overpass API...' : 'Run Discovery & Save Leads'}
                  </Button>
                </form>
              </CardContent>
            </Card>
          ) : (
            <Card>
              <CardHeader>
                <CardTitle className="flex items-center gap-2">
                  <FileSpreadsheet className="w-4 h-4 text-indigo-600" />
                  Validated CSV Import
                </CardTitle>
              </CardHeader>
              <CardContent className="space-y-4">
                <div>
                  <Label htmlFor="csvFile">Upload CSV File</Label>
                  <Input
                    id="csvFile"
                    type="file"
                    accept=".csv,text/csv"
                    onChange={handleCsvFileUpload}
                  />
                </div>
                <div>
                  <Label htmlFor="csvPaste">Or Paste CSV Data (Header + Rows)</Label>
                  <Textarea
                    id="csvPaste"
                    className="font-mono text-xs min-h-[140px]"
                    value={csvText}
                    onChange={(e) => setCsvText(e.target.value)}
                    placeholder={`business_name,category,city,website_url,public_phone\nSmile Care Dental,Dental Clinic,Austin,https://example.com,+15125550199`}
                  />
                </div>
                <div className="flex flex-wrap gap-2.5">
                  <Button
                    type="button"
                    variant="outline"
                    onClick={handleCsvPreview}
                    disabled={runningCsv || !csvText.trim()}
                  >
                    Preview &amp; Validate Rows
                  </Button>
                  <Button
                    type="button"
                    onClick={handleCsvCommit}
                    disabled={runningCsv || !csvText.trim()}
                  >
                    <Upload className="w-4 h-4" />
                    {runningCsv ? 'Importing...' : 'Import Validated Rows'}
                  </Button>
                </div>

                {csvPreview && (
                  <div className="rounded-lg border border-slate-200 bg-slate-50 p-4 space-y-4 text-xs">
                    <div className="flex flex-wrap gap-3">
                      <Badge variant="default">Total rows: {csvPreview.totalRows}</Badge>
                      <Badge variant="success">Valid: {csvPreview.validCount}</Badge>
                      <Badge variant={csvPreview.invalidCount > 0 ? 'destructive' : 'secondary'}>
                        Invalid: {csvPreview.invalidCount}
                      </Badge>
                    </div>

                    {csvPreview.headers.length > 0 && (
                      <div className="rounded-lg border border-slate-200 bg-white p-3 space-y-2.5">
                        <p className="font-semibold text-slate-800">
                          Column Mapping (Adjust and click Preview to re-validate)
                        </p>
                        <div className="grid grid-cols-2 sm:grid-cols-3 md:grid-cols-4 gap-2.5">
                          {[
                            ['business_name', 'Business Name *'],
                            ['category', 'Category'],
                            ['city', 'City'],
                            ['address', 'Address'],
                            ['website_url', 'Website URL'],
                            ['public_phone', 'Phone'],
                            ['public_email', 'Email'],
                          ].map(([fieldKey, label]) => (
                            <div key={fieldKey}>
                              <Label className="text-[11px]">{label}</Label>
                              <Select
                                value={columnMapping[fieldKey] || ''}
                                onChange={(e) =>
                                  setColumnMapping((prev) => ({
                                    ...prev,
                                    [fieldKey]: e.target.value,
                                  }))
                                }
                              >
                                <option value="">— Auto / Unmapped —</option>
                                {csvPreview.headers.map((header) => (
                                  <option key={header} value={header}>
                                    {header}
                                  </option>
                                ))}
                              </Select>
                            </div>
                          ))}
                        </div>
                      </div>
                    )}

                    {csvPreview.invalidRows.length > 0 && (
                      <div className="rounded border border-red-200 bg-red-50 p-3 text-red-800 space-y-1">
                        <p className="font-semibold">Rejected Row Report:</p>
                        {csvPreview.invalidRows.map((row) => (
                          <p key={row.rowNumber}>
                            Row {row.rowNumber}: {row.errors.join(', ')}
                          </p>
                        ))}
                      </div>
                    )}
                  </div>
                )}
              </CardContent>
            </Card>
          )}

          {summary && (
            <Card className="border-emerald-200 bg-emerald-50/40">
              <CardContent className="p-5 space-y-3">
                <div className="flex items-center gap-2 text-emerald-800 font-semibold text-sm">
                  <CheckCircle2 className="w-5 h-5" />
                  Discovery Run Completed ({summary.providerName})
                </div>
                {summary.message && (
                  <p className="text-xs text-slate-700">{summary.message}</p>
                )}
                {summary.resolvedArea && (
                  <p className="text-xs text-slate-600">
                    Resolved Geocoded Area: <strong>{summary.resolvedArea}</strong>
                  </p>
                )}
                <div className="grid grid-cols-2 sm:grid-cols-5 gap-3 text-xs">
                  <div className="rounded-lg bg-white border border-slate-200 p-3">
                    <span className="text-slate-500">Discovered</span>
                    <p className="font-display text-lg font-bold text-slate-900">
                      {summary.discoveredCount}
                    </p>
                  </div>
                  <div className="rounded-lg bg-white border border-slate-200 p-3">
                    <span className="text-slate-500">Saved New Leads</span>
                    <p className="font-display text-lg font-bold text-emerald-700">
                      {summary.savedCount}
                    </p>
                  </div>
                  <div className="rounded-lg bg-white border border-slate-200 p-3">
                    <span className="text-slate-500">Duplicates Skipped</span>
                    <p className="font-display text-lg font-bold text-slate-900">
                      {summary.duplicateCount}
                    </p>
                  </div>
                  <div className="rounded-lg bg-white border border-slate-200 p-3">
                    <span className="text-slate-500">Filtered Out</span>
                    <p className="font-display text-lg font-bold text-slate-900">
                      {summary.filteredOutCount}
                    </p>
                  </div>
                  <div className="rounded-lg bg-white border border-slate-200 p-3">
                    <span className="text-slate-500">Rejected Invalid</span>
                    <p className="font-display text-lg font-bold text-slate-900">
                      {summary.rejectedCount || 0}
                    </p>
                  </div>
                </div>
                {summary.sourceReferences && summary.sourceReferences.length > 0 && (
                  <div className="rounded-lg border border-slate-200 bg-white p-3 text-xs space-y-1.5">
                    <p className="font-semibold text-slate-800">
                      Saved Real-Source References (&copy; OpenStreetMap contributors / Verified Source):
                    </p>
                    <div className="space-y-1 max-h-36 overflow-y-auto">
                      {summary.sourceReferences.map((ref) => (
                        <div key={ref.leadId} className="flex flex-wrap items-center justify-between gap-2 text-slate-600">
                          <Link href={`/leads/${ref.leadId}`} className="font-medium text-slate-900 hover:text-indigo-600">
                            {ref.businessName}
                          </Link>
                          <div className="flex items-center gap-2 font-mono text-[11px]">
                            {ref.sourceRecordId && <span>{ref.sourceRecordId}</span>}
                            {ref.sourceUrl && (
                              <a
                                href={ref.sourceUrl}
                                target="_blank"
                                rel="noreferrer"
                                className="text-indigo-600 hover:underline"
                              >
                                OSM Link
                              </a>
                            )}
                          </div>
                        </div>
                      ))}
                    </div>
                  </div>
                )}
                {summary.invalidCsvRows && summary.invalidCsvRows.length > 0 && (
                  <div className="rounded-lg border border-red-200 bg-red-50 p-3 text-xs text-red-800 space-y-1">
                    <p className="font-semibold">
                      Rejected CSV Rows ({summary.invalidCsvRows.length}) — not imported:
                    </p>
                    {summary.invalidCsvRows.slice(0, 25).map((row) => (
                      <p key={row.rowNumber}>
                        Row {row.rowNumber}: {row.errors.join(', ')}
                      </p>
                    ))}
                  </div>
                )}
                <div className="flex gap-2 pt-1">
                  <Link href="/leads">
                    <Button size="sm">Review Saved Leads</Button>
                  </Link>
                  <Link href="/website-audit">
                    <Button size="sm" variant="outline">
                      Run Website Audits
                    </Button>
                  </Link>
                </div>
              </CardContent>
            </Card>
          )}
        </>
      )}
    </div>
  );
}

export default function FindLeadsPage() {
  return (
    <Suspense fallback={<Card className="h-48 animate-pulse bg-slate-100" />}>
      <FindLeadsInner />
    </Suspense>
  );
}
