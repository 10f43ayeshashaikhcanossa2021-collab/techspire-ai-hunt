'use client';

import React, { useCallback, useEffect, useState } from 'react';
import Link from 'next/link';
import { Star } from 'lucide-react';
import { Badge } from '@/components/ui/badge';
import { Button } from '@/components/ui/button';
import { Card, CardContent } from '@/components/ui/card';
import { EmptyState } from '@/components/ui/empty-state';
import { PageHeader } from '@/components/ui/page-header';
import { useAuth } from '@/hooks/useAuth';
import { useOrgRealtime } from '@/hooks/useOrgRealtime';
import { apiFetch } from '@/lib/firebase/apiFetch';
import type { Lead } from '@/types/domain';

export default function InterestedLeadsPage() {
  const { firebaseConfigured, user } = useAuth();
  const [leads, setLeads] = useState<Lead[]>([]);
  const [loading, setLoading] = useState(true);

  const loadLeads = useCallback(async () => {
    if (!firebaseConfigured || !user || !user.emailVerified) {
      setLoading(false);
      return;
    }
    try {
      const res = await apiFetch('/api/leads', { cache: 'no-store' });
      if (res.ok) {
        const data = await res.json();
        if (data?.leads) {
          setLeads(
            (data.leads as Lead[]).filter((l) =>
              ['Interested', 'Meeting Scheduled', 'Proposal Shared'].includes(l.pipeline_stage)
            )
          );
        }
      }
    } finally {
      setLoading(false);
    }
  }, [firebaseConfigured, user]);

  useEffect(() => {
    void loadLeads();
  }, [loadLeads]);

  useOrgRealtime(['leads'], () => {
    void loadLeads();
  });

  return (
    <div className="space-y-6">
      <PageHeader
        title="Interested Leads"
        description="High-intent prospects marked Interested, Meeting Scheduled, or Proposal Shared requiring prompt founder follow-up."
      />

      {loading ? (
        <Card className="h-48 animate-pulse bg-slate-100" />
      ) : leads.length === 0 ? (
        <EmptyState
          icon={Star}
          title="No interested leads yet"
          description="Prospects logged as Interested, Meeting Scheduled, or Proposal Shared in CRM appear here."
          action={
            <Link href="/crm">
              <Button variant="outline">Open CRM Pipeline</Button>
            </Link>
          }
        />
      ) : (
        <div className="grid grid-cols-1 md:grid-cols-2 gap-4">
          {leads.map((l) => (
            <Card key={l.id}>
              <CardContent className="p-5 flex items-start justify-between gap-4">
                <div>
                  <Link
                    href={`/leads/${l.id}`}
                    className="font-display text-base font-semibold text-slate-900 hover:text-indigo-600"
                  >
                    {l.business_name}
                  </Link>
                  <p className="text-xs text-slate-500 mt-0.5">
                    {l.category} &middot; {l.public_phone || l.public_email || 'No contact'}
                  </p>
                  {l.notes && (
                    <p className="text-xs text-slate-600 mt-2 line-clamp-2">{l.notes}</p>
                  )}
                </div>
                <div className="flex flex-col items-end gap-2 shrink-0">
                  <Badge variant="success">{l.pipeline_stage}</Badge>
                  <Link href={`/leads/${l.id}`}>
                    <Button size="sm" variant="outline">
                      Open Lead
                    </Button>
                  </Link>
                </div>
              </CardContent>
            </Card>
          ))}
        </div>
      )}
    </div>
  );
}
