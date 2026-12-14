import { useState } from 'react';
import {
  Activity,
  ArrowRight,
  Briefcase,
  CheckCircle2,
  Clock,
  Loader2,
  MailWarning,
  Megaphone,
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
import { useAuth } from '../hooks/useAuth';
import { DashboardLayout } from '../layouts/DashboardLayout';
import { resendVerificationEmail } from '../services/authService';
import { formatFirestoreDate, getFirstName } from '../utils/formatters';

interface ModalConfig {
  title: string;
  description: string;
  phaseLabel: string;
}

export interface ActivityRecord {
  id: string;
  title: string;
  description: string;
  timestamp: Date | string;
}

export function DashboardPage() {
  const { user, authReady, profileLoading, displayName, refreshUserSession } = useAuth();
  const [modalConfig, setModalConfig] = useState<ModalConfig | null>(null);
  const [verificationFeedback, setVerificationFeedback] = useState<string | null>(null);
  const [resending, setResending] = useState(false);
  const [refreshingSession, setRefreshingSession] = useState(false);

  // Phase 1: no synthetic or fake activity records; populated only from real data sources
  const [activities] = useState<ActivityRecord[]>([]);
  const isDashboardLoading = !authReady || profileLoading;

  const firstName = getFirstName(displayName);

  const openPhaseModal = (config: ModalConfig) => {
    setModalConfig(config);
  };

  const handleResendVerification = async () => {
    if (!user || resending) return;
    setResending(true);
    setVerificationFeedback(null);
    try {
      await resendVerificationEmail(user);
      setVerificationFeedback('Verification email sent. Check your inbox and click the confirmation link.');
    } catch {
      setVerificationFeedback('Could not resend verification email right now. Please wait a moment and try again.');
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
    } finally {
      setRefreshingSession(false);
    }
  };

  return (
    <DashboardLayout pageTitle="Dashboard">
      <div className="space-y-8">
        {/* Email verification notice when signed up with unverified email/password */}
        {!isDashboardLoading && user && !user.emailVerified && (
          <section
            aria-label="Email verification notice"
            className="bg-amber-50 border border-amber-200 rounded-xl p-5 flex flex-col sm:flex-row sm:items-center justify-between gap-4"
          >
            <div className="flex items-start gap-3">
              <MailWarning className="w-5 h-5 text-amber-700 mt-0.5 shrink-0" />
              <div>
                <h2 className="text-sm font-semibold text-amber-950">
                  Verify your work email to enable cloud profile syncing
                </h2>
                <p className="text-sm text-amber-800 mt-1">
                  Your account is active, and Firestore security rules require a verified email before saving profile records.
                </p>
                {verificationFeedback && (
                  <p className="text-xs font-medium text-amber-900 mt-2 flex items-center gap-1.5">
                    <CheckCircle2 className="w-3.5 h-3.5 shrink-0" />
                    <span>{verificationFeedback}</span>
                  </p>
                )}
              </div>
            </div>

            <div className="flex items-center gap-2.5 shrink-0">
              <button
                type="button"
                onClick={handleResendVerification}
                disabled={resending}
                className="px-3.5 py-2 text-xs font-medium text-amber-950 bg-white border border-amber-300 rounded-lg hover:bg-amber-100/70 transition-colors whitespace-nowrap shrink-0 cursor-pointer disabled:opacity-60"
              >
                {resending ? 'Sending...' : 'Resend verification'}
              </button>
              <button
                type="button"
                onClick={handleRefreshVerification}
                disabled={refreshingSession}
                className="inline-flex items-center gap-1.5 px-3.5 py-2 text-xs font-medium text-white bg-slate-900 rounded-lg hover:bg-slate-800 transition-colors whitespace-nowrap shrink-0 cursor-pointer disabled:opacity-60"
              >
                <RefreshCw className={`w-3.5 h-3.5 ${refreshingSession ? 'animate-spin' : ''}`} />
                <span>Refresh status</span>
              </button>
            </div>
          </section>
        )}

        {/* Welcome Section */}
        <section className="bg-white border border-slate-200 rounded-xl p-6 sm:p-8 flex flex-col md:flex-row md:items-center justify-between gap-6">
          <div className="max-w-2xl">
            <p className="text-xs font-medium text-indigo-600 mb-2">
              TechSpire AI Sales Hunter · Workspace Overview
            </p>
            {isDashboardLoading ? (
              <div className="space-y-3" aria-label="Loading workspace overview">
                <div className="h-8 sm:h-9 w-64 max-w-full rounded-lg bg-slate-200/80 animate-pulse" />
                <div className="space-y-2 pt-1">
                  <div className="h-4 w-full max-w-xl rounded bg-slate-100 animate-pulse" />
                  <div className="h-4 w-4/5 max-w-md rounded bg-slate-100 animate-pulse" />
                </div>
              </div>
            ) : (
              <>
                <h1 className="font-display text-2xl sm:text-3xl font-bold text-slate-900 tracking-tight [text-wrap:balance]">
                  Welcome back, {firstName}
                </h1>
                <p className="text-sm sm:text-base text-slate-600 mt-2 leading-relaxed">
                  Your B2B lead discovery and sales intelligence workspace is ready. Launch targeted prospecting campaigns, analyze business websites, and manage qualified pipeline opportunities from one centralized console.
                </p>
              </>
            )}
          </div>

          <div className="shrink-0">
            <button
              type="button"
              onClick={() =>
                openPhaseModal({
                  title: 'Create Campaign',
                  phaseLabel: 'Coming in Phase 2',
                  description:
                    'Campaign creation and automated B2B prospect discovery workflows are scheduled for Phase 2. Phase 1 establishes your authenticated workspace and user profile foundation.',
                })
              }
              className="inline-flex items-center justify-center gap-2 rounded-lg bg-indigo-600 px-5 py-3 text-sm font-medium text-white hover:bg-indigo-700 focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-indigo-600 focus-visible:ring-offset-2 transition-colors whitespace-nowrap shrink-0 cursor-pointer"
            >
              <Plus className="w-4 h-4" />
              Create Campaign
            </button>
          </div>
        </section>

        {/* Statistics Cards */}
        <section aria-label="Lead pipeline statistics">
          <div className="grid grid-cols-1 sm:grid-cols-2 xl:grid-cols-4 gap-4 sm:gap-5">
            <StatCard
              label="Total Leads"
              value={0}
              helperText="Discovered B2B accounts in workspace"
              icon={<Users className="w-4 h-4" />}
              to="/crm"
              loading={isDashboardLoading}
            />
            <StatCard
              label="New Leads"
              value={0}
              helperText="Awaiting initial website research"
              icon={<UserPlus className="w-4 h-4" />}
              to="/crm?filter=new"
              loading={isDashboardLoading}
            />
            <StatCard
              label="Interested Leads"
              value={0}
              helperText="Positive responses and active threads"
              icon={<TrendingUp className="w-4 h-4" />}
              to="/crm?filter=interested"
              loading={isDashboardLoading}
            />
            <StatCard
              label="Converted Leads"
              value={0}
              helperText="Closed opportunities in CRM"
              icon={<UserCheck className="w-4 h-4" />}
              to="/crm?filter=converted"
              loading={isDashboardLoading}
            />
          </div>
        </section>

        {/* Recent Activity + Quick Actions */}
        <section className="grid grid-cols-1 lg:grid-cols-12 gap-6">
          {/* Recent Activity */}
          <div className="lg:col-span-7 bg-white border border-slate-200 rounded-xl p-6 flex flex-col">
            <div className="flex items-center justify-between gap-4 pb-4 border-b border-slate-100">
              <div>
                <h2 className="font-display text-base font-semibold text-slate-900">
                  Recent Activity
                </h2>
                <p className="text-xs text-slate-500 mt-0.5">
                  Account discoveries, AI analyses, and pipeline updates
                </p>
              </div>
              {isDashboardLoading && (
                <span className="inline-flex items-center gap-1.5 text-xs text-slate-500">
                  <Loader2 className="w-3.5 h-3.5 animate-spin text-indigo-600" />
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
                      <div className="h-3 w-full max-w-xs rounded bg-slate-100 animate-pulse" />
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
                        <Activity className="w-4 h-4" />
                      </div>
                      <div className="min-w-0">
                        <p className="text-sm font-medium text-slate-900 truncate">{item.title}</p>
                        <p className="text-xs text-slate-500 mt-0.5">{item.description}</p>
                      </div>
                    </div>
                    <span className="font-mono text-xs text-slate-400 whitespace-nowrap shrink-0">
                      {formatFirestoreDate(item.timestamp)}
                    </span>
                  </li>
                ))}
              </ul>
            ) : (
              <div className="flex-1 flex flex-col items-center justify-center text-center py-12 px-4">
                <div className="relative mb-5">
                  <div className="w-16 h-16 rounded-2xl bg-slate-50 border border-dashed border-slate-300 flex items-center justify-center">
                    <div className="w-10 h-10 rounded-xl bg-white border border-slate-200 shadow-xs flex items-center justify-center text-slate-500">
                      <Clock className="w-5 h-5" />
                    </div>
                  </div>
                  <div
                    className="absolute -top-1.5 -right-1.5 w-6 h-6 rounded-full bg-indigo-50 border border-indigo-200 flex items-center justify-center text-indigo-600"
                    aria-hidden="true"
                  >
                    <Activity className="w-3 h-3" />
                  </div>
                </div>
                <h3 className="text-sm font-semibold text-slate-900">
                  No activity yet
                </h3>
                <p className="text-sm text-slate-500 max-w-sm mt-1.5 leading-relaxed">
                  Your sales activities will appear here once you start discovering and managing leads.
                </p>
              </div>
            )}
          </div>

          {/* Quick Actions */}
          <div className="lg:col-span-5 bg-white border border-slate-200 rounded-xl p-6">
            <div className="pb-4 border-b border-slate-100">
              <h2 className="font-display text-base font-semibold text-slate-900">
                Quick Actions
              </h2>
              <p className="text-xs text-slate-500 mt-0.5">
                Core prospecting workflows across upcoming phases
              </p>
            </div>

            <div className="divide-y divide-slate-100 mt-2">
              <button
                type="button"
                onClick={() =>
                  openPhaseModal({
                    title: 'Find New Leads',
                    phaseLabel: 'Coming in Phase 2',
                    description:
                      'B2B lead search and business directory discovery will be introduced in Phase 2, letting you filter prospects by industry, location, and company profile.',
                  })
                }
                className="w-full py-4 flex items-center justify-between gap-4 text-left hover:bg-slate-50/80 px-2 -mx-2 rounded-lg transition-colors cursor-pointer group"
              >
                <div className="flex items-start gap-3.5 min-w-0">
                  <div className="w-9 h-9 rounded-lg bg-indigo-50 border border-indigo-100 flex items-center justify-center text-indigo-600 shrink-0">
                    <Search className="w-4 h-4" />
                  </div>
                  <div className="min-w-0">
                    <p className="text-sm font-semibold text-slate-900">Find New Leads</p>
                    <p className="text-xs text-slate-500 mt-0.5">
                      Search and qualify B2B prospect companies
                    </p>
                  </div>
                </div>
                <ArrowRight className="w-4 h-4 text-slate-400 group-hover:text-slate-700 shrink-0 transition-colors" />
              </button>

              <button
                type="button"
                onClick={() =>
                  openPhaseModal({
                    title: 'Create Campaign',
                    phaseLabel: 'Coming in Phase 2',
                    description:
                      'Structured outreach campaigns will connect discovered leads with Gemini-powered website research and tailored sales pitches in upcoming phases.',
                  })
                }
                className="w-full py-4 flex items-center justify-between gap-4 text-left hover:bg-slate-50/80 px-2 -mx-2 rounded-lg transition-colors cursor-pointer group"
              >
                <div className="flex items-start gap-3.5 min-w-0">
                  <div className="w-9 h-9 rounded-lg bg-slate-100 border border-slate-200 flex items-center justify-center text-slate-700 shrink-0">
                    <Megaphone className="w-4 h-4" />
                  </div>
                  <div className="min-w-0">
                    <p className="text-sm font-semibold text-slate-900">Create Campaign</p>
                    <p className="text-xs text-slate-500 mt-0.5">
                      Define target criteria and outreach sequence
                    </p>
                  </div>
                </div>
                <ArrowRight className="w-4 h-4 text-slate-400 group-hover:text-slate-700 shrink-0 transition-colors" />
              </button>

              <button
                type="button"
                onClick={() =>
                  openPhaseModal({
                    title: 'View CRM',
                    phaseLabel: 'Coming in Phase 2',
                    description:
                      'The interactive CRM pipeline will let you manage lead stages, review AI website intelligence notes, and track conversions.',
                  })
                }
                className="w-full py-4 flex items-center justify-between gap-4 text-left hover:bg-slate-50/80 px-2 -mx-2 rounded-lg transition-colors cursor-pointer group"
              >
                <div className="flex items-start gap-3.5 min-w-0">
                  <div className="w-9 h-9 rounded-lg bg-slate-100 border border-slate-200 flex items-center justify-center text-slate-700 shrink-0">
                    <Briefcase className="w-4 h-4" />
                  </div>
                  <div className="min-w-0">
                    <p className="text-sm font-semibold text-slate-900">View CRM</p>
                    <p className="text-xs text-slate-500 mt-0.5">
                      Track deal stages and follow-up pipeline
                    </p>
                  </div>
                </div>
                <ArrowRight className="w-4 h-4 text-slate-400 group-hover:text-slate-700 shrink-0 transition-colors" />
              </button>
            </div>
          </div>
        </section>
      </div>

      <ComingSoonModal
        isOpen={modalConfig !== null}
        title={modalConfig?.title || ''}
        description={modalConfig?.description || ''}
        phaseLabel={modalConfig?.phaseLabel}
        onClose={() => setModalConfig(null)}
      />
    </DashboardLayout>
  );
}
