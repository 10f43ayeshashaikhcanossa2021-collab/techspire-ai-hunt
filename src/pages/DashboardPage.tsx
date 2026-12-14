import { useState } from 'react';
import { Link } from 'react-router-dom';
import {
  Activity,
  AlertCircle,
  ArrowRight,
  Briefcase,
  CheckCircle2,
  Circle,
  Clock,
  Loader2,
  MailWarning,
  Plus,
  RefreshCw,
  Search,
  TrendingUp,
  UserCheck,
  UserPlus,
  Users,
} from 'lucide-react';
import { ComingSoonModal } from '../components/ComingSoonModal';
import { StatCard } from '../components/StatCard';
import { Button } from '../components/ui/Button';
import { Card } from '../components/ui/Card';
import { EmptyState } from '../components/ui/EmptyState';
import { PageHeader } from '../components/ui/PageHeader';
import { auth } from '../firebase/config';
import { useAuth } from '../hooks/useAuth';
import { DashboardLayout } from '../layouts/DashboardLayout';
import { resendVerificationEmail } from '../services/authService';
import { formatFirestoreDate, getFirstName } from '../utils/formatters';

interface ModalConfig {
  title: string;
  description: string;
  label: string;
}

export interface ActivityRecord {
  id: string;
  title: string;
  description: string;
  timestamp: Date | string;
}

