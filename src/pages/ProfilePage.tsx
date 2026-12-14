import { Link } from 'react-router-dom';
import {
  Calendar,
  CheckCircle2,
  Clock,
  Mail,
  Settings,
  ShieldAlert,
  UserCheck,
} from 'lucide-react';
import { buttonClasses } from '../components/ui/Button';
import { Card } from '../components/ui/Card';
import { PageHeader } from '../components/ui/PageHeader';
import { useAuth } from '../hooks/useAuth';
import { DashboardLayout } from '../layouts/DashboardLayout';
import { formatFirestoreDate, getInitials } from '../utils/formatters';

function getProviderLabel(providerIds: string[]): string {
  if (providerIds.includes('google.com')) {
    return 'Google';
  }
  if (providerIds.includes('password')) {
    return 'Email and password';
  }
  return 'Email account';
}

export function ProfilePage() {
  const { user, userProfile, displayName, profileLoading } = useAuth();
  const providerIds = user?.providerData?.map((p) => p.providerId) || [];

  return (
    <DashboardLayout pageTitle="My Profile">
      <div className="space-y-6 max-w-4xl">
        <PageHeader
          title="My Profile"
          description="Your account details and sign-in information."
          actions={
            <Link
              to="/settings"
              className={buttonClasses({ variant: 'primary', size: 'sm' })}
            >
              <Settings className="w-4 h-4 shrink-0" aria-hidden="true" />
              <span>Edit in Settings</span>
            </Link>
          }
        />

        {/* Profile Identity Summary Card */}
        <Card padding="lg">
          {profileLoading ? (
            <div className="flex flex-col sm:flex-row sm:items-center gap-5" aria-label="Loading profile">
              <div className="w-16 h-16 rounded-full bg-slate-200 animate-pulse shrink-0" />
              <div className="space-y-2.5 flex-1">
                <div className="h-6 w-48 rounded bg-slate-200 animate-pulse" />
                <div className="h-4 w-64 rounded bg-slate-100 animate-pulse" />
                <div className="h-5 w-28 rounded bg-slate-100 animate-pulse" />
              </div>
            </div>
          ) : (
            <div className="flex flex-col sm:flex-row sm:items-center justify-between gap-5">
              <div className="flex items-center gap-4 sm:gap-5 min-w-0">
                <div className="w-16 h-16 rounded-full bg-slate-900 text-white text-lg font-semibold flex items-center justify-center shrink-0 ring-4 ring-slate-100">
                  {getInitials(displayName)}
                </div>
                <div className="min-w-0">
                  <h2 className="font-display text-xl font-bold text-slate-900 truncate">
                    {displayName}
                  </h2>
                  <p className="text-sm text-slate-600 flex items-center gap-1.5 mt-1 truncate">
                    <Mail className="w-4 h-4 text-slate-600 shrink-0" aria-hidden="true" />
                    <span className="truncate">{user?.email || 'No email available'}</span>
                  </p>
                </div>
              </div>

              <div className="shrink-0">
                {user?.emailVerified ? (
                  <span className="inline-flex items-center gap-1.5 rounded-lg border border-emerald-200 bg-emerald-50 px-3 py-1.5 text-[13px] font-medium text-emerald-800">
                    <CheckCircle2 className="w-4 h-4 text-emerald-700 shrink-0" aria-hidden="true" />
                    Verified Account
                  </span>
                ) : (
                  <span className="inline-flex items-center gap-1.5 rounded-lg border border-amber-200 bg-amber-50 px-3 py-1.5 text-[13px] font-medium text-amber-900">
                    <ShieldAlert className="w-4 h-4 text-amber-700 shrink-0" aria-hidden="true" />
                    Verification Pending
                  </span>
                )}
              </div>
            </div>
          )}
        </Card>

        {/* Detailed Account Fields */}
        <Card>
          <div className="pb-4 border-b border-slate-100 mb-5">
            <h2 className="font-display text-base font-semibold text-slate-900">
              Account & Session Details
            </h2>
            <p className="text-[13px] text-slate-600 mt-0.5">
              Your sign-in method and recent account activity.
            </p>
          </div>

          {profileLoading ? (
            <div className="grid grid-cols-1 sm:grid-cols-3 gap-4">
              {[1, 2, 3].map((item) => (
                <div key={item} className="p-4 rounded-lg bg-slate-50 border border-slate-200/80 space-y-2">
                  <div className="h-3.5 w-24 rounded bg-slate-200 animate-pulse" />
                  <div className="h-4 w-36 rounded bg-slate-200/70 animate-pulse" />
                </div>
              ))}
            </div>
          ) : (
            <dl className="grid grid-cols-1 sm:grid-cols-3 gap-4 text-sm">
              <div className="p-4 rounded-lg bg-slate-50 border border-slate-200/80">
                <dt className="text-[13px] text-slate-600 flex items-center gap-1.5">
                  <UserCheck className="w-4 h-4 text-slate-600 shrink-0" aria-hidden="true" />
                  <span>Sign-in Method</span>
                </dt>
                <dd className="text-[13px] font-medium text-slate-900 mt-1.5">
                  {getProviderLabel(providerIds)}
                </dd>
              </div>

              <div className="p-4 rounded-lg bg-slate-50 border border-slate-200/80">
                <dt className="text-[13px] text-slate-600 flex items-center gap-1.5">
                  <Calendar className="w-4 h-4 text-slate-600 shrink-0" aria-hidden="true" />
                  <span>Account Created</span>
                </dt>
                <dd className="font-mono tabular-nums text-[13px] text-slate-900 mt-1.5">
                  {formatFirestoreDate(userProfile?.createdAt || user?.metadata?.creationTime)}
                </dd>
              </div>

              <div className="p-4 rounded-lg bg-slate-50 border border-slate-200/80">
                <dt className="text-[13px] text-slate-600 flex items-center gap-1.5">
                  <Clock className="w-4 h-4 text-slate-600 shrink-0" aria-hidden="true" />
                  <span>Last Updated</span>
                </dt>
                <dd className="font-mono tabular-nums text-[13px] text-slate-900 mt-1.5">
                  {formatFirestoreDate(userProfile?.updatedAt || user?.metadata?.lastSignInTime)}
                </dd>
              </div>
            </dl>
          )}
        </Card>
      </div>
    </DashboardLayout>
  );
}
