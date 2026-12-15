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
import { apiFetch } from '@/lib/firebase/apiFetch';
import type { Deal, Lead } from '@/types/domain';

const DEAL_STAGES = ['Qualified', 'Meeting', 'Proposal', 'Negotiation', 'Won', 'Lost'] as const;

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
      if (dRes.ok) {
        const dd = await dRes.json();
        const dList = (dd.deals || []) as Deal[];
        setDeals(dList);
        if (!proposalDealId && dList[0]) setProposalDealId(dList[0].id);
      }
      if (lRes.ok) {
        const ld = await lRes.json();
        const lList = (ld.leads || []) as Lead[];
        setLeads(lList);
        if (!leadId && lList[0]) setLeadId(lList[0].id);
      }
    } finally {
      setLoading(false);
    }
  }, [firebaseConfigured, user, leadId, proposalDealId]);

  useEffect(() => {
    void loadAll();
  }, [loadAll]);

  useOrgRealtime(['deals', 'proposals', 'leads'], () => {
    void loadAll();
  });

  const handleCreateDeal = async (e: React.FormEvent) => {
    e.preventDefault();
    if (!leadId) return;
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
    if (res.ok) {
      toast({ title: 'Deal created', variant: 'success' });
      void loadAll();
    } else {
      const data = await res.json().catch(() => ({}));
      toast({ title: 'Failed to create deal', description: data.error, variant: 'error' });
    }
  };

  const handleStageChange = async (dealId: string, nextStage: string) => {
    const res = await apiFetch(`/api/deals/${dealId}`, {
      method: 'PATCH',
      headers: { 'Content-Type': 'application/json' },
      body: JSON.stringify({ stage: nextStage }),
    });
    if (res.ok) {
      toast({ title: `Deal stage updated to ${nextStage}`, variant: 'success' });
      void loadAll();
    } else {
      const data = await res.json().catch(() => ({}));
      toast({ title: 'Stage update failed', description: data.error, variant: 'error' });
    }
  };

  const handleDeleteDeal = async (dealId: string) => {
    const res = await apiFetch(`/api/deals/${dealId}`, { method: 'DELETE' });
    if (res.ok) {
      toast({ title: 'Deal deleted', variant: 'info' });
      void loadAll();
    } else {
      const data = await res.json().catch(() => ({}));
      toast({ title: 'Delete failed', description: data.error, variant: 'error' });
    }
  };

  const handleCreateProposal = async (e: React.FormEvent) => {
    e.preventDefault();
    if (!proposalDealId || !proposalTitle) return;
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
    if (res.ok) {
      toast({ title: 'Proposal logged', variant: 'success' });
      setProposalTitle('');
      setProposalAmount('');
      loadAll();
    } else {
      const data = await res.json().catch(() => ({}));
      toast({ title: 'Failed to log proposal', description: data.error, variant: 'error' });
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
                      <Badge key={p.id} variant="secondary">
                        {p.title} (${Number(p.amount).toLocaleString()}) · {p.status}
                      </Badge>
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
