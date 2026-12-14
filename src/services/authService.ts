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
  signOut,
  updateProfile,
} from 'firebase/auth';
import { auth } from '../firebase/config';
import { LoginCredentials, RegisterPayload } from '../types/auth';
import { sanitizeText } from '../utils/validation';
import { syncUserProfile } from './userService';

async function applyAuthPersistence(rememberMe: boolean): Promise<void> {
  const persistence = rememberMe ? browserLocalPersistence : browserSessionPersistence;
  await setPersistence(auth, persistence);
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

export async function loginWithGoogle(rememberMe = true): Promise<User> {
  await applyAuthPersistence(rememberMe);
  const provider = new GoogleAuthProvider();
  provider.setCustomParameters({ prompt: 'select_account' });
  const credential = await signInWithPopup(auth, provider);
  return credential.user;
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