export function DashboardPage() {
  const { user, userProfile, authReady, profileLoading, displayName, refreshUserSession } =
    useAuth();
  const [modalConfig, setModalConfig] = useState<ModalConfig | null>(null);
  const [verificationFeedback, setVerificationFeedback] = useState<{
    type: 'info' | 'warning';
    text: string;
  } | null>(null);
  const [resending, setResending] = useState(false);
  const [refreshingSession, setRefreshingSession] = useState(false);

  // Populated only from real activity records when available
  const [activities] = useState<ActivityRecord[]>([]);
  const isDashboardLoading = !authReady || profileLoading;

  const firstName = getFirstName(displayName);
  const isEmailVerified = Boolean(user?.emailVerified);
  const isProfileComplete = Boolean(userProfile?.createdAt && userProfile?.fullName?.trim());
  const completedStepsCount = (isEmailVerified ? 1 : 0) + (isProfileComplete ? 1 : 0);

  const openComingSoonModal = (config: ModalConfig) => {
    setModalConfig(config);
  };

  const handleResendVerification = async () => {
    if (!user || resending) return;
    setResending(true);
    setVerificationFeedback(null);
    try {
      await resendVerificationEmail(user);
      setVerificationFeedback({
        type: 'info',
        text: 'Verification email sent. Check your inbox and spam folder.',
      });
    } catch {
      setVerificationFeedback({
        type: 'warning',
        text: 'Could not resend verification email right now. Wait a moment and try again.',
      });
    } finally {
      setResending(false);
    }
  };

  const handleRefreshVerification = async () => {
    if (refreshingSession) return;
    setRefreshingSession(true);
    setVerificationFeedback(null);
    try {
      await refreshUserSession();
      if (!auth.currentUser?.emailVerified) {
        setVerificationFeedback({
          type: 'warning',
          text: 'Not verified yet. Check your inbox and spam folder.',
        });
      }
    } finally {
      setRefreshingSession(false);
    }
  };

  return (
    <DashboardLayout pageTitle="Dashboard">
      <div className="space-y-6">
        {/* Email verification notice */}
        {!isDashboardLoading && user && !isEmailVerified && (
          <section
            aria-label="Email verification notice"
            className="bg-amber-50 border border-amber-200 rounded-xl p-4 sm:p-5 flex flex-col sm:flex-row sm:items-center justify-between gap-4"
          >
            <div className="flex items-start gap-3 min-w-0">
              <MailWarning className="w-5 h-5 text-amber-700 mt-0.5 shrink-0" aria-hidden="true" />
              <div className="min-w-0">
                <h2 className="text-sm font-semibold text-amber-950">Verify your email</h2>
                <p className="text-[13px] sm:text-sm text-amber-900 mt-0.5 leading-relaxed">
                  Verify your email to save your profile. Open the link we emailed you, then select Refresh status.
                </p>
                {verificationFeedback && (
                  <p
                    role="status"
                    className="text-[13px] font-medium text-amber-950 mt-2 flex items-center gap-1.5"
                  >
                    {verificationFeedback.type === 'warning' ? (
                      <AlertCircle className="w-4 h-4 text-amber-700 shrink-0" aria-hidden="true" />
                    ) : (
                      <CheckCircle2 className="w-4 h-4 text-amber-700 shrink-0" aria-hidden="true" />
                    )}
                    <span>{verificationFeedback.text}</span>
                  </p>
                )}
              </div>
            </div>

            <div className="flex flex-wrap items-center gap-2.5 shrink-0">
              <Button
                variant="secondary"
                size="sm"
                onClick={handleResendVerification}
                loading={resending}
                loadingText="Sending..."
              >
                Resend verification
              </Button>
              <Button
                variant="primary"
                size="sm"
                onClick={handleRefreshVerification}
                loading={refreshingSession}
                loadingText="Refreshing..."
              >
                <RefreshCw className="w-3.5 h-3.5 shrink-0" aria-hidden="true" />
                <span>Refresh status</span>
              </Button>
            </div>
          </section>
        )}

        {/* Compact Header */}
        {isDashboardLoading ? (
          <div
            className="flex flex-col sm:flex-row sm:items-center justify-between gap-4"
            aria-label="Loading workspace header"
          >
            <div className="space-y-2">
              <div className="h-8 w-56 max-w-full rounded-lg bg-slate-200/80 animate-pulse" />
              <div className="h-4 w-72 max-w-full rounded bg-slate-200/60 animate-pulse" />
            </div>
            <div className="h-11 w-40 rounded-lg bg-slate-200/80 animate-pulse shrink-0" />
          </div>
        ) : (
          <PageHeader
            title={`Welcome back, ${firstName}`}
            description="Overview of your leads and workspace setup."
            actions={
              <Button
                variant="primary"
                onClick={() =>
                  openComingSoonModal({
                    title: 'Create Campaign',
                    label: 'Coming soon',
                    description:
                      'Campaign creation and automated lead outreach will be available here soon.',
                  })
                }
              >
                <Plus className="w-4 h-4 shrink-0" aria-hidden="true" />
                <span>Create Campaign</span>
              </Button>
            }
          />
        )}

        {/* Compact Statistics Cards (2 cols mobile, 4 cols desktop) */}
        <section aria-label="Lead pipeline statistics">
          <div className="grid grid-cols-2 lg:grid-cols-4 gap-3 sm:gap-4">
            <StatCard
              label="Total Leads"
              value={0}
              helperText="All saved leads"
              icon={<Users className="w-4 h-4" aria-hidden="true" />}
              to="/crm"
              loading={isDashboardLoading}
            />
            <StatCard
              label="New Leads"
              value={0}
              helperText="Awaiting review"
              icon={<UserPlus className="w-4 h-4" aria-hidden="true" />}
              to="/crm?filter=new"
              loading={isDashboardLoading}
            />
            <StatCard
              label="Interested Leads"
              value={0}
              helperText="Active replies"
              icon={<TrendingUp className="w-4 h-4" aria-hidden="true" />}
              to="/crm?filter=interested"
              loading={isDashboardLoading}
            />
            <StatCard
              label="Converted Leads"
              value={0}
              helperText="Closed deals"
              icon={<UserCheck className="w-4 h-4" aria-hidden="true" />}
              to="/crm?filter=converted"
              loading={isDashboardLoading}
            />
          </div>
        </section>

        {/* Get started checklist */}
        <Card aria-label="Get started checklist">
          <div className="flex flex-col sm:flex-row sm:items-center justify-between gap-2 pb-4 border-b border-slate-100">
            <div>
              <h2 className="font-display text-base font-semibold text-slate-900">Get started</h2>
              <p className="text-[13px] text-slate-600 mt-0.5">
                Complete your workspace setup before launching outreach.
              </p>
            </div>
            {!isDashboardLoading && (
              <span className="text-[13px] font-medium text-slate-700 font-mono tabular-nums shrink-0">
                {completedStepsCount} of 3 completed
              </span>
            )}
          </div>

          {isDashboardLoading ? (
            <div className="pt-4 space-y-3" aria-label="Loading checklist">
              {[1, 2, 3].map((row) => (
                <div key={row} className="h-12 rounded-lg bg-slate-100 animate-pulse" />
              ))}
            </div>
          ) : (
            <ul className="divide-y divide-slate-100 mt-1">
              <li className="py-3 flex items-center justify-between gap-4 min-h-[44px]">
                <div className="flex items-center gap-3 min-w-0">
                  {isEmailVerified ? (
                    <CheckCircle2 className="w-5 h-5 text-emerald-600 shrink-0" aria-hidden="true" />
                  ) : (
                    <Circle className="w-5 h-5 text-slate-500 shrink-0" aria-hidden="true" />
                  )}
                  <div className="min-w-0">
                    <p
                      className={`text-sm font-medium ${
                        isEmailVerified ? 'text-slate-600 line-through' : 'text-slate-900'
                      }`}
                    >
                      Verify email
                    </p>
                    <p className="text-[13px] text-slate-600">
                      {isEmailVerified
                        ? 'Your email address is verified.'
                        : 'Confirm your email address using the link we sent you.'}
                    </p>
                  </div>
                </div>
                <span className="text-[13px] font-medium text-slate-600 shrink-0">
                  {isEmailVerified ? 'Done' : 'Pending'}
                </span>
              </li>

              <li className="py-3 flex items-center justify-between gap-4 min-h-[44px]">
                <div className="flex items-center gap-3 min-w-0">
                  {isProfileComplete ? (
                    <CheckCircle2 className="w-5 h-5 text-emerald-600 shrink-0" aria-hidden="true" />
                  ) : (
                    <Circle className="w-5 h-5 text-slate-500 shrink-0" aria-hidden="true" />
                  )}
                  <div className="min-w-0">
                    <p
                      className={`text-sm font-medium ${
                        isProfileComplete ? 'text-slate-600 line-through' : 'text-slate-900'
                      }`}
                    >
                      Complete profile
                    </p>
                    <p className="text-[13px] text-slate-600">
                      {isProfileComplete
                        ? 'Your profile name is saved.'
                        : 'Save your full name in workspace settings.'}
                    </p>
                  </div>
                </div>
                <Link
                  to="/settings"
                  className="inline-flex items-center gap-1 min-h-[44px] px-2 text-[13px] font-medium text-indigo-600 hover:text-indigo-700 hover:underline rounded-lg shrink-0 focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-indigo-600 focus-visible:ring-offset-2"
                >
                  <span>{isProfileComplete ? 'Edit' : 'Review'}</span>
                  <ArrowRight className="w-3.5 h-3.5" aria-hidden="true" />
                </Link>
              </li>

              <li className="py-3 flex items-center justify-between gap-4 min-h-[44px]">
                <div className="flex items-center gap-3 min-w-0">
                  <Circle className="w-5 h-5 text-slate-500 shrink-0" aria-hidden="true" />
                  <div className="min-w-0">
                    <p className="text-sm font-medium text-slate-900">Find first leads</p>
                    <p className="text-[13px] text-slate-600">
                      Discover B2B companies and add them to your CRM.
                    </p>
                  </div>
                </div>
                <button
                  type="button"
                  onClick={() =>
                    openComingSoonModal({
                      title: 'Find Leads',
                      label: 'Coming soon',
                      description:
                        'Lead discovery will let you search for B2B prospects by industry and location soon.',
                    })
                  }
                  className="inline-flex items-center min-h-[44px] px-2.5 rounded-lg text-[13px] font-medium text-slate-700 hover:text-slate-900 hover:bg-slate-100 transition-colors cursor-pointer shrink-0 focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-indigo-600 focus-visible:ring-offset-2"
                >
                  <span className="px-2 py-0.5 rounded bg-slate-100 text-slate-700">Soon</span>
                </button>
              </li>
            </ul>
          )}
        </Card>

        {/* Recent Activity + Quick Actions */}
        <section className="grid grid-cols-1 lg:grid-cols-12 gap-6">
          <Card className="lg:col-span-7 flex flex-col">
            <div className="flex items-center justify-between gap-4 pb-4 border-b border-slate-100">
              <div>
                <h2 className="font-display text-base font-semibold text-slate-900">
                  Recent Activity
                </h2>
                <p className="text-[13px] text-slate-600 mt-0.5">
                  Lead discoveries, research updates, and replies
                </p>
              </div>
              {isDashboardLoading && (
                <span className="inline-flex items-center gap-1.5 text-[13px] text-slate-600">
                  <Loader2 className="w-3.5 h-3.5 animate-spin text-indigo-600" aria-hidden="true" />
                  <span>Syncing</span>
                </span>
              )}
            </div>

            {isDashboardLoading ? (
              <div className="py-6 space-y-4" aria-label="Loading recent activity">
                {[1, 2, 3].map((row) => (
                  <div key={row} className="flex items-start gap-3.5">
                    <div className="w-9 h-9 rounded-lg bg-slate-100 animate-pulse shrink-0" />
                    <div className="flex-1 space-y-2 pt-0.5">
                      <div className="h-4 w-44 rounded bg-slate-200/80 animate-pulse" />
                      <div className="h-3.5 w-full max-w-xs rounded bg-slate-100 animate-pulse" />
                    </div>
                  </div>
                ))}
              </div>
            ) : activities.length > 0 ? (
              <ul className="divide-y divide-slate-100 mt-2">
                {activities.map((item) => (
                  <li key={item.id} className="py-3.5 flex items-start justify-between gap-4">
                    <div className="flex items-start gap-3 min-w-0">
                      <div className="w-8 h-8 rounded-lg bg-indigo-50 border border-indigo-100 flex items-center justify-center text-indigo-600 shrink-0 mt-0.5">
                        <Activity className="w-4 h-4" aria-hidden="true" />
                      </div>
                      <div className="min-w-0">
                        <p className="text-sm font-medium text-slate-900 truncate">{item.title}</p>
                        <p className="text-[13px] text-slate-600 mt-0.5">{item.description}</p>
                      </div>
                    </div>
                    <span className="font-mono text-[13px] text-slate-600 whitespace-nowrap shrink-0">
                      {formatFirestoreDate(item.timestamp)}
                    </span>
                  </li>
                ))}
              </ul>
            ) : (
              <div className="flex-1 flex items-center justify-center">
                <EmptyState
                  icon={<Clock className="w-5 h-5" aria-hidden="true" />}
                  accentIcon={<Activity className="w-3 h-3" aria-hidden="true" />}
                  title="No activity yet"
                  description="Your sales activities will appear here once you start discovering and managing leads."
                />
              </div>
            )}
          </Card>

          <Card className="lg:col-span-5">
            <div className="pb-4 border-b border-slate-100">
              <h2 className="font-display text-base font-semibold text-slate-900">
                Quick Actions
              </h2>
              <p className="text-[13px] text-slate-600 mt-0.5">
                Jump directly into your sales workflow
              </p>
            </div>

            <div className="divide-y divide-slate-100 mt-2">
              <button
                type="button"
                onClick={() =>
                  openComingSoonModal({
                    title: 'Find New Leads',
                    label: 'Coming soon',
                    description:
                      'B2B lead search will let you filter prospects by industry, location, and company profile.',
                  })
                }
                className="w-full min-h-[56px] py-3.5 flex items-center justify-between gap-4 text-left hover:bg-slate-50 px-2.5 -mx-2.5 rounded-lg transition-colors cursor-pointer group focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-indigo-600 focus-visible:ring-offset-2"
              >
                <div className="flex items-start gap-3.5 min-w-0">
                  <div className="w-9 h-9 rounded-lg bg-indigo-50 border border-indigo-100 flex items-center justify-center text-indigo-600 shrink-0">
                    <Search className="w-4 h-4" aria-hidden="true" />
                  </div>
                  <div className="min-w-0">
                    <div className="flex items-center gap-2">
                      <p className="text-sm font-semibold text-slate-900">Find New Leads</p>
                      <span className="text-[11px] font-medium px-1.5 py-0.5 rounded bg-slate-100 text-slate-700">
                        Soon
                      </span>
                    </div>
                    <p className="text-[13px] text-slate-600 mt-0.5">
                      Search and qualify B2B prospect companies
                    </p>
                  </div>
                </div>
                <ArrowRight
                  className="w-4 h-4 text-slate-600 group-hover:text-slate-900 shrink-0 transition-colors"
                  aria-hidden="true"
                />
              </button>

              <Link
                to="/crm"
                className="w-full min-h-[56px] py-3.5 flex items-center justify-between gap-4 text-left hover:bg-slate-50 px-2.5 -mx-2.5 rounded-lg transition-colors cursor-pointer group focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-indigo-600 focus-visible:ring-offset-2"
              >
                <div className="flex items-start gap-3.5 min-w-0">
                  <div className="w-9 h-9 rounded-lg bg-slate-100 border border-slate-200 flex items-center justify-center text-slate-700 shrink-0">
                    <Briefcase className="w-4 h-4" aria-hidden="true" />
                  </div>
                  <div className="min-w-0">
                    <p className="text-sm font-semibold text-slate-900">View CRM</p>
                    <p className="text-[13px] text-slate-600 mt-0.5">
                      Track lead stages and follow-up pipeline
                    </p>
                  </div>
                </div>
                <ArrowRight
                  className="w-4 h-4 text-slate-600 group-hover:text-slate-900 shrink-0 transition-colors"
                  aria-hidden="true"
                />
              </Link>
            </div>
          </Card>
        </section>
      </div>

      <ComingSoonModal
        isOpen={modalConfig !== null}
        title={modalConfig?.title || ''}
        description={modalConfig?.description || ''}
        label={modalConfig?.label}
        onClose={() => setModalConfig(null)}
      />
    </DashboardLayout>
  );
}
