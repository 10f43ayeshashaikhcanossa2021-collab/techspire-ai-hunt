import { Link } from 'react-router-dom';
import {
  ArrowLeft,
  Calendar,
  CheckCircle2,
  Clock,
  Mail,
  Settings,
  ShieldAlert,
  UserCheck,
} from 'lucide-react';
import { useAuth } from '../hooks/useAuth';
import { DashboardLayout } from '../layouts/DashboardLayout';
import { formatFirestoreDate, getInitials } from '../utils/formatters';

function getProviderLabel(providerIds: string[]): string {
  if (providerIds.includes('google.com')) {
    return 'Google Authentication';
  }
  if (providerIds.includes('password')) {
    return 'Email & Password';
  }
  return providerIds[0] || 'Firebase Authentication';
}

export function ProfilePage() {
  const { user, userProfile, displayName, profileLoading } = useAuth();
  const providerIds = user?.providerData?.map((p) => p.providerId) || [];

  return (
    <DashboardLayout pageTitle="My Profile">
      <div className="space-y-6 max-w-4xl">
        <div className="flex flex-col sm:flex-row sm:items-center justify-between gap-4">
          <div>
            <h1 className="font-display text-2xl font-bold text-slate-900 tracking-tight">
              My Profile
            </h1>
            <p className="text-sm text-slate-600 mt-1">
              Authenticated workspace identity and account synchronization details.
            </p>
          </div>

          <div className="flex items-center gap-2.5 shrink-0">
            <Link
              to="/settings"
              className="inline-flex items-center gap-2 rounded-lg bg-slate-900 px-4 py-2 text-xs font-medium text-white hover:bg-slate-800 transition-colors whitespace-nowrap shrink-0"
            >
              <Settings className="w-3.5 h-3.5" />
              Edit in Settings
            </Link>
            <Link
              to="/dashboard"
              className="inline-flex items-center gap-2 rounded-lg border border-slate-200 bg-white px-4 py-2 text-xs font-medium text-slate-700 hover:bg-slate-50 transition-colors whitespace-nowrap shrink-0"
            >
              <ArrowLeft className="w-3.5 h-3.5" />
              Dashboard
            </Link>
          </div>
        </div>

        {/* Profile Identity Summary Card */}
        <section className="bg-white border border-slate-200 rounded-xl p-6 sm:p-8">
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
                    <Mail className="w-3.5 h-3.5 text-slate-400 shrink-0" />
                    <span className="truncate">{user?.email || 'No email available'}</span>
                  </p>
                </div>
              </div>

              <div className="shrink-0">
                {user?.emailVerified ? (
                  <span className="inline-flex items-center gap-1.5 rounded-lg border border-emerald-200 bg-emerald-50 px-3 py-1.5 text-xs font-medium text-emerald-800">
                    <CheckCircle2 className="w-3.5 h-3.5 text-emerald-600 shrink-0" />
                    Verified Account
                  </span>
                ) : (
                  <span className="inline-flex items-center gap-1.5 rounded-lg border border-amber-200 bg-amber-50 px-3 py-1.5 text-xs font-medium text-amber-800">
                    <ShieldAlert className="w-3.5 h-3.5 text-amber-600 shrink-0" />
                    Verification Pending
                  </span>
                )}
              </div>
            </div>
          )}
        </section>

        {/* Detailed Account Fields */}
        <section className="bg-white border border-slate-200 rounded-xl p-6">
          <div className="pb-4 border-b border-slate-100 mb-5">
            <h2 className="font-display text-base font-semibold text-slate-900">
              Account & Session Details
            </h2>
            <p className="text-xs text-slate-500 mt-0.5">
              Live metadata from Firebase Authentication and Firestore
            </p>
          </div>

          {profileLoading ? (
            <div className="grid grid-cols-1 sm:grid-cols-2 gap-4">
              {[1, 2, 3, 4].map((item) => (
                <div key={item} className="p-4 rounded-lg bg-slate-50 border border-slate-200/80 space-y-2">
                  <div className="h-3 w-24 rounded bg-slate-200 animate-pulse" />
                  <div className="h-4 w-44 rounded bg-slate-200/70 animate-pulse" />
                </div>
              ))}
            </div>
          ) : (
            <dl className="grid grid-cols-1 sm:grid-cols-2 gap-4 text-sm">
              <div className="p-4 rounded-lg bg-slate-50 border border-slate-200/80">
                <dt className="text-xs text-slate-500 flex items-center gap-1.5">
                  <UserCheck className="w-3.5 h-3.5 text-slate-400" />
                  <span>Authentication Provider</span>
                </dt>
                <dd className="text-xs font-medium text-slate-900 mt-1.5">
                  {getProviderLabel(providerIds)}
                </dd>
              </div>

              <div className="p-4 rounded-lg bg-slate-50 border border-slate-200/80">
                <dt className="text-xs text-slate-500">Firebase User ID</dt>
                <dd className="font-mono text-xs text-slate-900 mt-1.5 truncate">
                  {user?.uid || '—'}
                </dd>
              </div>

              <div className="p-4 rounded-lg bg-slate-50 border border-slate-200/80">
                <dt className="text-xs text-slate-500 flex items-center gap-1.5">
                  <Calendar className="w-3.5 h-3.5 text-slate-400" />
                  <span>Account Created</span>
                </dt>
                <dd className="font-mono tabular-nums text-xs text-slate-900 mt-1.5">
                  {formatFirestoreDate(userProfile?.createdAt || user?.metadata?.creationTime)}
                </dd>
              </div>

              <div className="p-4 rounded-lg bg-slate-50 border border-slate-200/80">
                <dt className="text-xs text-slate-500 flex items-center gap-1.5">
                  <Clock className="w-3.5 h-3.5 text-slate-400" />
                  <span>Last Sign-in / Profile Sync</span>
                </dt>
                <dd className="font-mono tabular-nums text-xs text-slate-900 mt-1.5">
                  {formatFirestoreDate(userProfile?.updatedAt || user?.metadata?.lastSignInTime)}
                </dd>
              </div>
            </dl>
          )}
        </section>
      </div>
    </DashboardLayout>
  );
}
