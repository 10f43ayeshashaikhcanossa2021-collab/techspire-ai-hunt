import React, { useEffect, useState } from 'react';
import { useNavigate } from 'react-router-dom';
import {
  AlertCircle,
  CheckCircle2,
  Database,
  KeyRound,
  Loader2,
  LogOut,
  Save,
  ShieldCheck,
} from 'lucide-react';
import { firebaseConfigStatus } from '../firebase/config';
import { useAuth } from '../hooks/useAuth';
import { DashboardLayout } from '../layouts/DashboardLayout';
import { logoutUser, sendPasswordReset } from '../services/authService';
import { updateUserProfileName } from '../services/userService';
import { formatFirestoreDate } from '../utils/formatters';
import {
  BLUEPRINT_CONSTRAINTS,
  mapFirebaseAuthError,
  validateFullName,
} from '../utils/validation';

export function SettingsPage() {
  const { user, userProfile, displayName, reloadProfile } = useAuth();
  const navigate = useNavigate();

  const [fullNameInput, setFullNameInput] = useState(displayName);
  const [savingProfile, setSavingProfile] = useState(false);
  const [profileSuccess, setProfileSuccess] = useState<string | null>(null);
  const [profileError, setProfileError] = useState<string | null>(null);

  const [sendingReset, setSendingReset] = useState(false);
  const [resetMessage, setResetMessage] = useState<string | null>(null);
  const [resetError, setResetError] = useState<string | null>(null);

  const [signingOut, setSigningOut] = useState(false);

  useEffect(() => {
    setFullNameInput(displayName);
  }, [displayName]);

  const isPasswordProvider = Boolean(
    user?.providerData?.some((provider) => provider.providerId === 'password')
  );

  const handleSaveProfile = async (event: React.FormEvent<HTMLFormElement>) => {
    event.preventDefault();
    if (!user) return;

    setProfileSuccess(null);
    setProfileError(null);

    const validationError = validateFullName(fullNameInput);
    if (validationError) {
      setProfileError(validationError);
      return;
    }

    setSavingProfile(true);
    try {
      await updateUserProfileName(user, fullNameInput);
      await reloadProfile();
      setProfileSuccess(
        user.emailVerified
          ? 'Profile updated and saved to Firestore.'
          : 'Display name updated on your auth account. Verify your email to sync to Firestore.'
      );
    } catch (error) {
      setProfileError(
        error instanceof Error ? error.message : 'Unable to update profile settings.'
      );
    } finally {
      setSavingProfile(false);
    }
  };

  const handleSendPasswordReset = async () => {
    if (!user?.email) return;
    setResetMessage(null);
    setResetError(null);
    setSendingReset(true);

    try {
      await sendPasswordReset(user.email);
      setResetMessage(`Password reset instructions sent to ${user.email}.`);
    } catch (error) {
      setResetError(mapFirebaseAuthError(error));
    } finally {
      setSendingReset(false);
    }
  };

  const handleSignOut = async () => {
    if (signingOut) return;
    setSigningOut(true);
    try {
      await logoutUser();
      navigate('/login', { replace: true });
    } finally {
      setSigningOut(false);
    }
  };

  return (
    <DashboardLayout pageTitle="Settings">
      <div className="space-y-6 max-w-4xl">
        <div>
          <h1 className="font-display text-2xl font-bold text-slate-900 tracking-tight">
            Workspace Settings
          </h1>
          <p className="text-sm text-slate-600 mt-1">
            Manage your profile record, authentication security, and Firebase connection details.
          </p>
        </div>

        {/* Account Profile Card */}
        <section className="bg-white border border-slate-200 rounded-xl p-6">
          <div className="pb-4 border-b border-slate-100 mb-6">
            <h2 className="font-display text-base font-semibold text-slate-900">
              Account Profile
            </h2>
            <p className="text-xs text-slate-500 mt-0.5">
              Stored securely in your private Firestore user document
            </p>
          </div>

          {profileError && (
            <div
              role="alert"
              className="mb-5 flex items-start gap-3 rounded-lg border border-red-200 bg-red-50 px-4 py-3 text-sm text-red-800"
            >
              <AlertCircle className="w-4 h-4 text-red-600 mt-0.5 shrink-0" />
              <span>{profileError}</span>
            </div>
          )}

          {profileSuccess && (
            <div
              role="status"
              className="mb-5 flex items-start gap-3 rounded-lg border border-emerald-200 bg-emerald-50 px-4 py-3 text-sm text-emerald-800"
            >
              <CheckCircle2 className="w-4 h-4 text-emerald-600 mt-0.5 shrink-0" />
              <span>{profileSuccess}</span>
            </div>
          )}

          <form onSubmit={handleSaveProfile} className="space-y-5">
            <div className="grid grid-cols-1 sm:grid-cols-2 gap-5">
              <div>
                <label
                  htmlFor="settings-fullname"
                  className="block text-sm font-medium text-slate-700 mb-1.5"
                >
                  Full name
                </label>
                <input
                  id="settings-fullname"
                  type="text"
                  required
                  maxLength={BLUEPRINT_CONSTRAINTS.FULL_NAME_MAX_LENGTH}
                  value={fullNameInput}
                  onChange={(e) => setFullNameInput(e.target.value)}
                  disabled={savingProfile}
                  className="w-full rounded-lg border border-slate-300 bg-white px-3.5 py-2.5 text-sm text-slate-900 focus:border-indigo-600 focus:outline-none focus:ring-2 focus:ring-indigo-600/20 disabled:bg-slate-50"
                />
              </div>

              <div>
                <label
                  htmlFor="settings-email"
                  className="block text-sm font-medium text-slate-700 mb-1.5"
                >
                  Work email
                </label>
                <input
                  id="settings-email"
                  type="email"
                  value={user?.email || ''}
                  readOnly
                  disabled
                  className="w-full rounded-lg border border-slate-200 bg-slate-50 px-3.5 py-2.5 text-sm text-slate-500 cursor-not-allowed"
                />
              </div>
            </div>

            <div className="grid grid-cols-1 sm:grid-cols-3 gap-4 pt-2 border-t border-slate-100 text-xs">
              <div>
                <p className="text-slate-500">User ID</p>
                <p className="font-mono text-slate-800 mt-1 truncate">{user?.uid || '—'}</p>
              </div>
              <div>
                <p className="text-slate-500">Created at</p>
                <p className="font-mono tabular-nums text-slate-800 mt-1">
                  {formatFirestoreDate(userProfile?.createdAt)}
                </p>
              </div>
              <div>
                <p className="text-slate-500">Last updated</p>
                <p className="font-mono tabular-nums text-slate-800 mt-1">
                  {formatFirestoreDate(userProfile?.updatedAt)}
                </p>
              </div>
            </div>

            <div className="flex justify-end pt-2">
              <button
                type="submit"
                disabled={savingProfile}
                className="inline-flex items-center gap-2 rounded-lg bg-slate-900 px-4 py-2.5 text-sm font-medium text-white hover:bg-slate-800 transition-colors whitespace-nowrap shrink-0 cursor-pointer disabled:opacity-60"
              >
                {savingProfile ? (
                  <>
                    <Loader2 className="w-4 h-4 animate-spin" />
                    Saving...
                  </>
                ) : (
                  <>
                    <Save className="w-4 h-4" />
                    Save profile
                  </>
                )}
              </button>
            </div>
          </form>
        </section>

        {/* Security & Password Card */}
        <section className="bg-white border border-slate-200 rounded-xl p-6">
          <div className="flex items-start gap-3 pb-4 border-b border-slate-100 mb-5">
            <div className="w-9 h-9 rounded-lg bg-slate-50 border border-slate-200 flex items-center justify-center text-slate-700 shrink-0">
              <KeyRound className="w-4 h-4" />
            </div>
            <div>
              <h2 className="font-display text-base font-semibold text-slate-900">
                Security & Session
              </h2>
              <p className="text-xs text-slate-500 mt-0.5">
                Password management and active session controls
              </p>
            </div>
          </div>

          {resetError && (
            <div
              role="alert"
              className="mb-4 flex items-start gap-3 rounded-lg border border-red-200 bg-red-50 px-4 py-3 text-sm text-red-800"
            >
              <AlertCircle className="w-4 h-4 text-red-600 mt-0.5 shrink-0" />
              <span>{resetError}</span>
            </div>
          )}

          {resetMessage && (
            <div
              role="status"
              className="mb-4 flex items-start gap-3 rounded-lg border border-emerald-200 bg-emerald-50 px-4 py-3 text-sm text-emerald-800"
            >
              <CheckCircle2 className="w-4 h-4 text-emerald-600 mt-0.5 shrink-0" />
              <span>{resetMessage}</span>
            </div>
          )}

          <div className="flex flex-col sm:flex-row sm:items-center justify-between gap-4">
            <div>
              <p className="text-sm font-medium text-slate-900">Password reset</p>
              <p className="text-xs text-slate-500 mt-0.5">
                {isPasswordProvider
                  ? 'Send a secure password reset email to your registered address.'
                  : 'You are signed in via Google authentication. Manage your password through your Google account.'}
              </p>
            </div>

            <div className="flex items-center gap-3 shrink-0">
              {isPasswordProvider && (
                <button
                  type="button"
                  onClick={handleSendPasswordReset}
                  disabled={sendingReset}
                  className="inline-flex items-center gap-2 rounded-lg border border-slate-300 bg-white px-4 py-2 text-xs font-medium text-slate-700 hover:bg-slate-50 transition-colors whitespace-nowrap shrink-0 cursor-pointer disabled:opacity-60"
                >
                  {sendingReset ? 'Sending...' : 'Send reset email'}
                </button>
              )}
              <button
                type="button"
                onClick={handleSignOut}
                disabled={signingOut}
                className="inline-flex items-center gap-2 rounded-lg border border-red-200 bg-red-50 px-4 py-2 text-xs font-medium text-red-700 hover:bg-red-100 transition-colors whitespace-nowrap shrink-0 cursor-pointer disabled:opacity-60 disabled:cursor-not-allowed"
              >
                {signingOut ? (
                  <Loader2 className="w-3.5 h-3.5 animate-spin" />
                ) : (
                  <LogOut className="w-3.5 h-3.5" />
                )}
                {signingOut ? 'Signing out...' : 'Sign out'}
              </button>
            </div>
          </div>
        </section>

        {/* Firebase Configuration Status */}
        <section className="bg-white border border-slate-200 rounded-xl p-6">
          <div className="flex items-start gap-3 pb-4 border-b border-slate-100 mb-5">
            <div className="w-9 h-9 rounded-lg bg-slate-50 border border-slate-200 flex items-center justify-center text-slate-700 shrink-0">
              <Database className="w-4 h-4" />
            </div>
            <div>
              <h2 className="font-display text-base font-semibold text-slate-900">
                Firebase Integration Status
              </h2>
              <p className="text-xs text-slate-500 mt-0.5">
                Active client configuration and Firestore security boundaries
              </p>
            </div>
          </div>

          <dl className="grid grid-cols-1 sm:grid-cols-2 gap-4 text-sm">
            <div className="p-3.5 rounded-lg bg-slate-50 border border-slate-200/80">
              <dt className="text-xs text-slate-500">Project ID</dt>
              <dd className="font-mono text-xs text-slate-900 mt-1">
                {firebaseConfigStatus.projectId || 'Not configured'}
              </dd>
            </div>
            <div className="p-3.5 rounded-lg bg-slate-50 border border-slate-200/80">
              <dt className="text-xs text-slate-500">Firestore Database</dt>
              <dd className="font-mono text-xs text-slate-900 mt-1 truncate">
                {firebaseConfigStatus.firestoreDatabaseId}
              </dd>
            </div>
            <div className="p-3.5 rounded-lg bg-slate-50 border border-slate-200/80">
              <dt className="text-xs text-slate-500">Configuration Source</dt>
              <dd className="text-xs font-medium text-slate-900 mt-1">
                {firebaseConfigStatus.source}
              </dd>
            </div>
            <div className="p-3.5 rounded-lg bg-slate-50 border border-slate-200/80">
              <dt className="text-xs text-slate-500">Email Verification</dt>
              <dd className="text-xs font-medium text-slate-900 mt-1 flex items-center gap-1.5">
                <ShieldCheck className="w-3.5 h-3.5 text-indigo-600 shrink-0" />
                <span>{user?.emailVerified ? 'Verified' : 'Pending verification'}</span>
              </dd>
            </div>
          </dl>
        </section>
      </div>
    </DashboardLayout>
  );
}
