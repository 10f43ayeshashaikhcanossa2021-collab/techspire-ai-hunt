'use client';

import React, { useState } from 'react';
import Link from 'next/link';
import { useRouter } from 'next/navigation';
import {
  createUserWithEmailAndPassword,
  sendEmailVerification,
  signInWithPopup,
  updateProfile,
} from 'firebase/auth';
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

function formatRegisterError(err: unknown): string {
  const code =
    typeof err === 'object' && err !== null && 'code' in err
      ? String((err as { code: unknown }).code)
      : '';
  if (code === 'auth/operation-not-allowed') {
    return 'Email/Password registration is not enabled in Firebase Console (Authentication → Sign-in method). Use "Continue with Google" below or enable Email/Password in Firebase Console.';
  }
  if (code === 'auth/email-already-in-use') {
    return 'An account with this email already exists.';
  }
  if (code === 'auth/popup-closed-by-user') {
    return 'Google sign-in popup was closed before completing.';
  }
  if (code === 'auth/popup-blocked') {
    return 'Google sign-in popup was blocked by your browser. Allow popups for this site and try again.';
  }
  return err instanceof Error ? err.message : 'Registration failed.';
}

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
  const configured = isFirebaseClientConfigured();

  const handleSubmit = async (e: React.FormEvent) => {
    e.preventDefault();
    setError('');

    const auth = getFirebaseAuth();
    if (!auth) {
      setError('Firebase is not configured.');
      return;
    }

    if (password.length < 8) {
      setError('Password must be at least 8 characters long.');
      return;
    }

    setSubmitting(true);
    try {
      const cred = await createUserWithEmailAndPassword(auth, email.trim(), password);
      if (displayName.trim()) {
        await updateProfile(cred.user, { displayName: displayName.trim() });
      }
      if (cred.user.emailVerified) {
        await Promise.race([
          ensureUserWorkspace(cred.user, {
            displayName: displayName.trim(),
            organisationName: organisationName.trim() || `${displayName.trim()} Workspace`,
          }).catch(() => null),
          new Promise((resolve) => setTimeout(resolve, 2500)),
        ]);
        toast({
          title: 'Workspace created',
          description: 'Your organisation and profile are ready.',
          variant: 'success',
        });
        router.push('/dashboard');
      } else {
        if (typeof window !== 'undefined' && organisationName.trim()) {
          try {
            window.localStorage.setItem(
              `techspire_pending_org_name:${cred.user.uid}`,
              organisationName.trim()
            );
          } catch {
            // ignore storage errors
          }
        }
        await sendEmailVerification(cred.user);
        setConfirmationSent(true);
      }
    } catch (err) {
      setError(formatRegisterError(err));
    } finally {
      setSubmitting(false);
    }
  };

  const handleGoogleSignUp = async () => {
    const auth = getFirebaseAuth();
    if (!auth) return;
    setError('');
    setSubmitting(true);
    try {
      const cred = await signInWithPopup(auth, googleProvider);
      await Promise.race([
        ensureUserWorkspace(cred.user, {
          displayName: displayName.trim() || undefined,
          organisationName: organisationName.trim() || undefined,
        }).catch(() => null),
        new Promise((resolve) => setTimeout(resolve, 2500)),
      ]);
      toast({
        title: 'Workspace ready',
        description: 'Signed in with Google.',
        variant: 'success',
      });
      router.push('/dashboard');
      router.refresh();
    } catch (err) {
      setError(formatRegisterError(err));
    } finally {
      setSubmitting(false);
    }
  };

  return (
    <AuthShell
      title="Create your workspace"
      subtitle="Set up your TechSpire organisation with isolated lead and CRM storage."
    >
      {!configured && <FirebaseNotice compact />}

      <Card>
        <CardContent className="p-6 space-y-4">
          {confirmationSent ? (
            <div className="space-y-3 text-sm text-slate-700">
              <p className="font-semibold text-emerald-700">
                Verification email sent to {email}
              </p>
              <p className="text-xs text-slate-600 leading-relaxed">
                Click the confirmation link in your inbox to verify your email address, then
                continue to your organisation workspace.
              </p>
              <div className="flex flex-col gap-2 pt-1">
                <Button onClick={() => router.push('/dashboard')} className="w-full">
                  Continue to Dashboard
                </Button>
                <Link href="/login">
                  <Button variant="outline" className="w-full">
                    Return to Sign in
                  </Button>
                </Link>
              </div>
            </div>
          ) : (
            <div className="space-y-4">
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
                onClick={handleGoogleSignUp}
              >
                Continue with Google
              </Button>

              <div className="relative my-2">
                <div className="absolute inset-0 flex items-center">
                  <span className="w-full border-t border-slate-200" />
                </div>
                <div className="relative flex justify-center text-xs uppercase">
                  <span className="bg-white px-2 text-slate-400">or register with email</span>
                </div>
              </div>

              <form onSubmit={handleSubmit} className="space-y-4">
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
            </div>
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
