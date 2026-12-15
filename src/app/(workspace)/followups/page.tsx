'use client';

import React, { useCallback, useEffect, useState } from 'react';
import Link from 'next/link';
import { CalendarClock, CheckCircle2, Trash2 } from 'lucide-react';
import { Badge } from '@/components/ui/badge';
import { Button } from '@/components/ui/button';
import { Card, CardContent, CardHeader, CardTitle } from '@/components/ui/card';
import { EmptyState } from '@/components/ui/empty-state';
import { Input } from '@/components/ui/input';
import { Label } from '@/components/ui/label';
import { PageHeader } from '@/components/ui/page-header';
import { Select } from '@/components/ui/select';
import { Tabs } from '@/components/ui/tabs';
import { useAuth } from '@/hooks/useAuth';
import { useOrgRealtime } from '@/hooks/useOrgRealtime';
import { useToast } from '@/hooks/useToast';
import { apiFetch } from '@/lib/firebase/apiFetch';
import type { Followup, Lead } from '@/types/domain';

export default function FollowupsPage() {
  const { firebaseConfigured, user } = useAuth();
  const { toast } = useToast();
  const [followups, setFollowups] = useState<Followup[]>([]);
  const [leads, setLeads] = useState<Lead[]>([]);
  const [tab, setTab] = useState('all');
  const [leadId, setLeadId] = useState('');
  const [dueAt, setDueAt] = useState('');
  const [notes, setNotes] = useState('');
  const [loading, setLoading] = useState(true);

  const loadAll = useCallback(async () => {
    if (!firebaseConfigured || !user || !user.emailVerified) {
      setLoading(false);
      return;
    }
    setLoading(true);
    try {
      const [fRes, lRes] = await Promise.all([
        apiFetch('/api/followups', { cache: 'no-store' }),
        apiFetch('/api/leads', { cache: 'no-store' }),
      ]);
      if (fRes.ok) {
        const fData = await fRes.json();
        setFollowups(fData.followups || []);
      }
      if (lRes.ok) {
        const lData = await lRes.json();
        const lList = (lData.leads || []) as Lead[];
        setLeads(lList);
        if (!leadId && lList[0]) setLeadId(lList[0].id);
      }
    } finally {
      setLoading(false);
    }
  }, [firebaseConfigured, user, leadId]);

  useEffect(() => {
    void loadAll();
  }, [loadAll]);

  useOrgRealtime(['follow_ups', 'leads'], () => {
    void loadAll();
  });

  const handleCreate = async (e: React.FormEvent) => {
    e.preventDefault();
    if (!leadId || !dueAt) return;
    const res = await apiFetch('/api/followups', {
      method: 'POST',
      headers: { 'Content-Type': 'application/json' },
      body: JSON.stringify({
        lead_id: leadId,
        due_at: new Date(dueAt).toISOString(),
        notes,
      }),
    });
    if (res.ok) {
      toast({ title: 'Follow-up scheduled', variant: 'success' });
      setDueAt('');
      setNotes('');
      void loadAll();
    } else {
      const data = await res.json().catch(() => ({}));
      toast({ title: 'Failed to schedule follow-up', description: data.error, variant: 'error' });
    }
  };

  const markComplete = async (id: string) => {
    const res = await apiFetch(`/api/followups/${id}`, {
      method: 'PATCH',
      headers: { 'Content-Type': 'application/json' },
      body: JSON.stringify({ status: 'completed' }),
    });
    if (res.ok) {
      toast({ title: 'Follow-up completed', variant: 'success' });
      loadAll();
    } else {
      const data = await res.json().catch(() => ({}));
      toast({ title: 'Update failed', description: data.error, variant: 'error' });
    }
  };

  const deleteFollowup = async (id: string) => {
    const res = await apiFetch(`/api/followups/${id}`, { method: 'DELETE' });
    if (res.ok) {
      toast({ title: 'Follow-up deleted', variant: 'info' });
      void loadAll();
    } else {
      const data = await res.json().catch(() => ({}));
      toast({ title: 'Delete failed', description: data.error, variant: 'error' });
    }
  };

  const visible =
    tab === 'all' ? followups : followups.filter((f) => f.status === tab);

  return (
    <div className="space-y-6">
      <PageHeader
        title="Follow-ups"
        description="Track due, overdue, and completed sales follow-up reminders across your pipeline."
      />

      {leads.length > 0 && (
        <Card>
          <CardHeader>
            <CardTitle>Schedule Follow-up Reminder</CardTitle>
          </CardHeader>
          <CardContent>
            <form onSubmit={handleCreate} className="grid grid-cols-1 md:grid-cols-4 gap-3 items-end">
              <div>
                <Label htmlFor="fuLead">Lead</Label>
                <Select id="fuLead" value={leadId} onChange={(e) => setLeadId(e.target.value)}>
                  {leads.map((l) => (
                    <option key={l.id} value={l.id}>
                      {l.business_name}
                    </option>
                  ))}
                </Select>
              </div>
              <div>
                <Label htmlFor="fuDate">Due Date &amp; Time</Label>
                <Input
                  id="fuDate"
                  type="datetime-local"
                  required
                  value={dueAt}
                  onChange={(e) => setDueAt(e.target.value)}
                />
              </div>
              <div>
                <Label htmlFor="fuNote">Notes</Label>
                <Input
                  id="fuNote"
                  value={notes}
                  onChange={(e) => setNotes(e.target.value)}
                  placeholder="Call back regarding proposal..."
                />
              </div>
              <Button type="submit">Add Follow-up</Button>
            </form>
          </CardContent>
        </Card>
      )}

      <Tabs
        value={tab}
        onChange={setTab}
        tabs={[
          { id: 'all', label: 'All', count: followups.length },
          {
            id: 'overdue',
            label: 'Overdue',
            count: followups.filter((f) => f.status === 'overdue').length,
          },
          {
            id: 'due',
            label: 'Due',
            count: followups.filter((f) => f.status === 'due').length,
          },
          {
            id: 'completed',
            label: 'Completed',
            count: followups.filter((f) => f.status === 'completed').length,
          },
        ]}
      />

      {loading ? (
        <Card className="h-40 animate-pulse bg-slate-100" />
      ) : visible.length === 0 ? (
        <EmptyState
          icon={CalendarClock}
          title="No follow-ups in this list"
          description="Schedule follow-up reminders above or from any lead detail page."
        />
      ) : (
        <div className="space-y-3">
          {visible.map((f) => (
            <Card key={f.id}>
              <CardContent className="p-4 flex flex-col sm:flex-row sm:items-center justify-between gap-3">
                <div>
                  <Link
                    href={`/leads/${f.lead_id}`}
                    className="font-semibold text-sm text-slate-900 hover:text-indigo-600"
                  >
                    {f.lead?.business_name || 'Lead'}
                  </Link>
                  <p className="text-xs text-slate-600 mt-0.5">{f.notes || 'Follow-up task'}</p>
                  <p className="text-[11px] text-slate-400 mt-1">
                    Due: {new Date(f.due_at).toLocaleString()}
                  </p>
                </div>
                <div className="flex items-center gap-2 shrink-0">
                  <Badge
                    variant={
                      f.status === 'completed'
                        ? 'success'
                        : f.status === 'overdue'
                        ? 'destructive'
                        : 'warning'
                    }
                  >
                    {f.status}
                  </Badge>
                  {f.status !== 'completed' && (
                    <Button size="sm" variant="outline" onClick={() => markComplete(f.id)}>
                      <CheckCircle2 className="w-3.5 h-3.5" />
                      Complete
                    </Button>
                  )}
                  <Button
                    size="sm"
                    variant="ghost"
                    className="text-red-600 hover:text-red-700 hover:bg-red-50"
                    onClick={() => deleteFollowup(f.id)}
                    title="Delete follow-up"
                  >
                    <Trash2 className="w-3.5 h-3.5" />
                  </Button>
                </div>
              </CardContent>
            </Card>
          ))}
        </div>
      )}
    </div>
  );
}
