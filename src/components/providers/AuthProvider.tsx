'use client';

import React, { createContext, useCallback, useContext, useEffect, useState } from 'react';
import type { User } from '@supabase/supabase-js';
import { createClient, isSupabaseClientConfigured } from '@/lib/supabase/client';
import type { Organisation, Profile } from '@/types/domain';

interface AuthContextValue {
  user: User | null;
  profile: Profile | null;
  organisation: Organisation | null;
  loading: boolean;
  supabaseConfigured: boolean;
  refreshProfile: () => Promise<void>;
  signOut: () => Promise<void>;
}

const AuthContext = createContext<AuthContextValue | null>(null);

export function AuthProvider({ children }: { children: React.ReactNode }) {
  const [user, setUser] = useState<User | null>(null);
  const [profile, setProfile] = useState<Profile | null>(null);
  const [organisation, setOrganisation] = useState<Organisation | null>(null);
  const [loading, setLoading] = useState<boolean>(true);
  const configured = isSupabaseClientConfigured();

  const loadWorkspaceProfile = useCallback(async (currentUser: User | null) => {
    if (!currentUser) {
      setProfile(null);
      setOrganisation(null);
      return;
    }

    try {
      const res = await fetch('/api/profile', { cache: 'no-store' });
      if (res.ok) {
        const payload = await res.json();
        setProfile(payload.profile ?? null);
        setOrganisation(payload.organisation ?? null);
      }
    } catch {
      // Leave profile null if unbootstrapped or offline
    }
  }, []);

  const refreshProfile = useCallback(async () => {
    const supabase = createClient();
    if (!supabase) return;
    const {
      data: { user: currentUser },
    } = await supabase.auth.getUser();
    setUser(currentUser);
    await loadWorkspaceProfile(currentUser);
  }, [loadWorkspaceProfile]);

  useEffect(() => {
    if (!configured) {
      setLoading(false);
      return;
    }

    const supabase = createClient();
    if (!supabase) {
      setLoading(false);
      return;
    }

    let mounted = true;

    supabase.auth
      .getUser()
      .then(async ({ data }) => {
        if (!mounted) return;
        setUser(data.user ?? null);
        await loadWorkspaceProfile(data.user ?? null);
      })
      .finally(() => {
        if (mounted) setLoading(false);
      });

    const {
      data: { subscription },
    } = supabase.auth.onAuthStateChange((_event, session) => {
      if (!mounted) return;
      const nextUser = session?.user ?? null;
      setUser(nextUser);
      loadWorkspaceProfile(nextUser);
    });

    return () => {
      mounted = false;
      subscription.unsubscribe();
    };
  }, [configured, loadWorkspaceProfile]);

  const signOut = useCallback(async () => {
    const supabase = createClient();
    if (supabase) {
      await supabase.auth.signOut();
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
        supabaseConfigured: configured,
        refreshProfile,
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
