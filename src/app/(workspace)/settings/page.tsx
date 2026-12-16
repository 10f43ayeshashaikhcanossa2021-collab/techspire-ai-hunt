'use client';

import React, { useCallback, useEffect, useState } from 'react';
import { useRouter } from 'next/navigation';
import { sendPasswordResetEmail } from 'firebase/auth';
import { Check, KeyRound, MailPlus, ServerCog, Trash2, Users } from 'lucide-react';
import { Badge } from '@/components/ui/badge';
import { Button } from '@/components/ui/button';
import { Card, CardContent, CardHeader, CardTitle } from '@/components/ui/card';
import { Input } from '@/components/ui/input';
import { Label } from '@/components/ui/label';
import { PageHeader } from '@/components/ui/page-header';
import { Select } from '@/components/ui/select';
import { getFirebaseAuth } from '@/lib/firebase/client';
import { apiFetch, readApiJson } from '@/lib/firebase/apiFetch';
import { useAuth } from '@/hooks/useAuth';
import { useToast } from '@/hooks/useToast';
import type { UserRole, WorkspaceInvite } from '@/types/domain';

interface HealthIntegrations {
  firebase: boolean;
  gemini: boolean;
  overpass: boolean;
  csv_import: boolean;
}

interface WorkspaceMemberItem {
  id: string;
  user_id: string;
  display_name: string;
  role: UserRole;
  status: string;
  is_current_user: boolean;
  created_at: string;
}

