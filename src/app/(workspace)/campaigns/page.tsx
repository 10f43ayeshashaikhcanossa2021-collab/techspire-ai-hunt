'use client';

import React, { useCallback, useEffect, useState } from 'react';
import Link from 'next/link';
import {
  FolderKanban,
  MapPin,
  Pause,
  Play,
  PlusCircle,
  Search,
  Trash2,
} from 'lucide-react';
import { Badge } from '@/components/ui/badge';
import { Button } from '@/components/ui/button';
import { Card, CardContent } from '@/components/ui/card';
import { ConfirmDialog } from '@/components/ui/confirm-dialog';
import { EmptyState } from '@/components/ui/empty-state';
import { PageHeader } from '@/components/ui/page-header';
import { Tabs } from '@/components/ui/tabs';
import { useAuth } from '@/hooks/useAuth';
import { useOrgRealtime } from '@/hooks/useOrgRealtime';
import { useToast } from '@/hooks/useToast';
import { apiFetch, readApiJson } from '@/lib/firebase/apiFetch';
import type { Campaign } from '@/types/domain';

interface CampaignRow extends Campaign {
  lead_count?: number;
}

export default function CampaignsPage() {
  const { firebaseConfigured, user } = useAuth();
  const { toast } = useToast();
  const [campaigns, setCampaigns] = useState<CampaignRow[]>([]);
  const [statusFilter, setStatusFilter] = useState('all');
  const [loading, setLoading] = useState(true);
  const [deleteTarget, setDeleteTarget] = useState<CampaignRow | null>(null);
  const [deleting, setDeleting] = useState(false);

  const loadCampaigns = useCallback(async () => {
    if (!firebaseConfigured || !user || !user.emailVerified) {
      setLoading(false);
      return;
    }
    setLoading(true);
    try {
      const res = await apiFetch(`/api/campaigns?status=${statusFilter}`, {
        cache: 'no-store',
      });
      const { data, errorMessage } = await readApiJson<{ campaigns?: CampaignRow[] }>(res);
      if (res.ok) {
        setCampaigns(data?.campaigns || []);
      } else if (errorMessage) {
        toast({ title: 'Failed to load campaigns', description: errorMessage, variant: 'error' });
      }
    } catch (err) {
      toast({
        title: 'Failed to load campaigns',
        description: err instanceof Error ? err.message : 'Network error.',
        variant: 'error',
      });
    } finally {
      setLoading(false);
    }
  }, [firebaseConfigured, user, statusFilter, toast]);

  useEffect(() => {
    void loadCampaigns();
  }, [loadCampaigns]);

  useOrgRealtime(['campaigns', 'leads'], () => {
    void loadCampaigns();
  });

  const toggleStatus = async (campaign: CampaignRow) => {
    const endpoint =
      campaign.status === 'active'
        ? `/api/campaigns/${campaign.id}/pause`
        : `/api/campaigns/${campaign.id}/start`;
    try {
      const res = await apiFetch(endpoint, { method: 'POST' });
      const { errorMessage } = await readApiJson(res);
      if (res.ok) {
        toast({
          title: campaign.status === 'active' ? 'Campaign paused' : 'Campaign activated',
          variant: 'success',
        });
        void loadCampaigns();
      } else {
        toast({ title: 'Status update failed', description: errorMessage || undefined, variant: 'error' });
      }
    } catch (err) {
      toast({ title: 'Status update failed', description: err instanceof Error ? err.message : 'Network error.', variant: 'error' });
    }
  };

  const confirmDelete = async () => {
    if (!deleteTarget) return;
    setDeleting(true);
    try {
      const res = await apiFetch(`/api/campaigns/${deleteTarget.id}`, {
        method: 'DELETE',
      });
      const { errorMessage } = await readApiJson(res);
      if (res.ok) {
        toast({ title: 'Campaign deleted', variant: 'info' });
        setDeleteTarget(null);
        void loadCampaigns();
      } else {
        toast({ title: 'Delete failed', description: errorMessage || undefined, variant: 'error' });
      }
    } catch (err) {
      toast({ title: 'Delete failed', description: err instanceof Error ? err.message : 'Network error.', variant: 'error' });
    } finally {
      setDeleting(false);
    }
  };

  return (
    <div className="space-y-6">
      <PageHeader
        title="Campaigns"
        description="Every lead discovery run, website audit, AI analysis, and sales pitch belongs to a campaign."
        actions={
          <Link href="/campaigns/new">
            <Button>
              <PlusCircle className="w-4 h-4" />
              New Campaign
            </Button>
          </Link>
        }
      />

      <Tabs
        value={statusFilter}
        onChange={setStatusFilter}
        tabs={[
          { id: 'all', label: 'All' },
          { id: 'active', label: 'Active' },
          { id: 'paused', label: 'Paused' },
          { id: 'draft', label: 'Draft' },
          { id: 'completed', label: 'Completed' },
          { id: 'archived', label: 'Archived' },
        ]}
      />

      {loading ? (
        <div className="grid grid-cols-1 md:grid-cols-2 gap-4">
          {[1, 2].map((i) => (
            <Card key={i} className="h-44 animate-pulse bg-slate-100" />
          ))}
        </div>
      ) : campaigns.length === 0 ? (
        <EmptyState
          icon={FolderKanban}
          title="No campaigns found"
          description="Create your first campaign to start discovering businesses via OpenStreetMap or CSV upload."
          action={
            <Link href="/campaigns/new">
              <Button>Create Campaign</Button>
            </Link>
          }
        />
      ) : (
        <div className="grid grid-cols-1 md:grid-cols-2 gap-4">
          {campaigns.map((c) => (
            <Card key={c.id} className="flex flex-col justify-between">
              <CardContent className="p-5 space-y-3">
                <div className="flex items-start justify-between gap-3">
                  <div className="min-w-0">
                    <Link
                      href={`/campaigns/${c.id}`}
                      className="font-display text-base font-semibold text-slate-900 hover:text-indigo-600 truncate block"
                    >
                      {c.name}
                    </Link>
                    <p className="text-xs text-slate-500 mt-0.5 flex items-center gap-1">
                      <MapPin className="w-3.5 h-3.5 shrink-0" />
                      <span className="truncate">
                        {c.category} &middot; {c.location}
                      </span>
                    </p>
                  </div>
                  <Badge
                    variant={
                      c.status === 'active'
                        ? 'success'
                        : c.status === 'paused'
                        ? 'warning'
                        : 'secondary'
                    }
                  >
                    {c.status}
                  </Badge>
                </div>

                {c.description && (
                  <p className="text-xs text-slate-600 line-clamp-2">{c.description}</p>
                )}

                <div className="flex flex-wrap gap-1.5">
                  {c.services.slice(0, 3).map((s) => (
                    <Badge key={s} variant="default">
                      {s}
                    </Badge>
                  ))}
                  {c.services.length > 3 && (
                    <Badge variant="secondary">+{c.services.length - 3} more</Badge>
                  )}
                </div>

                <div className="pt-2 border-t border-slate-100 flex items-center justify-between text-xs text-slate-500">
                  <span>
                    <strong className="text-slate-900">{c.lead_count ?? 0}</strong> /{' '}
                    {c.max_records} max records
                  </span>
                  <div className="flex items-center gap-1.5">
                    <Link href={`/find-leads?campaign_id=${c.id}`}>
                      <Button variant="outline" size="sm">
                        <Search className="w-3.5 h-3.5" />
                        Find Leads
                      </Button>
                    </Link>
                    <Button
                      variant="ghost"
                      size="sm"
                      onClick={() => toggleStatus(c)}
                      title={c.status === 'active' ? 'Pause campaign' : 'Start campaign'}
                    >
                      {c.status === 'active' ? (
                        <Pause className="w-3.5 h-3.5" />
                      ) : (
                        <Play className="w-3.5 h-3.5" />
                      )}
                    </Button>
                    <Button
                      variant="ghost"
                      size="sm"
                      onClick={() => setDeleteTarget(c)}
                      className="text-red-600 hover:text-red-700 hover:bg-red-50"
                      title="Delete campaign"
                    >
                      <Trash2 className="w-3.5 h-3.5" />
                    </Button>
                  </div>
                </div>
              </CardContent>
            </Card>
          ))}
        </div>
      )}

      <ConfirmDialog
        open={Boolean(deleteTarget)}
        onClose={() => setDeleteTarget(null)}
        onConfirm={confirmDelete}
        loading={deleting}
        title="Delete Campaign?"
        description={`Deleting "${deleteTarget?.name}" removes all associated leads, audits, AI analyses, and activity records.`}
        confirmLabel="Delete Campaign"
      />
    </div>
  );
}
