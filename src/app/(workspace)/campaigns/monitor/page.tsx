'use client';

import React, { useCallback, useEffect, useState } from 'react';
import Link from 'next/link';
import { Activity, Pause, Play, RefreshCw, XCircle } from 'lucide-react';
import { Badge } from '@/components/ui/badge';
import { Button } from '@/components/ui/button';
import { Card, CardContent, CardHeader, CardTitle } from '@/components/ui/card';
import { EmptyState } from '@/components/ui/empty-state';
import { PageHeader } from '@/components/ui/page-header';
import { Table, TableBody, TableCell, TableHead, TableHeader, TableRow } from '@/components/ui/table';
import { useAuth } from '@/hooks/useAuth';
import { useOrgRealtime } from '@/hooks/useOrgRealtime';
import { useToast } from '@/hooks/useToast';
import { apiFetch, readApiJson } from '@/lib/firebase/apiFetch';
import type { Campaign, DiscoveryJob } from '@/types/domain';

export default function CampaignMonitorPage() {
  const { firebaseConfigured, user } = useAuth();
  const { toast } = useToast();
  const [campaigns, setCampaigns] = useState<Campaign[]>([]);
  const [jobs, setJobs] = useState<DiscoveryJob[]>([]);
  const [loading, setLoading] = useState(true);
  const [processingQueue, setProcessingQueue] = useState(false);

  const loadMonitor = useCallback(async () => {
    if (!firebaseConfigured || !user || !user.emailVerified) {
      setLoading(false);
      return;
    }
    setLoading(true);
    try {
      const [cRes, jRes] = await Promise.all([
        apiFetch('/api/campaigns', { cache: 'no-store' }),
        apiFetch('/api/discovery/jobs', { cache: 'no-store' }),
      ]);
      const [{ data: cData, errorMessage: cErr }, { data: jData, errorMessage: jErr }] =
        await Promise.all([
          readApiJson<{ campaigns?: Campaign[] }>(cRes),
          readApiJson<{ jobs?: DiscoveryJob[] }>(jRes),
        ]);
      if (cRes.ok) {
        setCampaigns(cData?.campaigns || []);
      } else if (cErr) {
        toast({ title: 'Failed to load campaigns', description: cErr, variant: 'error' });
      }
      if (jRes.ok) {
        setJobs(jData?.jobs || []);
      } else if (jErr) {
        toast({ title: 'Failed to load discovery jobs', description: jErr, variant: 'error' });
      }
    } catch (err) {
      toast({
        title: 'Monitor load error',
        description: err instanceof Error ? err.message : 'Network error.',
        variant: 'error',
      });
    } finally {
      setLoading(false);
    }
  }, [firebaseConfigured, user, toast]);

  useEffect(() => {
    void loadMonitor();
  }, [loadMonitor]);

  useOrgRealtime(['campaigns', 'research_jobs'], () => {
    void loadMonitor();
  });

  const cancelJob = async (jobId: string) => {
    try {
      const res = await apiFetch(`/api/discovery/jobs/${jobId}/cancel`, {
        method: 'POST',
      });
      const { errorMessage } = await readApiJson(res);
      if (res.ok) {
        toast({ title: 'Discovery job cancelled', variant: 'info' });
        void loadMonitor();
      } else {
        toast({ title: 'Cancel failed', description: errorMessage || undefined, variant: 'error' });
      }
    } catch (err) {
      toast({ title: 'Cancel failed', description: err instanceof Error ? err.message : 'Network error.', variant: 'error' });
    }
  };

  const toggleCampaign = async (c: Campaign) => {
    const action = c.status === 'active' ? 'pause' : 'start';
    try {
      const res = await apiFetch(`/api/campaigns/${c.id}/${action}`, { method: 'POST' });
      const { errorMessage } = await readApiJson(res);
      if (res.ok) {
        toast({ title: `Campaign ${action}ed`, variant: 'success' });
        void loadMonitor();
      } else {
        toast({ title: 'Campaign action failed', description: errorMessage || undefined, variant: 'error' });
      }
    } catch (err) {
      toast({ title: 'Campaign action failed', description: err instanceof Error ? err.message : 'Network error.', variant: 'error' });
    }
  };

  const processPendingJobs = async () => {
    setProcessingQueue(true);
    try {
      const res = await apiFetch('/api/jobs/tick', { method: 'POST' });
      const { data, errorMessage } = await readApiJson<{
        processed_count?: number;
        skipped_backoff_count?: number;
      }>(res);
      if (!res.ok) {
        toast({ title: 'Queue processing failed', description: errorMessage || undefined, variant: 'error' });
        return;
      }
      const executed = data?.processed_count || 0;
      const backoff = data?.skipped_backoff_count || 0;
      toast({
        title: 'Job queue processed',
        description:
          backoff > 0
            ? `Executed ${executed} ready job(s); ${backoff} job(s) waiting for retry backoff.`
            : `Executed ${executed} pending job(s).`,
        variant: 'success',
      });
      void loadMonitor();
    } catch (err) {
      toast({
        title: 'Queue processing failed',
        description: err instanceof Error ? err.message : 'Network error.',
        variant: 'error',
      });
    } finally {
      setProcessingQueue(false);
    }
  };

  const pendingCount = jobs.filter((j) => j.status === 'pending').length;

  return (
    <div className="space-y-6">
      <PageHeader
        title="Campaign & Job Monitor"
        description="Inspect active campaigns, discovery job states, retries, and cancel or pause execution cleanly."
        actions={
          <div className="flex items-center gap-2">
            {pendingCount > 0 && (
              <Button onClick={processPendingJobs} disabled={processingQueue}>
                <Play className="w-4 h-4" />
                {processingQueue ? 'Processing Queue...' : `Process Pending (${pendingCount})`}
              </Button>
            )}
            <Button variant="outline" onClick={loadMonitor} disabled={loading}>
              <RefreshCw className="w-4 h-4" />
              Refresh
            </Button>
          </div>
        }
      />

      <Card>
        <CardHeader>
          <CardTitle>Discovery Jobs State Machine</CardTitle>
        </CardHeader>
        <CardContent className="p-0">
          {jobs.length === 0 ? (
            <div className="p-6">
              <EmptyState
                icon={Activity}
                title="No discovery jobs recorded"
                description="Run OpenStreetMap discovery or import a CSV file from Find Leads to inspect job metrics."
                action={
                  <Link href="/find-leads">
                    <Button size="sm">Open Find Leads</Button>
                  </Link>
                }
              />
            </div>
          ) : (
            <Table>
              <TableHeader>
                <TableRow>
                  <TableHead>Provider</TableHead>
                  <TableHead>Status</TableHead>
                  <TableHead>Results / Saved / Dupes</TableHead>
                  <TableHead>Attempts</TableHead>
                  <TableHead>Created</TableHead>
                  <TableHead className="text-right">Action</TableHead>
                </TableRow>
              </TableHeader>
              <TableBody>
                {jobs.map((job) => (
                  <TableRow key={job.id}>
                    <TableCell className="font-medium capitalize">
                      {job.provider ? job.provider.replace('_', ' ') : job.job_type || 'job'}
                    </TableCell>
                    <TableCell>
                      <Badge
                        variant={
                          job.status === 'completed'
                            ? 'success'
                            : job.status === 'failed'
                            ? 'destructive'
                            : job.status === 'cancelled'
                            ? 'warning'
                            : 'default'
                        }
                      >
                        {job.status}
                      </Badge>
                      {job.last_error && (
                        <p className="text-[11px] text-red-600 mt-1 max-w-xs truncate">
                          {job.last_error}
                        </p>
                      )}
                      {job.status === 'pending' && job.next_retry_at && (
                        <p className="text-[11px] text-slate-500 mt-1">
                          Retry after {new Date(job.next_retry_at).toLocaleTimeString()}
                        </p>
                      )}
                      {job.progress && job.progress.total > 1 && (
                        <p className="text-[11px] text-slate-500 mt-1">
                          Progress: {job.progress.done}/{job.progress.total}
                        </p>
                      )}
                    </TableCell>
                    <TableCell className="text-xs font-mono">
                      {job.results_count} / {job.saved_count} / {job.duplicate_count}
                    </TableCell>
                    <TableCell className="text-xs">
                      {job.attempt_count} / {job.max_attempts}
                    </TableCell>
                    <TableCell className="text-xs text-slate-500">
                      {new Date(job.created_at).toLocaleString()}
                    </TableCell>
                    <TableCell className="text-right">
                      {['pending', 'running'].includes(job.status) && (
                        <Button
                          variant="outline"
                          size="sm"
                          onClick={() => cancelJob(job.id)}
                        >
                          <XCircle className="w-3.5 h-3.5" />
                          Cancel
                        </Button>
                      )}
                    </TableCell>
                  </TableRow>
                ))}
              </TableBody>
            </Table>
          )}
        </CardContent>
      </Card>

      <Card>
        <CardHeader>
          <CardTitle>Campaign Execution Controls</CardTitle>
        </CardHeader>
        <CardContent className="divide-y divide-slate-100">
          {campaigns.length === 0 ? (
            <div className="py-8 text-center text-sm text-slate-500">
              No campaigns found yet. Create a campaign to manage live execution controls.
            </div>
          ) : (
            campaigns.map((c) => (
            <div key={c.id} className="py-3 flex items-center justify-between gap-4">
              <div>
                <Link
                  href={`/campaigns/${c.id}`}
                  className="text-sm font-semibold text-slate-900 hover:text-indigo-600"
                >
                  {c.name}
                </Link>
                <p className="text-xs text-slate-500">
                  {c.category} &middot; {c.location}
                </p>
              </div>
              <div className="flex items-center gap-2">
                <Badge variant={c.status === 'active' ? 'success' : 'warning'}>
                  {c.status}
                </Badge>
                <Button variant="outline" size="sm" onClick={() => toggleCampaign(c)}>
                  {c.status === 'active' ? (
                    <>
                      <Pause className="w-3.5 h-3.5" /> Pause
                    </>
                  ) : (
                    <>
                      <Play className="w-3.5 h-3.5" /> Resume
                    </>
                  )}
                </Button>
              </div>
            </div>
          ))
          )}
        </CardContent>
      </Card>
    </div>
  );
}