export default function SettingsPage() {
  const router = useRouter();
  const { user, organisation, profile, refreshProfile } = useAuth();
  const { toast } = useToast();
  const [integrations, setIntegrations] = useState<HealthIntegrations | null>(null);
  const [members, setMembers] = useState<WorkspaceMemberItem[]>([]);
  const [outgoingInvites, setOutgoingInvites] = useState<WorkspaceInvite[]>([]);
  const [incomingInvites, setIncomingInvites] = useState<WorkspaceInvite[]>([]);
  const [inviteEmail, setInviteEmail] = useState('');
  const [inviteRole, setInviteRole] = useState<UserRole>('owner');
  const [submittingInvite, setSubmittingInvite] = useState(false);
  const [acceptingId, setAcceptingId] = useState<string | null>(null);

  const loadWorkspaceMembers = useCallback(async () => {
    if (!user || !user.emailVerified) return;
    try {
      const res = await apiFetch('/api/workspace/members', { cache: 'no-store' });
      const { data } = await readApiJson<{
        members?: WorkspaceMemberItem[];
        outgoing_invites?: WorkspaceInvite[];
        incoming_invites?: WorkspaceInvite[];
      }>(res);
      if (res.ok && data) {
        setMembers(data.members || []);
        setOutgoingInvites(data.outgoing_invites || []);
        setIncomingInvites(data.incoming_invites || []);
      }
    } catch {
      // Ignore background load error
    }
  }, [user]);

  useEffect(() => {
    fetch('/api/health', { cache: 'no-store' })
      .then((res) => readApiJson<{ integrations?: HealthIntegrations }>(res))
      .then(({ data }) => {
        if (data?.integrations) setIntegrations(data.integrations);
      })
      .catch(() => undefined);
  }, []);

  useEffect(() => {
    void loadWorkspaceMembers();
  }, [loadWorkspaceMembers]);

  const handleSendInvite = async (e: React.FormEvent) => {
    e.preventDefault();
    if (!inviteEmail.trim()) return;
    setSubmittingInvite(true);
    try {
      const res = await apiFetch('/api/workspace/invites', {
        method: 'POST',
        headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify({
          email: inviteEmail.trim(),
          role: inviteRole,
        }),
      });
      const { errorMessage } = await readApiJson(res);
      if (!res.ok) {
        toast({
          title: 'Failed to create invite',
          description: errorMessage || undefined,
          variant: 'error',
        });
        return;
      }
      setInviteEmail('');
      toast({
        title: 'Invitation sent',
        description: 'They can accept it in Workspace Settings or on next first login.',
        variant: 'success',
      });
      await loadWorkspaceMembers();
    } catch (err) {
      toast({
        title: 'Failed to create invite',
        description: err instanceof Error ? err.message : 'Network error.',
        variant: 'error',
      });
    } finally {
      setSubmittingInvite(false);
    }
  };

  const handleRevokeInvite = async (inviteId: string) => {
    try {
      const res = await apiFetch(`/api/workspace/invites/${inviteId}`, {
        method: 'DELETE',
      });
      const { errorMessage } = await readApiJson(res);
      if (!res.ok) {
        toast({
          title: 'Failed to revoke invite',
          description: errorMessage || undefined,
          variant: 'error',
        });
        return;
      }
      toast({ title: 'Invitation revoked', variant: 'info' });
      await loadWorkspaceMembers();
    } catch (err) {
      toast({
        title: 'Failed to revoke invite',
        description: err instanceof Error ? err.message : 'Network error.',
        variant: 'error',
      });
    }
  };

  const handleAcceptInvite = async (invite: WorkspaceInvite) => {
    setAcceptingId(invite.id);
    try {
      const res = await apiFetch(`/api/workspace/invites/${invite.id}/accept`, {
        method: 'POST',
      });
      const { errorMessage } = await readApiJson(res);
      if (!res.ok) {
        toast({
          title: 'Failed to join workspace',
          description: errorMessage || undefined,
          variant: 'error',
        });
        return;
      }
      await refreshProfile();
      toast({
        title: `Joined "${invite.organisation_name}" as ${invite.role}`,
        variant: 'success',
      });
      await loadWorkspaceMembers();
      router.refresh();
    } catch (err) {
      toast({
        title: 'Failed to join workspace',
        description: err instanceof Error ? err.message : 'Network error.',
        variant: 'error',
      });
    } finally {
      setAcceptingId(null);
    }
  };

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

  const canManageTeam = profile?.role === 'owner' || profile?.role === 'admin';

  return (
    <div className="space-y-6 max-w-4xl">
      <PageHeader
        title="Workspace Settings"
        description="View server integration readiness, manage co-owners, and control account security."
      />

      {incomingInvites.length > 0 && (
        <Card className="border-indigo-200 bg-indigo-50/40">
          <CardHeader>
            <CardTitle className="flex items-center gap-2 text-indigo-900">
              <MailPlus className="w-4 h-4 text-indigo-600" />
              Pending Workspace Invitations
            </CardTitle>
          </CardHeader>
          <CardContent className="space-y-3">
            {incomingInvites.map((inv) => (
              <div
                key={inv.id}
                className="flex flex-wrap items-center justify-between gap-3 rounded-lg border border-indigo-200 bg-white px-4 py-3"
              >
                <div className="text-xs">
                  <p className="font-semibold text-slate-900">
                    Join &ldquo;{inv.organisation_name}&rdquo; as {inv.role}
                  </p>
                  <p className="text-slate-500">
                    Invited by {inv.invited_by_email || 'workspace owner'} &middot; grants shared
                    access to campaigns, leads, audits, and CRM pipeline.
                  </p>
                </div>
                <Button
                  size="sm"
                  onClick={() => handleAcceptInvite(inv)}
                  disabled={acceptingId === inv.id}
                >
                  <Check className="w-3.5 h-3.5" />
                  {acceptingId === inv.id ? 'Joining...' : `Accept & Join as ${inv.role}`}
                </Button>
              </div>
            ))}
          </CardContent>
        </Card>
      )}

      <Card>
        <CardHeader>
          <CardTitle className="flex items-center justify-between gap-2">
            <span className="flex items-center gap-2">
              <Users className="w-4 h-4 text-indigo-600" />
              Co-Owners &amp; Team Members
            </span>
            {organisation && (
              <Badge variant="secondary">
                {organisation.name} &middot; Your role: {profile?.role || 'member'}
              </Badge>
            )}
          </CardTitle>
        </CardHeader>
        <CardContent className="space-y-4">
          <div className="divide-y divide-slate-100 rounded-lg border border-slate-200">
            {members.length === 0 ? (
              <div className="px-4 py-3 text-xs text-slate-500">
                Loading active workspace members...
              </div>
            ) : (
              members.map((m) => (
                <div key={m.id} className="flex items-center justify-between px-4 py-2.5 text-xs">
                  <div>
                    <span className="font-medium text-slate-900">{m.display_name}</span>
                    {m.is_current_user && (
                      <span className="ml-2 text-slate-400">(you)</span>
                    )}
                  </div>
                  <Badge variant={m.role === 'owner' ? 'success' : 'default'}>{m.role}</Badge>
                </div>
              ))
            )}
          </div>

          {canManageTeam && (
            <form onSubmit={handleSendInvite} className="grid grid-cols-1 sm:grid-cols-12 gap-3 pt-2">
              <div className="sm:col-span-6">
                <Label htmlFor="inviteEmail">Invite Co-Owner or Teammate Email</Label>
                <Input
                  id="inviteEmail"
                  type="email"
                  required
                  placeholder="coowner@example.com"
                  value={inviteEmail}
                  onChange={(e) => setInviteEmail(e.target.value)}
                />
              </div>
              <div className="sm:col-span-3">
                <Label htmlFor="inviteRole">Role</Label>
                <Select
                  id="inviteRole"
                  value={inviteRole}
                  onChange={(e) => setInviteRole(e.target.value as UserRole)}
                >
                  {profile?.role === 'owner' && <option value="owner">Co-Owner (owner)</option>}
                  <option value="admin">Admin</option>
                  <option value="member">Member</option>
                </Select>
              </div>
              <div className="sm:col-span-3 flex items-end">
                <Button type="submit" className="w-full" disabled={submittingInvite || !user}>
                  <MailPlus className="w-3.5 h-3.5" />
                  {submittingInvite ? 'Inviting...' : 'Send Invite'}
                </Button>
              </div>
            </form>
          )}

          {outgoingInvites.length > 0 && (
            <div className="space-y-2 pt-2">
              <p className="text-xs font-medium text-slate-600">Pending Sent Invitations</p>
              <div className="divide-y divide-slate-100 rounded-lg border border-slate-200">
                {outgoingInvites.map((inv) => (
                  <div key={inv.id} className="flex items-center justify-between px-4 py-2 text-xs">
                    <div>
                      <span className="font-medium text-slate-900">{inv.invited_email}</span>
                      <span className="ml-2 text-slate-500">({inv.role})</span>
                    </div>
                    <Button
                      size="sm"
                      variant="ghost"
                      className="text-red-600 hover:text-red-700 hover:bg-red-50"
                      onClick={() => handleRevokeInvite(inv.id)}
                      title="Revoke invite"
                    >
                      <Trash2 className="w-3.5 h-3.5" />
                    </Button>
                  </div>
                ))}
              </div>
            </div>
          )}
        </CardContent>
      </Card>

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
