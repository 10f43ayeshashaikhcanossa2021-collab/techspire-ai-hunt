'use client';

import React, { useEffect, useState } from 'react';
import { sendPasswordResetEmail } from 'firebase/auth';
import { KeyRound, ServerCog } from 'lucide-react';
import { Badge } from '@/components/ui/badge';
import { Button } from '@/components/ui/button';
import { Card, CardContent, CardHeader, CardTitle } from '@/components/ui/card';
import { PageHeader } from '@/components/ui/page-header';
import { getFirebaseAuth } from '@/lib/firebase/client';
import { readApiJson } from '@/lib/firebase/apiFetch';
import { useAuth } from '@/hooks/useAuth';
import { useToast } from '@/hooks/useToast';

interface HealthIntegrations {
  firebase: boolean;
  gemini: boolean;
  overpass: boolean;
  csv_import: boolean;
}

export default function SettingsPage() {
  const { user } = useAuth();
  const { toast } = useToast();
  const [integrations, setIntegrations] = useState<HealthIntegrations | null>(null);

  useEffect(() => {
    fetch('/api/health', { cache: 'no-store' })
      .then((res) => readApiJson<{ integrations?: HealthIntegrations }>(res))
      .then(({ data }) => {
        if (data?.integrations) setIntegrations(data.integrations);
      })
      .catch(() => undefined);
  }, []);

  const handlePasswordReset = async () => {
    if (!user?.email) return;
    const auth = getFirebaseAuth();
    if (!auth) return;
    try {
      await sendPasswordResetEmail(auth, user.email, {
        url: `${window.location.origin}/login`,
      });
      toast({
        title: 'Password reset link sent',
        description: `Check ${user.email} to update your password.`,
        variant: 'success',
      });
    } catch (err) {
      toast({
        title: 'Reset error',
        description: err instanceof Error ? err.message : 'Unable to send reset email.',
        variant: 'error',
      });
    }
  };

  return (
    <div className="space-y-6 max-w-4xl">
      <PageHeader
        title="Workspace Settings"
        description="View server integration readiness and manage your account security."
      />

      <Card>
        <CardHeader>
          <CardTitle className="flex items-center gap-2">
            <ServerCog className="w-4 h-4 text-indigo-600" />
            Server Integration Readiness
          </CardTitle>
        </CardHeader>
        <CardContent className="space-y-2.5 text-sm">
          {integrations ? (
            <div className="grid grid-cols-1 sm:grid-cols-2 gap-3">
              {[
                ['Firebase Auth & Cloud Firestore', integrations.firebase],
                ['Gemini AI (@google/genai)', integrations.gemini],
                ['OpenStreetMap / Overpass API', integrations.overpass],
                ['CSV Import Engine', integrations.csv_import],
              ].map(([name, ok]) => (
                <div
                  key={String(name)}
                  className="flex items-center justify-between rounded-lg border border-slate-200 px-3.5 py-2.5"
                >
                  <span className="text-xs font-medium text-slate-800">{String(name)}</span>
                  <Badge variant={ok ? 'success' : 'warning'}>
                    {ok ? 'Configured' : 'Not Configured'}
                  </Badge>
                </div>
              ))}
            </div>
          ) : (
            <p className="text-xs text-slate-500">Checking server integration state...</p>
          )}
        </CardContent>
      </Card>

      <Card>
        <CardHeader>
          <CardTitle className="flex items-center gap-2">
            <KeyRound className="w-4 h-4 text-indigo-600" />
            Account Security
          </CardTitle>
        </CardHeader>
        <CardContent className="flex items-center justify-between gap-4">
          <div className="text-xs text-slate-600">
            Signed in as <strong className="text-slate-900">{user?.email || 'Not signed in'}</strong>
          </div>
          <Button variant="outline" onClick={handlePasswordReset} disabled={!user}>
            Send Password Reset Email
          </Button>
        </CardContent>
      </Card>
    </div>
  );
}
