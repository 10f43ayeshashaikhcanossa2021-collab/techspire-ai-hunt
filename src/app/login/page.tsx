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

export default function LoginPage() {
  const [email, setEmail] = useState('');
  const [password, setPassword] = useState('');
  const [submitting, setSubmitting] = useState(false);
  const [error, setError] = useState('');
  const router = useRouter();
  const { toast } = useToast();
  const configured = isSupabaseClientConfigured();

  const handleSubmit = async (e: React.FormEvent) => {
    e.preventDefault();
    setError('');
    const supabase = createClient();
    if (!supabase) {
      setError('Supabase is not configured. Add NEXT_PUBLIC_SUPABASE_URL and NEXT_PUBLIC_SUPABASE_ANON_KEY.');
      return;
    }

    setSubmitting(true);
    try {
      const { error: authErr } = await supabase.auth.signInWithPassword({
        email: email.trim(),
        password,
      });
      if (authErr) {
        setError(authErr.message);
        return;
      }
      toast({ title: 'Signed in', description: 'Welcome back to TechSpire.', variant: 'success' });
      router.push('/dashboard');
      router.refresh();
    } finally {
      setSubmitting(false);
    }
  };

  const handleGoogleSignIn = async () => {
    const supabase = createClient();
    if (!supabase) return;
    setError('');
    const redirectTo = `${window.location.origin}/auth/callback?next=/dashboard`;
    const { error: oauthErr } = await supabase.auth.signInWithOAuth({
      provider: 'google',
      options: { redirectTo },
    });
    if (oauthErr) setError(oauthErr.message);
  };

  return (
    <AuthShell
      title="Sign in to your workspace"
      subtitle="Access campaigns, website audits, AI research, and CRM pipelines."
    >
      {!configured && <SupabaseNotice compact />}

      <Card>
        <CardContent className="p-6 space-y-4">
          {error && (
            <div className="rounded-lg border border-red-200 bg-red-50 px-3 py-2 text-xs text-red-700">
              {error}
            </div>
          )}

          <form onSubmit={handleSubmit} className="space-y-4">
            <div>
              <Label htmlFor="email">Work Email</Label>
              <Input
                id="email"
                type="email"
                required
                value={email}
                onChange={(e) => setEmail(e.target.value)}
                placeholder="you@company.com"
                autoComplete="email"
              />
            </div>

            <div>
              <div className="flex items-center justify-between mb-1.5">
                <Label htmlFor="password" className="mb-0">
                  Password
                </Label>
                <Link
                  href="/forgot-password"
                  className="text-xs font-medium text-indigo-600 hover:underline"
                >
                  Forgot password?
                </Link>
              </div>
              <Input
                id="password"
                type="password"
                required
                value={password}
                onChange={(e) => setPassword(e.target.value)}
                placeholder="••••••••"
                autoComplete="current-password"
              />
            </div>

            <Button type="submit" className="w-full" disabled={submitting || !configured}>
              {submitting ? 'Signing in...' : 'Sign in'}
            </Button>
          </form>

          <div className="relative my-2">
            <div className="absolute inset-0 flex items-center">
              <span className="w-full border-t border-slate-200" />
            </div>
            <div className="relative flex justify-center text-xs uppercase">
              <span className="bg-white px-2 text-slate-400">or</span>
            </div>
          </div>

          <Button
            type="button"
            variant="outline"
            className="w-full"
            disabled={!configured}
            onClick={handleGoogleSignIn}
          >
            Continue with Google
          </Button>
        </CardContent>
      </Card>

      <div className="flex items-center justify-between text-xs text-slate-600">
        <span>
          New to TechSpire?{' '}
          <Link href="/register" className="font-semibold text-indigo-600 hover:underline">
            Create an account
          </Link>
        </span>
        {!configured && (
          <Link href="/dashboard" className="font-medium text-slate-500 hover:text-slate-800">
            Inspect workspace &rarr;
          </Link>
        )}
      </div>
    </AuthShell>
  );
}
