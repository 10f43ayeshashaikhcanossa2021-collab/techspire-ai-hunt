'use client';

import React, { useEffect, useState } from 'react';
import { useRouter } from 'next/navigation';
import { MailCheck } from 'lucide-react';
import { Sidebar } from '@/components/layout/Sidebar';
import { TopBar } from '@/components/layout/TopBar';
import { Button } from '@/components/ui/button';
import { Card, CardContent } from '@/components/ui/card';
import { FirebaseErrorBoundary } from '@/components/ui/FirebaseErrorBoundary';
import { FirebaseNotice } from '@/components/ui/firebase-notice';
import { useAuth } from '@/hooks/useAuth';
import { useToast } from '@/hooks/useToast';

export function DashboardShell({ children }: { children: React.ReactNode }) {
  const [sidebarOpen, setSidebarOpen] = useState(false);
  const [sendingVerify, setSendingVerify] = useState(false);
  const {
    user,
    loading,
    firebaseConfigured,
    refreshProfile,
    resendVerificationEmail,
  } = useAuth();
  const router = useRouter();
  const { toast } = useToast();

  useEffect(() => {
    if (!loading && firebaseConfigured && !user) {
      router.replace('/login');
    }
  }, [loading, firebaseConfigured, user, router]);

  const handleResend = async () => {
    setSendingVerify(true);
    try {
      await resendVerificationEmail();
      toast({
        title: 'Verification email sent',
        description: 'Check your inbox and click the verification link.',
        variant: 'success',
      });
    } catch (err) {
      toast({
        title: 'Could not send email',
        description: err instanceof Error ? err.message : 'Please try again.',
        variant: 'error',
      });
    } finally {
      setSendingVerify(false);
    }
  };

  return (
    <div className="min-h-dvh flex bg-slate-50">
      <Sidebar open={sidebarOpen} onClose={() => setSidebarOpen(false)} />

      <div className="flex-1 min-w-0 flex flex-col">
        <TopBar onMenuOpen={() => setSidebarOpen(true)} />
        <main className="flex-1 px-4 sm:px-6 lg:px-8 py-6 max-w-7xl w-full mx-auto space-y-6">
          {!firebaseConfigured && <FirebaseNotice />}
          {firebaseConfigured && (loading || !user) ? (
            <div className="py-16 text-center text-sm text-slate-500">
              Verifying workspace session...
            </div>
          ) : (
            <>
              {user && !user.emailVerified && (
                <Card className="border-amber-200 bg-amber-50/70">
                  <CardContent className="p-4 flex flex-col sm:flex-row sm:items-center sm:justify-between gap-3">
                    <div className="flex items-start gap-2.5">
                      <MailCheck className="w-5 h-5 text-amber-700 shrink-0 mt-0.5" />
                      <div className="text-xs text-amber-900">
                        <p className="font-semibold">Email verification required</p>
                        <p className="mt-0.5 text-amber-800">
                          Verify your email address ({user.email}) before creating campaigns or saving leads.
                        </p>
                      </div>
                    </div>
                    <div className="flex items-center gap-2 shrink-0">
                      <Button
                        size="sm"
                        variant="outline"
                        disabled={sendingVerify}
                        onClick={handleResend}
                      >
                        {sendingVerify ? 'Sending...' : 'Resend email'}
                      </Button>
                      <Button size="sm" onClick={() => void refreshProfile()}>
                        I&apos;ve verified
                      </Button>
                    </div>
                  </CardContent>
                </Card>
              )}
              <FirebaseErrorBoundary>{children}</FirebaseErrorBoundary>
            </>
          )}
        </main>
      </div>
    </div>
  );
}
