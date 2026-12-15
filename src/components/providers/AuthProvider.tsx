'use client';

import React, { createContext, useCallback, useContext, useEffect, useState } from 'react';
import {
  onAuthStateChanged,
  reload,
  sendEmailVerification,
  signOut as firebaseSignOut,
  type User,
} from 'firebase/auth';
import {
  ensureUserWorkspace,
  getFirebaseAuth,
  isFirebaseClientConfigured,
} from '@/lib/firebase/client';
import type { Organisation, Profile } from '@/types/domain';

interface AuthContextValue {
  user: User | null;
  profile: Profile | null;
  organisation: Organisation | null;
  loading: boolean;
  authReady: boolean;
  firebaseConfigured: boolean;
  refreshProfile: () => Promise<void>;
  resendVerificationEmail: () => Promise<void>;
  signOut: () => Promise<void>;
}

const AuthContext = createContext<AuthContextValue | null>(null);

export function AuthProvider({ children }: { children: React.ReactNode }) {
  const [user, setUser] = useState<User | null>(null);
  const [, setUserRevision] = useState(0);
  const [profile, setProfile] = useState<Profile | null>(null);
  const [organisation, setOrganisation] = useState<Organisation | null>(null);
  const [loading, setLoading] = useState<boolean>(true);
  const configured = isFirebaseClientConfigured();

  const syncWorkspace = useCallback(async (currentUser: User | null) => {
    if (!currentUser) {
      setProfile(null);
      setOrganisation(null);
      return;
    }

    try {
      const ws = await ensureUserWorkspace(currentUser);
      setProfile(ws.profile);
      setOrganisation(ws.organisation);
    } catch (err) {
      console.warn(
        '[auth] Workspace sync error:',
        err instanceof Error ? err.message : 'Unable to sync profile'
      );
      setProfile(null);
      setOrganisation(null);
    }
  }, []);

  const refreshProfile = useCallback(async () => {
    const auth = getFirebaseAuth();
    if (!auth) return;
    const currentUser = auth.currentUser;
    if (currentUser) {
      await reload(currentUser).catch(() => undefined);
      await currentUser.getIdToken(true).catch(() => undefined);
    }
    setUser(auth.currentUser);
    setUserRevision((v) => v + 1);
    await syncWorkspace(auth.currentUser);
  }, [syncWorkspace]);

  const resendVerificationEmail = useCallback(async () => {
    const auth = getFirebaseAuth();
    if (auth?.currentUser && !auth.currentUser.emailVerified) {
      await sendEmailVerification(auth.currentUser);
    }
  }, []);

  useEffect(() => {
    if (!configured) {
      setLoading(false);
      return;
    }

    const auth = getFirebaseAuth();
    if (!auth) {
      setLoading(false);
      return;
    }

    let mounted = true;
    const fallbackTimer = window.setTimeout(() => {
      if (!mounted) return;
      setUser(auth.currentUser);
      setLoading(false);
      if (auth.currentUser) {
        void syncWorkspace(auth.currentUser);
      }
    }, 2500);

    const unsubscribe = onAuthStateChanged(
      auth,
      (nextUser) => {
        window.clearTimeout(fallbackTimer);
        if (!mounted) return;
        setUser(nextUser);
        setLoading(false);
        void syncWorkspace(nextUser);
      },
      () => {
        window.clearTimeout(fallbackTimer);
        if (mounted) {
          setUser(null);
          setLoading(false);
        }
      }
    );

    return () => {
      mounted = false;
      window.clearTimeout(fallbackTimer);
      unsubscribe();
    };
  }, [configured, syncWorkspace]);

  const signOut = useCallback(async () => {
    const auth = getFirebaseAuth();
    if (auth) {
      await firebaseSignOut(auth);
    }
    setUser(null);
    setProfile(null);
    setOrganisation(null);
  }, []);

  return (
    <AuthContext.Provider
      value={{
        user,
        profile,
        organisation,
        loading,
        authReady: !loading,
        firebaseConfigured: configured,
        refreshProfile,
        resendVerificationEmail,
        signOut,
      }}
    >
      {children}
    </AuthContext.Provider>
  );
}

export function useAuthContext() {
  const ctx = useContext(AuthContext);
  if (!ctx) {
    throw new Error('useAuthContext must be used inside AuthProvider');
  }
  return ctx;
}
