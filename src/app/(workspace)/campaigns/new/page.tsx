'use client';

import React, { useState } from 'react';
import Link from 'next/link';
import { useRouter } from 'next/navigation';
import { ArrowLeft } from 'lucide-react';
import { Button } from '@/components/ui/button';
import { Card, CardContent, CardHeader, CardTitle } from '@/components/ui/card';
import { Input } from '@/components/ui/input';
import { Label } from '@/components/ui/label';
import { PageHeader } from '@/components/ui/page-header';
import { Select } from '@/components/ui/select';
import { Textarea } from '@/components/ui/textarea';
import {
  BUSINESS_CATEGORIES,
  BUSINESS_SIZES,
  CAMPAIGN_OBJECTIVES,
  TECHSPIRE_SERVICES,
} from '@/lib/constants';
import { useToast } from '@/hooks/useToast';
import { apiFetch, readApiJson } from '@/lib/firebase/apiFetch';

export default function NewCampaignPage() {
  const router = useRouter();
  const { toast } = useToast();

  const [name, setName] = useState('');
  const [description, setDescription] = useState('');
  const [location, setLocation] = useState('');
  const [country, setCountry] = useState('');
  const [category, setCategory] = useState(BUSINESS_CATEGORIES[0]);
  const [keywords, setKeywords] = useState('');
  const [services, setServices] = useState<string[]>([
    TECHSPIRE_SERVICES[0],
    TECHSPIRE_SERVICES[4],
  ]);
  const [maxRecords, setMaxRecords] = useState('50');
  const [websiteAvailableOnly, setWebsiteAvailableOnly] = useState(false);
  const [phoneAvailableOnly, setPhoneAvailableOnly] = useState(false);
  const [localityFilter, setLocalityFilter] = useState('');
  const [minScoreFilter, setMinScoreFilter] = useState('');
  const [businessSize, setBusinessSize] = useState(BUSINESS_SIZES[0]);
  const [objective, setObjective] = useState(CAMPAIGN_OBJECTIVES[0]);
  const [idealCustomerProfile, setIdealCustomerProfile] = useState('');
  const [submitting, setSubmitting] = useState(false);
  const [error, setError] = useState('');

  const toggleService = (service: string) => {
    setServices((prev) =>
      prev.includes(service) ? prev.filter((s) => s !== service) : [...prev, service]
    );
  };

  const handleSubmit = async (e: React.FormEvent) => {
    e.preventDefault();
    setError('');
    if (services.length === 0) {
      setError('Select at least one TechSpire service.');
      return;
    }

    setSubmitting(true);
    try {
      const res = await apiFetch('/api/campaigns', {
        method: 'POST',
        headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify({
          name,
          description,
          location,
          country,
          category,
          keywords,
          services,
          max_records: Number(maxRecords) || 50,
          website_available_only: websiteAvailableOnly,
          phone_available_only: phoneAvailableOnly,
          locality_filter: localityFilter,
          min_score_filter: minScoreFilter ? Number(minScoreFilter) : null,
          business_size: businessSize,
          objective,
          ideal_customer_profile: idealCustomerProfile,
        }),
      });

      const { data, errorMessage } = await readApiJson<{ campaign?: { id: string; name: string } }>(res);
      if (!res.ok || !data?.campaign) {
        const msg = errorMessage || 'Failed to create campaign.';
        setError(msg);
        toast({ title: 'Campaign creation failed', description: msg, variant: 'error' });
        return;
      }

      toast({
        title: 'Campaign created',
        description: `"${data.campaign.name}" is active and ready for lead discovery.`,
        variant: 'success',
      });
      router.push(`/find-leads?campaign_id=${data.campaign.id}`);
    } catch (err) {
      const msg = err instanceof Error ? err.message : 'Network error while creating campaign.';
      setError(msg);
      toast({ title: 'Campaign creation failed', description: msg, variant: 'error' });
    } finally {
      setSubmitting(false);
    }
  };

  return (
    <div className="space-y-6 max-w-4xl">
      <PageHeader
        title="Create New Campaign"
        description="Define target location, business category, TechSpire services, and optional discovery filters."
        actions={
          <Link href="/campaigns">
            <Button variant="outline">
              <ArrowLeft className="w-4 h-4" />
              Back to Campaigns
            </Button>
          </Link>
        }
      />

      <form onSubmit={handleSubmit} className="space-y-6">
        {error && (
          <div className="rounded-lg border border-red-200 bg-red-50 px-4 py-3 text-sm text-red-700">
            {error}
          </div>
        )}

        <Card>
          <CardHeader>
            <CardTitle>Required Campaign Parameters</CardTitle>
          </CardHeader>
          <CardContent className="space-y-4">
            <div className="grid grid-cols-1 sm:grid-cols-2 gap-4">
              <div>
                <Label htmlFor="name">Campaign Name *</Label>
                <Input
                  id="name"
                  required
                  value={name}
                  onChange={(e) => setName(e.target.value)}
                  placeholder="e.g. Colombo Dental Clinics Q4"
                />
              </div>
              <div>
                <Label htmlFor="category">Target Business Category *</Label>
                <Select
                  id="category"
                  value={category}
                  onChange={(e) => setCategory(e.target.value)}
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
              <div className="sm:col-span-2">
                <Label htmlFor="location">Target Location (City / Region) *</Label>
                <Input
                  id="location"
                  required
                  value={location}
                  onChange={(e) => setLocation(e.target.value)}
                  placeholder="e.g. Austin, Texas or Colombo, Sri Lanka"
                />
              </div>
              <div>
                <Label htmlFor="maxRecords">Max Records (1-500) *</Label>
                <Input
                  id="maxRecords"
                  type="number"
                  min={1}
                  max={500}
                  required
                  value={maxRecords}
                  onChange={(e) => setMaxRecords(e.target.value)}
                />
              </div>
            </div>

            <div>
              <Label htmlFor="keywords">Relevant Keywords (Optional)</Label>
              <Input
                id="keywords"
                value={keywords}
                onChange={(e) => setKeywords(e.target.value)}
                placeholder="e.g. cosmetic dentistry, implant, emergency, orthodontics"
              />
            </div>

            <div>
              <Label>TechSpire Services Offered *</Label>
              <div className="grid grid-cols-1 sm:grid-cols-2 gap-2 mt-1">
                {TECHSPIRE_SERVICES.map((svc) => {
                  const checked = services.includes(svc);
                  return (
                    <label
                      key={svc}
                      className={`flex items-center gap-2.5 rounded-lg border px-3 py-2 text-sm cursor-pointer transition-colors ${
                        checked
                          ? 'border-indigo-400 bg-indigo-50/70 text-indigo-900'
                          : 'border-slate-200 bg-white text-slate-700 hover:bg-slate-50'
                      }`}
                    >
                      <input
                        type="checkbox"
                        checked={checked}
                        onChange={() => toggleService(svc)}
                        className="rounded border-slate-300 text-indigo-600 focus:ring-indigo-500"
                      />
                      <span>{svc}</span>
                    </label>
                  );
                })}
              </div>
            </div>

            <div>
              <Label htmlFor="description">Campaign Brief</Label>
              <Textarea
                id="description"
                value={description}
                onChange={(e) => setDescription(e.target.value)}
                placeholder="Notes on ideal client needs, focus areas, or proposal angles..."
              />
            </div>
          </CardContent>
        </Card>

        <Card>
          <CardHeader>
            <CardTitle>Optional Discovery &amp; Qualification Filters</CardTitle>
          </CardHeader>
          <CardContent className="space-y-4">
            <div className="grid grid-cols-1 sm:grid-cols-2 gap-4">
              <label className="flex items-center gap-2.5 rounded-lg border border-slate-200 px-3.5 py-2.5 text-sm text-slate-700 cursor-pointer">
                <input
                  type="checkbox"
                  checked={websiteAvailableOnly}
                  onChange={(e) => setWebsiteAvailableOnly(e.target.checked)}
                />
                <span>Website available only</span>
              </label>

              <label className="flex items-center gap-2.5 rounded-lg border border-slate-200 px-3.5 py-2.5 text-sm text-slate-700 cursor-pointer">
                <input
                  type="checkbox"
                  checked={phoneAvailableOnly}
                  onChange={(e) => setPhoneAvailableOnly(e.target.checked)}
                />
                <span>Phone number available only</span>
              </label>
            </div>

            <div className="grid grid-cols-1 sm:grid-cols-3 gap-4">
              <div>
                <Label htmlFor="localityFilter">Locality Filter</Label>
                <Input
                  id="localityFilter"
                  value={localityFilter}
                  onChange={(e) => setLocalityFilter(e.target.value)}
                  placeholder="Optional neighbourhood/suburb"
                />
              </div>
              <div>
                <Label htmlFor="minScore">Minimum Score Threshold (0-100)</Label>
                <Input
                  id="minScore"
                  type="number"
                  min={0}
                  max={100}
                  value={minScoreFilter}
                  onChange={(e) => setMinScoreFilter(e.target.value)}
                  placeholder="e.g. 60"
                />
              </div>
              <div>
                <Label htmlFor="country">Country</Label>
                <Input
                  id="country"
                  value={country}
                  onChange={(e) => setCountry(e.target.value)}
                  placeholder="Optional country"
                />
              </div>
            </div>

            <div className="grid grid-cols-1 sm:grid-cols-2 gap-4">
              <div>
                <Label htmlFor="businessSize">Target Business Size</Label>
                <Select
                  id="businessSize"
                  value={businessSize}
                  onChange={(e) => setBusinessSize(e.target.value)}
                >
                  {BUSINESS_SIZES.map((s) => (
                    <option key={s} value={s}>
                      {s}
                    </option>
                  ))}
                </Select>
              </div>
              <div>
                <Label htmlFor="objective">Primary Objective</Label>
                <Select
                  id="objective"
                  value={objective}
                  onChange={(e) => setObjective(e.target.value)}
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
              <Label htmlFor="icp">Ideal Customer Profile (ICP)</Label>
              <Input
                id="icp"
                value={idealCustomerProfile}
                onChange={(e) => setIdealCustomerProfile(e.target.value)}
                placeholder="e.g. Independent clinics lacking online booking"
              />
            </div>
          </CardContent>
        </Card>

        <div className="flex items-center justify-end gap-3">
          <Link href="/campaigns">
            <Button variant="outline" type="button">
              Cancel
            </Button>
          </Link>
          <Button type="submit" disabled={submitting}>
            {submitting ? 'Creating Campaign...' : 'Create Campaign & Find Leads'}
          </Button>
        </div>
      </form>
    </div>
  );
}
