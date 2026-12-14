import { User, updateProfile } from 'firebase/auth';
import {
  doc,
  getDoc,
  getDocFromServer,
  serverTimestamp,
  setDoc,
  updateDoc,
} from 'firebase/firestore';
import { db } from '../firebase/config';
import { OperationType, handleFirestoreError } from '../firebase/errorHandling';
import { UserProfile } from '../types/user';
import { BLUEPRINT_CONSTRAINTS, sanitizeText } from '../utils/validation';

const USERS_COLLECTION = 'users';
const inFlightSyncs = new Map<string, Promise<UserProfile | null>>();

function assertValidUid(uid: string): void {
  if (
    !uid ||
    uid.length < BLUEPRINT_CONSTRAINTS.UID_MIN_LENGTH ||
    uid.length > BLUEPRINT_CONSTRAINTS.UID_MAX_LENGTH ||
    !BLUEPRINT_CONSTRAINTS.UID_PATTERN.test(uid)
  ) {
    throw new Error('Invalid user identifier format.');
  }
}

function normalizeFullName(rawName: string, fallbackEmail: string): string {
  const candidate = sanitizeText(rawName || fallbackEmail.split('@')[0] || 'Workspace User');
  if (candidate.length < BLUEPRINT_CONSTRAINTS.FULL_NAME_MIN_LENGTH) {
    return `${candidate} User`.slice(0, BLUEPRINT_CONSTRAINTS.FULL_NAME_MAX_LENGTH);
  }
  return candidate.slice(0, BLUEPRINT_CONSTRAINTS.FULL_NAME_MAX_LENGTH);
}

export async function getUserProfile(uid: string): Promise<UserProfile | null> {
  assertValidUid(uid);
  const docPath = `${USERS_COLLECTION}/${uid}`;
  try {
    const snap = await getDoc(doc(db, USERS_COLLECTION, uid));
    if (!snap.exists()) {
      return null;
    }
    return snap.data() as UserProfile;
  } catch (error) {
    handleFirestoreError(error, OperationType.GET, docPath);
  }
}

export async function syncUserProfile(
  user: User,
  explicitFullName?: string
): Promise<UserProfile | null> {
  assertValidUid(user.uid);

  // Firestore security rules mandate verified email for profile writes
  if (!user.emailVerified) {
    const fallbackName = normalizeFullName(
      explicitFullName || user.displayName || '',
      user.email || ''
    );
    return {
      uid: user.uid,
      fullName: fallbackName,
      email: (user.email || '').slice(0, BLUEPRINT_CONSTRAINTS.EMAIL_MAX_LENGTH),
      createdAt: null,
      updatedAt: null,
    };
  }

  const existingPromise = inFlightSyncs.get(user.uid);
  if (existingPromise) {
    return existingPromise;
  }

  const syncPromise = (async (): Promise<UserProfile | null> => {
    const docPath = `${USERS_COLLECTION}/${user.uid}`;
    const userRef = doc(db, USERS_COLLECTION, user.uid);

    const safeEmail = (user.email || '').trim().slice(0, BLUEPRINT_CONSTRAINTS.EMAIL_MAX_LENGTH);
    const safeName = normalizeFullName(explicitFullName || user.displayName || '', safeEmail);

    let existingSnap;
    try {
      existingSnap = await getDocFromServer(userRef);
    } catch (readError) {
      if (readError instanceof Error && readError.message.includes('offline')) {
        try {
          existingSnap = await getDoc(userRef);
        } catch (cacheError) {
          handleFirestoreError(cacheError, OperationType.GET, docPath);
        }
      } else {
        handleFirestoreError(readError, OperationType.GET, docPath);
      }
    }

    if (existingSnap.exists()) {
      return existingSnap.data() as UserProfile;
    }

    try {
      await setDoc(userRef, {
        uid: user.uid,
        fullName: safeName,
        email: safeEmail,
        createdAt: serverTimestamp(),
        updatedAt: serverTimestamp(),
      });
      const createdSnap = await getDoc(userRef);
      return createdSnap.exists() ? (createdSnap.data() as UserProfile) : null;
    } catch (createError) {
      // Handle rare cross-tab race where another tab created the document after our read
      try {
        const retrySnap = await getDocFromServer(userRef);
        if (retrySnap.exists()) {
          return retrySnap.data() as UserProfile;
        }
      } catch {
        // Fall through to structured error handler with the original error
      }
      handleFirestoreError(createError, OperationType.CREATE, docPath);
    }
  })();

  inFlightSyncs.set(user.uid, syncPromise);
  try {
    return await syncPromise;
  } finally {
    inFlightSyncs.delete(user.uid);
  }
}

export async function updateUserProfileName(user: User, newFullName: string): Promise<UserProfile | null> {
  assertValidUid(user.uid);
  const cleanedName = sanitizeText(newFullName);

  if (
    cleanedName.length < BLUEPRINT_CONSTRAINTS.FULL_NAME_MIN_LENGTH ||
    cleanedName.length > BLUEPRINT_CONSTRAINTS.FULL_NAME_MAX_LENGTH
  ) {
    throw new Error(
      `Full name must be between ${BLUEPRINT_CONSTRAINTS.FULL_NAME_MIN_LENGTH} and ${BLUEPRINT_CONSTRAINTS.FULL_NAME_MAX_LENGTH} characters.`
    );
  }

  await updateProfile(user, { displayName: cleanedName });

  if (!user.emailVerified) {
    return {
      uid: user.uid,
      fullName: cleanedName,
      email: user.email || '',
      createdAt: null,
      updatedAt: null,
    };
  }

  const docPath = `${USERS_COLLECTION}/${user.uid}`;
  const userRef = doc(db, USERS_COLLECTION, user.uid);

  let existingSnap;
  try {
    existingSnap = await getDocFromServer(userRef);
  } catch (readError) {
    handleFirestoreError(readError, OperationType.GET, docPath);
  }

  if (!existingSnap.exists()) {
    try {
      await setDoc(userRef, {
        uid: user.uid,
        fullName: cleanedName,
        email: (user.email || '').trim().slice(0, BLUEPRINT_CONSTRAINTS.EMAIL_MAX_LENGTH),
        createdAt: serverTimestamp(),
        updatedAt: serverTimestamp(),
      });
    } catch (createError) {
      handleFirestoreError(createError, OperationType.CREATE, docPath);
    }
  } else {
    try {
      await updateDoc(userRef, {
        fullName: cleanedName,
        updatedAt: serverTimestamp(),
      });
    } catch (updateError) {
      handleFirestoreError(updateError, OperationType.UPDATE, docPath);
    }
  }

  try {
    const updatedSnap = await getDoc(userRef);
    return updatedSnap.exists() ? (updatedSnap.data() as UserProfile) : null;
  } catch (getError) {
    handleFirestoreError(getError, OperationType.GET, docPath);
  }
}
