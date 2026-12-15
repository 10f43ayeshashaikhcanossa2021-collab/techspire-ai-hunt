'use client';

import React, { useEffect, useState } from 'react';
import { User } from 'lucide-react';
import { Badge } from '@/components/ui/badge';
import { Button } from '@/components/ui/button';
import { Card, CardContent, CardHeader, CardTitle } from '@/components/ui/card';
import { Input } from '@/components/ui/input';
import { Label } from '@/components/ui/label';
import { PageHeader } from '@/components/ui/page-header';
import { useAuth } from '@/hooks/useAuth';
import { useToast } from '@/hooks/useToast';
import { apiFetch, readApiJson } from '@/lib/firebase/apiFetch';

export default function ProfilePage() {
  const { user, profile, organisation, refreshProfile } = useAuth();
  const { toast } = useToast();
  const [displayName, setDisplayName] = useState('');
  const [orgName, setOrgName] = useState('');
  const [saving, setSaving] = useState(false);

  useEffect(() => {
    if (profile) setDisplayName(profile.display_name);
    if (organisation) setOrgName(organisation.name);
  }, [profile, organisation]);

  const handleSave = async (e: React.FormEvent) => {
    e.preventDefault();
    setSaving(true);
    try {
      const res = await apiFetch('/api/profile', {
        method: 'PATCH',
        headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify({
          display_name: displayName,
          organisation_name: orgName,
        }),
      });
      const { errorMessage } = await readApiJson(res);
      if (res.ok) {
        await refreshProfile();
        toast({ title: 'Profile updated', variant: 'success' });
      } else {
        toast({ title: 'Update failed', description: errorMessage || undefined, variant: 'error' });
      }
    } catch (err) {
      toast({ title: 'Update failed', description: err instanceof Error ? err.message : 'Network error.', variant: 'error' });
    } finally {
      setSaving(false);
    }
  };

  return (
    <div className="space-y-6 max-w-2xl">
      <PageHeader
        title="Profile & Organisation"
        description="Update your display name and organisation workspace details."
      />

      <Card>
        <CardHeader>
          <CardTitle className="flex items-center gap-2">
            <User className="w-4 h-4 text-indigo-600" />
            Account Information
          </CardTitle>
        </CardHeader>
        <CardContent>
          <form onSubmit={handleSave} className="space-y-4">
            <div>
              <Label>Email Address</Label>
              <Input value={user?.email || ''} disabled />
            </div>
            <div>
              <Label htmlFor="dispName">Display Name</Label>
              <Input
                id="dispName"
                required
                value={displayName}
                onChange={(e) => setDisplayName(e.target.value)}
              />
            </div>
            <div>
              <Label htmlFor="orgName">Organisation Name</Label>
              <Input
                id="orgName"
                required
                value={orgName}
                onChange={(e) => setOrgName(e.target.value)}
              />
            </div>
            <div className="flex items-center justify-between pt-2">
              <div className="text-xs text-slate-500">
                Role: <Badge variant="default">{profile?.role || 'member'}</Badge>
              </div>
              <Button type="submit" disabled={saving || !user}>
                {saving ? 'Saving...' : 'Save Changes'}
              </Button>
            </div>
          </form>
        </CardContent>
      </Card>
    </div>
  );
}
