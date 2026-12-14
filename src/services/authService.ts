import {
  GoogleAuthProvider,
  User,
  browserLocalPersistence,
  browserSessionPersistence,
  createUserWithEmailAndPassword,
  sendEmailVerification,
  sendPasswordResetEmail,
  setPersistence,
  signInWithEmailAndPassword,
  signInWithPopup,
  signInWithRedirect,
  signOut,
  updateProfile,
} from 'firebase/auth';
import { auth } from '../firebase/config';
import { LoginCredentials, RegisterPayload } from '../types/auth';
import { sanitizeText } from '../utils/validation';
import { syncUserProfile } from './userService';

let lastAppliedRememberMe: boolean | null = true;

export async function applyAuthPersistence(rememberMe: boolean): Promise<void> {
  if (lastAppliedRememberMe === rememberMe) {
    return;
  }
  const persistence = rememberMe ? browserLocalPersistence : browserSessionPersistence;
  await setPersistence(auth, persistence);
  lastAppliedRememberMe = rememberMe;
}

export async function registerWithEmail(payload: RegisterPayload): Promise<User> {
  const cleanedName = sanitizeText(payload.fullName);
  const cleanedEmail = payload.email.trim().toLowerCase();

  await applyAuthPersistence(true);
  const credential = await createUserWithEmailAndPassword(auth, cleanedEmail, payload.password);
  await updateProfile(credential.user, { displayName: cleanedName });

  try {
    await sendEmailVerification(credential.user);
  } catch (verificationError) {
    console.warn('Could not send verification email immediately:', verificationError);
  }

  await syncUserProfile(credential.user, cleanedName);
  return credential.user;
}

export async function loginWithEmail(credentials: LoginCredentials): Promise<User> {
  const cleanedEmail = credentials.email.trim().toLowerCase();
  await applyAuthPersistence(credentials.rememberMe);
  const credential = await signInWithEmailAndPassword(auth, cleanedEmail, credentials.password);
  return credential.user;
}

function isTopLevelWindow(): boolean {
  if (typeof window === 'undefined') {
    return false;
  }
  try {
    return window.self === window.top;
  } catch {
    return false;
  }
}

export async function loginWithGoogle(rememberMe = true): Promise<User | null> {
  const provider = new GoogleAuthProvider();
  provider.setCustomParameters({ prompt: 'select_account' });

  // Only adjust persistence synchronously before popup if it differs from current state
  if (lastAppliedRememberMe !== rememberMe) {
    await applyAuthPersistence(rememberMe);
  }

  try {
    const credential = await signInWithPopup(auth, provider);
    return credential.user;
  } catch (error) {
    const code =
      typeof error === 'object' && error !== null && 'code' in error
        ? String((error as { code: unknown }).code)
        : '';

    if (code === 'auth/popup-blocked' && isTopLevelWindow()) {
      await signInWithRedirect(auth, provider);
      return null;
    }

    throw error;
  }
}

export async function sendPasswordReset(email: string): Promise<void> {
  const cleanedEmail = email.trim().toLowerCase();
  await sendPasswordResetEmail(auth, cleanedEmail);
}

export async function resendVerificationEmail(user: User): Promise<void> {
  await sendEmailVerification(user);
}

export async function logoutUser(): Promise<void> {
  await signOut(auth);
}
