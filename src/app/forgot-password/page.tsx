'use client';

import React, { useState } from 'react';
import Link from 'next/link';
import { AuthShell } from '@/components/layout/AuthShell';
import { Button } from '@/components/ui/button';
import { Card, CardContent } from '@/components/ui/card';
import { Input } from '@/components/ui/input';
import { Label } from '@/components/ui/label';
import { createClient, isSupabaseClientConfigured } from '@/lib/supabase/client';

export default function ForgotPasswordPage() {
  const [email, setEmail] = useState('');
  const [sent, setSent] = useState(false);
  const [error, setError] = useState('');
  const [submitting, setSubmitting] = useState(false);
  const configured = isSupabaseClientConfigured();

  const handleSubmit = async (e: React.FormEvent) => {
    e.preventDefault();
    setError('');
    const supabase = createClient();
    if (!supabase) return;

    setSubmitting(true);
    try {
      const { error: resetErr } = await supabase.auth.resetPasswordForEmail(
        email.trim(),
        {
          redirectTo: `${window.location.origin}/reset-password`,
        }
      );
      if (resetErr) {
        setError(resetErr.message);
        return;
      }
      setSent(true);
    } finally {
      setSubmitting(false);
    }
  };

  return (
    <AuthShell
      title="Reset your password"
      subtitle="We will send a secure password recovery link to your email."
    >
      <Card>
        <CardContent className="p-6">
          {sent ? (
            <div className="space-y-3 text-sm text-slate-700">
              <p className="font-semibold text-emerald-700">Recovery link sent</p>
              <p className="text-xs text-slate-600">
                If an account exists for {email}, check your inbox to reset your password.
              </p>
              <Link href="/login">
                <Button variant="outline" className="w-full mt-2">
                  Back to Sign in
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
              <Button type="submit" className="w-full" disabled={submitting || !configured}>
                {submitting ? 'Sending link...' : 'Send recovery link'}
              </Button>
            </form>
          )}
        </CardContent>
      </Card>

      <p className="text-xs text-slate-600">
        Remembered your password?{' '}
        <Link href="/login" className="font-semibold text-indigo-600 hover:underline">
          Sign in
        </Link>
      </p>
    </AuthShell>
  );
}
