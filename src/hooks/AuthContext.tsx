import React, { createContext, useCallback, useEffect, useState } from 'react';
import { User, getRedirectResult, onAuthStateChanged } from 'firebase/auth';
import { auth } from '../firebase/config';
import { syncUserProfile } from '../services/userService';
import { AuthContextValue } from '../types/auth';
import { UserProfile } from '../types/user';

export const AuthContext = createContext<AuthContextValue | undefined>(undefined);

interface AuthProviderProps {
  children: React.ReactNode;
}

export function AuthProvider({ children }: AuthProviderProps) {
  const [user, setUser] = useState<User | null>(null);
  const [userProfile, setUserProfile] = useState<UserProfile | null>(null);
  const [authReady, setAuthReady] = useState(false);
  const [profileLoading, setProfileLoading] = useState(false);

  const loadUserProfile = useCallback(async (firebaseUser: User | null) => {
    if (!firebaseUser) {
      setUserProfile(null);
      setProfileLoading(false);
      return;
    }

    setProfileLoading(true);
    try {
      const profile = await syncUserProfile(firebaseUser);
      setUserProfile(profile);
    } catch (error) {
      console.error('Failed to synchronize user profile:', error);
      setUserProfile({
        uid: firebaseUser.uid,
        fullName: firebaseUser.displayName || firebaseUser.email?.split('@')[0] || 'Workspace User',
        email: firebaseUser.email || '',
        createdAt: null,
        updatedAt: null,
      });
    } finally {
      setProfileLoading(false);
    }
  }, []);

  useEffect(() => {
    void getRedirectResult(auth).catch((error) => {
      console.error('Google redirect sign-in error:', error);
    });

    const unsubscribe = onAuthStateChanged(auth, (currentUser) => {
      setUser(currentUser);
      setAuthReady(true);
      if (currentUser) {
        setProfileLoading(true);
      }
      void loadUserProfile(currentUser);
    });

    return () => unsubscribe();
  }, [loadUserProfile]);

  const refreshUserSession = useCallback(async () => {
    if (!auth.currentUser) {
      return;
    }
    await auth.currentUser.reload();
    const reloaded = auth.currentUser;
    setUser(reloaded);
    await loadUserProfile(reloaded);
  }, [loadUserProfile]);

  const reloadProfile = useCallback(async () => {
    await loadUserProfile(auth.currentUser);
  }, [loadUserProfile]);

  const displayName =
    userProfile?.fullName ||
    user?.displayName ||
    (user?.email ? user.email.split('@')[0] : 'Workspace User');

  const value: AuthContextValue = {
    user,
    userProfile,
    authReady,
    profileLoading,
    displayName,
    refreshUserSession,
    reloadProfile,
  };

  return <AuthContext.Provider value={value}>{children}</AuthContext.Provider>;
}
