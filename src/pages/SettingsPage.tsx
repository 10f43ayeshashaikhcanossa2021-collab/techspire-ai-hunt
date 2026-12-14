import React, { useEffect, useState } from 'react';
import { useNavigate } from 'react-router-dom';
import { AlertCircle, CheckCircle2, KeyRound, LogOut, Save } from 'lucide-react';
import { Button } from '../components/ui/Button';
import { Card } from '../components/ui/Card';
import { Input } from '../components/ui/Input';
import { PageHeader } from '../components/ui/PageHeader';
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
    if (!user || savingProfile) return;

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
          ? 'Your profile has been saved.'
          : 'Display name updated. Verify your email to save your full profile.'
      );
    } catch (error) {
      setProfileError(
        error instanceof Error ? error.message : 'Unable to save profile settings.'
      );
    } finally {
      setSavingProfile(false);
    }
  };

  const handleSendPasswordReset = async () => {
    if (!user?.email || sendingReset) return;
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
        <PageHeader
          title="Workspace Settings"
          description="Manage your profile details, password, and active session."
        />

        {/* Account Profile Card */}
        <Card>
          <div className="pb-4 border-b border-slate-100 mb-6">
            <h2 className="font-display text-base font-semibold text-slate-900">
              Account Profile
            </h2>
            <p className="text-[13px] text-slate-600 mt-0.5">
              Update the name displayed across your workspace.
            </p>
          </div>

          {profileError && (
            <div
              role="alert"
              className="mb-5 flex items-start gap-3 rounded-lg border border-red-200 bg-red-50 px-4 py-3 text-sm text-red-800"
            >
              <AlertCircle className="w-4 h-4 text-red-600 mt-0.5 shrink-0" aria-hidden="true" />
              <span>{profileError}</span>
            </div>
          )}

          {profileSuccess && (
            <div
              role="status"
              className="mb-5 flex items-start gap-3 rounded-lg border border-emerald-200 bg-emerald-50 px-4 py-3 text-sm text-emerald-800"
            >
              <CheckCircle2 className="w-4 h-4 text-emerald-600 mt-0.5 shrink-0" aria-hidden="true" />
              <span>{profileSuccess}</span>
            </div>
          )}

          <form onSubmit={handleSaveProfile} className="space-y-5">
            <div className="grid grid-cols-1 sm:grid-cols-2 gap-5">
              <Input
                id="settings-fullname"
                label="Full name"
                type="text"
                required
                maxLength={BLUEPRINT_CONSTRAINTS.FULL_NAME_MAX_LENGTH}
                value={fullNameInput}
                onChange={(e) => setFullNameInput(e.target.value)}
                disabled={savingProfile}
              />

              <Input
                id="settings-email"
                label="Work email"
                type="email"
                value={user?.email || ''}
                readOnly
                disabled
                helperText="Your sign-in email cannot be changed here."
              />
            </div>

            <div className="grid grid-cols-1 sm:grid-cols-2 gap-4 pt-3 border-t border-slate-100 text-[13px]">
              <div>
                <p className="text-slate-600">Account created</p>
                <p className="font-mono tabular-nums text-slate-900 mt-1">
                  {formatFirestoreDate(userProfile?.createdAt)}
                </p>
              </div>
              <div>
                <p className="text-slate-600">Last updated</p>
                <p className="font-mono tabular-nums text-slate-900 mt-1">
                  {formatFirestoreDate(userProfile?.updatedAt)}
                </p>
              </div>
            </div>

            <div className="flex justify-end pt-2">
              <Button
                type="submit"
                variant="primary"
                loading={savingProfile}
                loadingText="Saving..."
              >
                <Save className="w-4 h-4 shrink-0" aria-hidden="true" />
                <span>Save profile</span>
              </Button>
            </div>
          </form>
        </Card>

        {/* Security & Password Card */}
        <Card>
          <div className="flex items-start gap-3 pb-4 border-b border-slate-100 mb-5">
            <div className="w-9 h-9 rounded-lg bg-slate-50 border border-slate-200 flex items-center justify-center text-slate-700 shrink-0">
              <KeyRound className="w-4 h-4" aria-hidden="true" />
            </div>
            <div>
              <h2 className="font-display text-base font-semibold text-slate-900">
                Security & Session
              </h2>
              <p className="text-[13px] text-slate-600 mt-0.5">
                Password reset and sign-out controls.
              </p>
            </div>
          </div>

          {resetError && (
            <div
              role="alert"
              className="mb-4 flex items-start gap-3 rounded-lg border border-red-200 bg-red-50 px-4 py-3 text-sm text-red-800"
            >
              <AlertCircle className="w-4 h-4 text-red-600 mt-0.5 shrink-0" aria-hidden="true" />
              <span>{resetError}</span>
            </div>
          )}

          {resetMessage && (
            <div
              role="status"
              className="mb-4 flex items-start gap-3 rounded-lg border border-emerald-200 bg-emerald-50 px-4 py-3 text-sm text-emerald-800"
            >
              <CheckCircle2 className="w-4 h-4 text-emerald-600 mt-0.5 shrink-0" aria-hidden="true" />
              <span>{resetMessage}</span>
            </div>
          )}

          <div className="flex flex-col sm:flex-row sm:items-center justify-between gap-4">
            <div>
              <p className="text-sm font-medium text-slate-900">Password reset</p>
              <p className="text-[13px] text-slate-600 mt-0.5">
                {isPasswordProvider
                  ? 'Send a password reset link to your email address.'
                  : 'You signed in with Google. Manage your password in your Google account.'}
              </p>
            </div>

            <div className="flex flex-wrap items-center gap-3 shrink-0">
              {isPasswordProvider && (
                <Button
                  variant="secondary"
                  size="sm"
                  onClick={handleSendPasswordReset}
                  loading={sendingReset}
                  loadingText="Sending..."
                >
                  Send reset email
                </Button>
              )}
              <Button
                variant="danger"
                size="sm"
                onClick={handleSignOut}
                loading={signingOut}
                loadingText="Signing out..."
              >
                <LogOut className="w-4 h-4 shrink-0" aria-hidden="true" />
                <span>Sign out</span>
              </Button>
            </div>
          </div>
        </Card>
      </div>
    </DashboardLayout>
  );
}
