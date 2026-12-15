'use client';

import React, { useState } from 'react';
import Link from 'next/link';
import { useRouter } from 'next/navigation';
import { AuthShell } from '@/components/layout/AuthShell';
import { Button } from '@/components/ui/button';
import { Card, CardContent } from '@/components/ui/card';
import { Input } from '@/components/ui/input';
import { Label } from '@/components/ui/label';
import { SupabaseNotice } from '@/components/ui/supabase-notice';
import { createClient, isSupabaseClientConfigured } from '@/lib/supabase/client';
import { useToast } from '@/hooks/useToast';

export default function RegisterPage() {
  const [displayName, setDisplayName] = useState('');
  const [organisationName, setOrganisationName] = useState('');
  const [email, setEmail] = useState('');
  const [password, setPassword] = useState('');
  const [submitting, setSubmitting] = useState(false);
  const [error, setError] = useState('');
  const [confirmationSent, setConfirmationSent] = useState(false);
  const router = useRouter();
  const { toast } = useToast();
  const configured = isSupabaseClientConfigured();

  const handleSubmit = async (e: React.FormEvent) => {
    e.preventDefault();
    setError('');

    const supabase = createClient();
    if (!supabase) {
      setError('Supabase is not configured.');
      return;
    }

    if (password.length < 8) {
      setError('Password must be at least 8 characters long.');
      return;
    }

    setSubmitting(true);
    try {
      const { data, error: signUpErr } = await supabase.auth.signUp({
        email: email.trim(),
        password,
        options: {
          emailRedirectTo: `${window.location.origin}/auth/callback?next=/dashboard`,
          data: {
            display_name: displayName.trim(),
            organisation_name: organisationName.trim() || `${displayName.trim()} Workspace`,
          },
        },
      });

      if (signUpErr) {
        setError(signUpErr.message);
        return;
      }

      if (data.session) {
        toast({
          title: 'Workspace created',
          description: 'Your organisation and profile are ready.',
          variant: 'success',
        });
        router.push('/dashboard');
      } else {
        setConfirmationSent(true);
      }
    } finally {
      setSubmitting(false);
    }
  };

  return (
    <AuthShell
      title="Create your workspace"
      subtitle="Set up your TechSpire organisation with isolated lead and CRM storage."
    >
      {!configured && <SupabaseNotice compact />}

      <Card>
        <CardContent className="p-6 space-y-4">
          {confirmationSent ? (
            <div className="space-y-3 text-sm text-slate-700">
              <p className="font-semibold text-emerald-700">
                Verification email sent to {email}
              </p>
              <p className="text-xs text-slate-600 leading-relaxed">
                Click the confirmation link in your inbox to activate your account and
                provision your organisation workspace.
              </p>
              <Link href="/login">
                <Button variant="outline" className="w-full mt-2">
                  Return to Sign in
                </Button>
              </Link>
            </div>
          ) : (
            <form onSubmit={handleSubmit} className="space-y-4">
              {error && (
                <div className="rounded-lg border border-red-200 bg-red-50 px-3 py-2 text-xs text-red-700">
                  {error}
                </div>
              )}

              <div>
                <Label htmlFor="displayName">Full Name</Label>
                <Input
                  id="displayName"
                  required
                  value={displayName}
                  onChange={(e) => setDisplayName(e.target.value)}
                  placeholder="Ayesha Fernando"
                />
              </div>

              <div>
                <Label htmlFor="orgName">Organisation / Agency Name</Label>
                <Input
                  id="orgName"
                  required
                  value={organisationName}
                  onChange={(e) => setOrganisationName(e.target.value)}
                  placeholder="TechSpire Consulting"
                />
              </div>

              <div>
                <Label htmlFor="email">Work Email</Label>
                <Input
                  id="email"
                  type="email"
                  required
                  value={email}
                  onChange={(e) => setEmail(e.target.value)}
                  placeholder="you@company.com"
                />
              </div>

              <div>
                <Label htmlFor="password">Password (min 8 characters)</Label>
                <Input
                  id="password"
                  type="password"
                  required
                  minLength={8}
                  value={password}
                  onChange={(e) => setPassword(e.target.value)}
                  placeholder="••••••••"
                />
              </div>

              <Button type="submit" className="w-full" disabled={submitting || !configured}>
                {submitting ? 'Creating account...' : 'Create workspace'}
              </Button>
            </form>
          )}
        </CardContent>
      </Card>

      <p className="text-xs text-slate-600">
        Already have an account?{' '}
        <Link href="/login" className="font-semibold text-indigo-600 hover:underline">
          Sign in
        </Link>
      </p>
    </AuthShell>
  );
}
