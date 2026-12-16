'use client';

import React, { useCallback, useEffect, useState } from 'react';
import Link from 'next/link';
import { Briefcase, FileText, Trash2 } from 'lucide-react';
import { Badge } from '@/components/ui/badge';
import { Button } from '@/components/ui/button';
import { Card, CardContent, CardHeader, CardTitle } from '@/components/ui/card';
import { EmptyState } from '@/components/ui/empty-state';
import { Input } from '@/components/ui/input';
import { Label } from '@/components/ui/label';
import { PageHeader } from '@/components/ui/page-header';
import { Select } from '@/components/ui/select';
import { useAuth } from '@/hooks/useAuth';
import { useOrgRealtime } from '@/hooks/useOrgRealtime';
import { useToast } from '@/hooks/useToast';
import { apiFetch, readApiJson } from '@/lib/firebase/apiFetch';
import type { Deal, Lead } from '@/types/domain';

const DEAL_STAGES = ['Qualified', 'Meeting', 'Proposal', 'Negotiation', 'Won', 'Lost'] as const;
const PROPOSAL_STATUSES = ['draft', 'sent', 'accepted', 'declined'] as const;

export default function DealsPage() {
  const { firebaseConfigured, user } = useAuth();
  const { toast } = useToast();

  const [deals, setDeals] = useState<Deal[]>([]);
  const [leads, setLeads] = useState<Lead[]>([]);
  const [leadId, setLeadId] = useState('');
  const [stage, setStage] = useState<(typeof DEAL_STAGES)[number]>('Qualified');
  const [value, setValue] = useState('2500');
  const [expectedClose, setExpectedClose] = useState('');
  const [loading, setLoading] = useState(true);

  const [proposalTitle, setProposalTitle] = useState('');
  const [proposalAmount, setProposalAmount] = useState('');
  const [proposalDealId, setProposalDealId] = useState('');

  const loadAll = useCallback(async () => {
    if (!firebaseConfigured || !user || !user.emailVerified) {
      setLoading(false);
      return;
    }
    setLoading(true);
    try {
      const [dRes, lRes] = await Promise.all([
        apiFetch('/api/deals', { cache: 'no-store' }),
        apiFetch('/api/leads', { cache: 'no-store' }),
      ]);
      const [{ data: dd, errorMessage: dErr }, { data: ld }] = await Promise.all([
        readApiJson<{ deals?: Deal[] }>(dRes),
        readApiJson<{ leads?: Lead[] }>(lRes),
      ]);
      if (dRes.ok) {
        const dList = dd?.deals || [];
        setDeals(dList);
        if (dList[0]) setProposalDealId((prev) => prev || dList[0].id);
      } else if (dErr) {
        toast({ title: 'Failed to load deals', description: dErr, variant: 'error' });
      }
      if (lRes.ok) {
        const lList = ld?.leads || [];
        setLeads(lList);
        if (lList[0]) setLeadId((prev) => prev || lList[0].id);
      }
    } catch (err) {
      toast({ title: 'Failed to load deals', description: err instanceof Error ? err.message : 'Network error.', variant: 'error' });
    } finally {
      setLoading(false);
    }
  }, [firebaseConfigured, user, toast]);

  useEffect(() => {
    void loadAll();
  }, [loadAll]);

  useOrgRealtime(['deals', 'proposals', 'leads'], () => {
    void loadAll();
  });

  const handleCreateDeal = async (e: React.FormEvent) => {
    e.preventDefault();
    if (!leadId) return;
    try {
      const res = await apiFetch('/api/deals', {
        method: 'POST',
        headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify({
          lead_id: leadId,
          stage,
          value: Number(value) || 0,
          expected_close_date: expectedClose || null,
        }),
      });
      const { errorMessage } = await readApiJson(res);
      if (res.ok) {
        toast({ title: 'Deal created', variant: 'success' });
        void loadAll();
      } else {
        toast({ title: 'Failed to create deal', description: errorMessage || undefined, variant: 'error' });
      }
    } catch (err) {
      toast({ title: 'Failed to create deal', description: err instanceof Error ? err.message : 'Network error.', variant: 'error' });
    }
  };

  const handleStageChange = async (dealId: string, nextStage: string) => {
    try {
      const res = await apiFetch(`/api/deals/${dealId}`, {
        method: 'PATCH',
        headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify({ stage: nextStage }),
      });
      const { errorMessage } = await readApiJson(res);
      if (res.ok) {
        toast({ title: `Deal stage updated to ${nextStage}`, variant: 'success' });
        void loadAll();
      } else {
        toast({ title: 'Stage update failed', description: errorMessage || undefined, variant: 'error' });
      }
    } catch (err) {
      toast({ title: 'Stage update failed', description: err instanceof Error ? err.message : 'Network error.', variant: 'error' });
    }
  };

  const handleDeleteDeal = async (dealId: string) => {
    try {
      const res = await apiFetch(`/api/deals/${dealId}`, { method: 'DELETE' });
      const { errorMessage } = await readApiJson(res);
      if (res.ok) {
        toast({ title: 'Deal deleted', variant: 'info' });
        void loadAll();
      } else {
        toast({ title: 'Delete failed', description: errorMessage || undefined, variant: 'error' });
      }
    } catch (err) {
      toast({ title: 'Delete failed', description: err instanceof Error ? err.message : 'Network error.', variant: 'error' });
    }
  };

  const handleCreateProposal = async (e: React.FormEvent) => {
    e.preventDefault();
    if (!proposalDealId || !proposalTitle) return;
    try {
      const res = await apiFetch('/api/proposals', {
        method: 'POST',
        headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify({
          deal_id: proposalDealId,
          title: proposalTitle,
          amount: Number(proposalAmount) || 0,
          status: 'sent',
        }),
      });
      const { errorMessage } = await readApiJson(res);
      if (res.ok) {
        toast({ title: 'Proposal logged', variant: 'success' });
        setProposalTitle('');
        setProposalAmount('');
        loadAll();
      } else {
        toast({ title: 'Failed to log proposal', description: errorMessage || undefined, variant: 'error' });
      }
    } catch (err) {
      toast({ title: 'Failed to log proposal', description: err instanceof Error ? err.message : 'Network error.', variant: 'error' });
    }
  };

  const handleProposalStatusChange = async (proposalId: string, nextStatus: string) => {
    try {
      const res = await apiFetch(`/api/proposals/${proposalId}`, {
        method: 'PATCH',
        headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify({ status: nextStatus }),
      });
      const { errorMessage } = await readApiJson(res);
      if (res.ok) {
        toast({ title: 'Proposal status updated', variant: 'info' });
        loadAll();
      } else {
        toast({ title: 'Failed to update proposal', description: errorMessage || undefined, variant: 'error' });
      }
    } catch (err) {
      toast({ title: 'Failed to update proposal', description: err instanceof Error ? err.message : 'Network error.', variant: 'error' });
    }
  };

  const handleDeleteProposal = async (proposalId: string) => {
    try {
      const res = await apiFetch(`/api/proposals/${proposalId}`, {
        method: 'DELETE',
      });
      const { errorMessage } = await readApiJson(res);
      if (res.ok) {
        toast({ title: 'Proposal deleted', variant: 'info' });
        loadAll();
      } else {
        toast({ title: 'Failed to delete proposal', description: errorMessage || undefined, variant: 'error' });
      }
    } catch (err) {
      toast({ title: 'Failed to delete proposal', description: err instanceof Error ? err.message : 'Network error.', variant: 'error' });
    }
  };

  return (
    <div className="space-y-6">
      <PageHeader
        title="Deals & Proposals"
        description="Track revenue opportunities, pipeline stages, expected close dates, and client proposals."
      />

      {leads.length > 0 && (
        <div className="grid grid-cols-1 lg:grid-cols-2 gap-6">
          <Card>
            <CardHeader>
              <CardTitle>Create Deal</CardTitle>
            </CardHeader>
            <CardContent>
              <form onSubmit={handleCreateDeal} className="grid grid-cols-1 sm:grid-cols-2 gap-3">
                <div>
                  <Label htmlFor="dLead">Lead</Label>
                  <Select id="dLead" value={leadId} onChange={(e) => setLeadId(e.target.value)}>
                    {leads.map((l) => (
                      <option key={l.id} value={l.id}>
                        {l.business_name}
                      </option>
                    ))}
                  </Select>
                </div>
                <div>
                  <Label htmlFor="dStage">Stage</Label>
                  <Select
                    id="dStage"
                    value={stage}
                    onChange={(e) => setStage(e.target.value as (typeof DEAL_STAGES)[number])}
                  >
                    {DEAL_STAGES.map((st) => (
                      <option key={st} value={st}>
                        {st}
                      </option>
                    ))}
                  </Select>
                </div>
                <div>
                  <Label htmlFor="dVal">Value (USD)</Label>
                  <Input
                    id="dVal"
                    type="number"
                    min={0}
                    value={value}
                    onChange={(e) => setValue(e.target.value)}
                  />
                </div>
                <div>
                  <Label htmlFor="dClose">Expected Close Date</Label>
                  <Input
                    id="dClose"
                    type="date"
                    value={expectedClose}
                    onChange={(e) => setExpectedClose(e.target.value)}
                  />
                </div>
                <div className="sm:col-span-2">
                  <Button type="submit">Save Deal</Button>
                </div>
              </form>
            </CardContent>
          </Card>

          {deals.length > 0 && (
            <Card>
              <CardHeader>
                <CardTitle className="flex items-center gap-2">
                  <FileText className="w-4 h-4 text-indigo-600" />
                  Attach Proposal
                </CardTitle>
              </CardHeader>
              <CardContent>
                <form onSubmit={handleCreateProposal} className="space-y-3">
                  <div>
                    <Label htmlFor="pDeal">Deal</Label>
                    <Select
                      id="pDeal"
                      value={proposalDealId}
                      onChange={(e) => setProposalDealId(e.target.value)}
                    >
                      {deals.map((d) => (
                        <option key={d.id} value={d.id}>
                          {d.lead?.business_name || 'Deal'} (${Number(d.value).toLocaleString()})
                        </option>
                      ))}
                    </Select>
                  </div>
                  <div className="grid grid-cols-2 gap-3">
                    <div>
                      <Label htmlFor="pTitle">Proposal Title</Label>
                      <Input
                        id="pTitle"
                        required
                        value={proposalTitle}
                        onChange={(e) => setProposalTitle(e.target.value)}
                        placeholder="Web Redesign + AI Booking"
                      />
                    </div>
                    <div>
                      <Label htmlFor="pAmt">Amount (USD)</Label>
                      <Input
                        id="pAmt"
                        type="number"
                        min={0}
                        required
                        value={proposalAmount}
                        onChange={(e) => setProposalAmount(e.target.value)}
                      />
                    </div>
                  </div>
                  <Button type="submit" variant="outline">
                    Add Proposal
                  </Button>
                </form>
              </CardContent>
            </Card>
          )}
        </div>
      )}

      {loading ? (
        <Card className="h-40 animate-pulse bg-slate-100" />
      ) : deals.length === 0 ? (
        <EmptyState
          icon={Briefcase}
          title="No deals created yet"
          description="Create deals from interested prospects to track pipeline value, proposals, and closed-won revenue."
        />
      ) : (
        <div className="space-y-3">
          {deals.map((d) => (
            <Card key={d.id}>
              <CardContent className="p-4 space-y-3">
                <div className="flex flex-col sm:flex-row sm:items-center justify-between gap-4">
                  <div>
                    <Link
                      href={`/leads/${d.lead_id}`}
                      className="font-display text-base font-semibold text-slate-900 hover:text-indigo-600"
                    >
                      {d.lead?.business_name || 'Business Deal'}
                    </Link>
                    <p className="text-xs text-slate-500 mt-0.5">
                      Value: <strong className="text-slate-900">${Number(d.value).toLocaleString()}</strong>{' '}
                      &middot; Proposals: {d.proposals?.length || 0}
                    </p>
                  </div>
                  <div className="flex items-center gap-2.5">
                    <Badge variant={d.stage === 'Won' ? 'success' : d.stage === 'Lost' ? 'destructive' : 'default'}>
                      {d.stage}
                    </Badge>
                    <Select
                      value={d.stage}
                      onChange={(e) => handleStageChange(d.id, e.target.value)}
                      className="w-40"
                    >
                      {DEAL_STAGES.map((st) => (
                        <option key={st} value={st}>
                          {st}
                        </option>
                      ))}
                    </Select>
                    <Button
                      size="sm"
                      variant="ghost"
                      className="text-red-600 hover:text-red-700 hover:bg-red-50"
                      onClick={() => handleDeleteDeal(d.id)}
                      title="Delete deal"
                    >
                      <Trash2 className="w-3.5 h-3.5" />
                    </Button>
                  </div>
                </div>
                {d.proposals && d.proposals.length > 0 && (
                  <div className="flex flex-wrap gap-2 pt-2 border-t border-slate-100">
                    {d.proposals.map((p) => (
                      <div
                        key={p.id}
                        className="flex items-center gap-2 rounded-lg border border-slate-200 bg-slate-50 px-2.5 py-1.5 text-xs"
                      >
                        <span className="font-medium text-slate-800">
                          {p.title} (${Number(p.amount).toLocaleString()})
                        </span>
                        <Select
                          value={p.status}
                          onChange={(e) => handleProposalStatusChange(p.id, e.target.value)}
                          className="h-7 text-xs w-28"
                          aria-label={`Status for ${p.title}`}
                        >
                          {PROPOSAL_STATUSES.map((pst) => (
                            <option key={pst} value={pst}>
                              {pst}
                            </option>
                          ))}
                        </Select>
                        <Button
                          size="sm"
                          variant="ghost"
                          className="h-7 w-7 p-0 text-red-600 hover:text-red-700 hover:bg-red-50"
                          onClick={() => handleDeleteProposal(p.id)}
                          title="Delete proposal"
                        >
                          <Trash2 className="w-3.5 h-3.5" />
                        </Button>
                      </div>
                    ))}
                  </div>
                )}
              </CardContent>
            </Card>
          ))}
        </div>
      )}
    </div>
  );
}
