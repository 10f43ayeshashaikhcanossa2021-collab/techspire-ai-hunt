'use client';

import React, { useEffect, useState } from 'react';
import Link from 'next/link';
import { Star } from 'lucide-react';
import { Badge } from '@/components/ui/badge';
import { Button } from '@/components/ui/button';
import { Card, CardContent } from '@/components/ui/card';
import { EmptyState } from '@/components/ui/empty-state';
import { PageHeader } from '@/components/ui/page-header';
import { useAuth } from '@/hooks/useAuth';
import type { Lead } from '@/types/domain';

export default function InterestedLeadsPage() {
  const { supabaseConfigured, user } = useAuth();
  const [leads, setLeads] = useState<Lead[]>([]);
  const [loading, setLoading] = useState(true);

  useEffect(() => {
    if (!supabaseConfigured || !user) {
      setLoading(false);
      return;
    }
    fetch('/api/leads', { cache: 'no-store' })
      .then((res) => (res.ok ? res.json() : null))
      .then((data) => {
        if (data?.leads) {
          setLeads(
            (data.leads as Lead[]).filter((l) =>
              ['Interested', 'Meeting Scheduled', 'Proposal Shared'].includes(l.pipeline_stage)
            )
          );
        }
      })
      .finally(() => setLoading(false));
  }, [supabaseConfigured, user]);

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
