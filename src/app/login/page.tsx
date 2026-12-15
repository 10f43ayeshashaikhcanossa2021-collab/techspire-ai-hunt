'use client';

import React, { useState } from 'react';
import Link from 'next/link';
import { useRouter } from 'next/navigation';
import { signInWithEmailAndPassword, signInWithPopup } from 'firebase/auth';
import { AuthShell } from '@/components/layout/AuthShell';
import { Button } from '@/components/ui/button';
import { Card, CardContent } from '@/components/ui/card';
import { Input } from '@/components/ui/input';
import { Label } from '@/components/ui/label';
import { FirebaseNotice } from '@/components/ui/firebase-notice';
import {
  ensureUserWorkspace,
  getFirebaseAuth,
  googleProvider,
  isFirebaseClientConfigured,
} from '@/lib/firebase/client';
import { useToast } from '@/hooks/useToast';

function formatFirebaseAuthError(err: unknown): string {
  const code =
    typeof err === 'object' && err !== null && 'code' in err
      ? String((err as { code: unknown }).code)
      : '';
  if (code === 'auth/operation-not-allowed') {
    return 'Email/Password sign-in is not enabled yet in Firebase Console (Authentication → Sign-in method). Use "Continue with Google" below or enable Email/Password in Firebase Console.';
  }
  if (code === 'auth/invalid-credential' || code === 'auth/wrong-password' || code === 'auth/user-not-found') {
    return 'Invalid email or password.';
  }
  if (code === 'auth/popup-closed-by-user') {
    return 'Google sign-in popup was closed before completing.';
  }
  if (code === 'auth/popup-blocked') {
    return 'Google sign-in popup was blocked by your browser. Allow popups for this site and try again.';
  }
  return err instanceof Error ? err.message : 'Authentication failed.';
}

export default function LoginPage() {
  const [email, setEmail] = useState('');
  const [password, setPassword] = useState('');
  const [submitting, setSubmitting] = useState(false);
  const [error, setError] = useState('');
  const router = useRouter();
  const { toast } = useToast();
  const configured = isFirebaseClientConfigured();

  const handleSubmit = async (e: React.FormEvent) => {
    e.preventDefault();
    setError('');
    const auth = getFirebaseAuth();
    if (!auth) {
      setError('Firebase is not configured.');
      return;
    }

    setSubmitting(true);
    try {
      const cred = await signInWithEmailAndPassword(auth, email.trim(), password);
      await Promise.race([
        ensureUserWorkspace(cred.user).catch(() => null),
        new Promise((resolve) => setTimeout(resolve, 2500)),
      ]);
      toast({
        title: 'Signed in',
        description: 'Welcome back to TechSpire.',
        variant: 'success',
      });
      router.push('/dashboard');
      router.refresh();
    } catch (err) {
      setError(formatFirebaseAuthError(err));
    } finally {
      setSubmitting(false);
    }
  };

  const handleGoogleSignIn = async () => {
    const auth = getFirebaseAuth();
    if (!auth) return;
    setError('');
    setSubmitting(true);
    try {
      const cred = await signInWithPopup(auth, googleProvider);
      await Promise.race([
        ensureUserWorkspace(cred.user).catch(() => null),
        new Promise((resolve) => setTimeout(resolve, 2500)),
      ]);
      toast({
        title: 'Signed in',
        description: 'Welcome to TechSpire.',
        variant: 'success',
      });
      router.push('/dashboard');
      router.refresh();
    } catch (err) {
      setError(formatFirebaseAuthError(err));
    } finally {
      setSubmitting(false);
    }
  };

  return (
    <AuthShell
      title="Sign in to your workspace"
      subtitle="Access campaigns, website audits, AI research, and CRM pipelines."
    >
      {!configured && <FirebaseNotice compact />}

      <Card>
        <CardContent className="p-6 space-y-4">
          {error && (
            <div className="rounded-lg border border-red-200 bg-red-50 px-3 py-2 text-xs text-red-700">
              {error}
            </div>
          )}

          <Button
            type="button"
            variant="outline"
            className="w-full"
            disabled={!configured || submitting}
            onClick={handleGoogleSignIn}
          >
            Continue with Google
          </Button>

          <div className="relative my-2">
            <div className="absolute inset-0 flex items-center">
              <span className="w-full border-t border-slate-200" />
            </div>
            <div className="relative flex justify-center text-xs uppercase">
              <span className="bg-white px-2 text-slate-400">or sign in with email</span>
            </div>
          </div>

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
