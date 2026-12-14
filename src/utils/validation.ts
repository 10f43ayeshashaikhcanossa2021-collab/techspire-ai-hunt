// Validation boundaries synchronized verbatim with firebase-blueprint.json
export const BLUEPRINT_CONSTRAINTS = {
  UID_MIN_LENGTH: 1,
  UID_MAX_LENGTH: 128,
  UID_PATTERN: /^[a-zA-Z0-9_-]+$/,
  FULL_NAME_MIN_LENGTH: 2,
  FULL_NAME_MAX_LENGTH: 100,
  EMAIL_MIN_LENGTH: 3,
  EMAIL_MAX_LENGTH: 254,
  PASSWORD_MIN_LENGTH: 8,
  PASSWORD_MAX_LENGTH: 128,
} as const;

const EMAIL_REGEX = /^[^\s@]+@[^\s@]+\.[^\s@]+$/;

export function sanitizeText(value: string): string {
  return value.trim().replace(/\s+/g, ' ');
}

export function validateFullName(name: string): string | null {
  const cleaned = sanitizeText(name);
  if (!cleaned) {
    return 'Full name is required.';
  }
  if (cleaned.length < BLUEPRINT_CONSTRAINTS.FULL_NAME_MIN_LENGTH) {
    return `Full name must be at least ${BLUEPRINT_CONSTRAINTS.FULL_NAME_MIN_LENGTH} characters.`;
  }
  if (cleaned.length > BLUEPRINT_CONSTRAINTS.FULL_NAME_MAX_LENGTH) {
    return `Full name cannot exceed ${BLUEPRINT_CONSTRAINTS.FULL_NAME_MAX_LENGTH} characters.`;
  }
  return null;
}

export function validateEmail(email: string): string | null {
  const cleaned = email.trim().toLowerCase();
  if (!cleaned) {
    return 'Email address is required.';
  }
  if (cleaned.length < BLUEPRINT_CONSTRAINTS.EMAIL_MIN_LENGTH || cleaned.length > BLUEPRINT_CONSTRAINTS.EMAIL_MAX_LENGTH) {
    return `Email address must be between ${BLUEPRINT_CONSTRAINTS.EMAIL_MIN_LENGTH} and ${BLUEPRINT_CONSTRAINTS.EMAIL_MAX_LENGTH} characters.`;
  }
  if (!EMAIL_REGEX.test(cleaned)) {
    return 'Enter a valid work email address.';
  }
  return null;
}

export function validatePassword(password: string): string | null {
  if (!password) {
    return 'Password is required.';
  }
  if (password.length < BLUEPRINT_CONSTRAINTS.PASSWORD_MIN_LENGTH) {
    return `Password must be at least ${BLUEPRINT_CONSTRAINTS.PASSWORD_MIN_LENGTH} characters.`;
  }
  if (password.length > BLUEPRINT_CONSTRAINTS.PASSWORD_MAX_LENGTH) {
    return `Password cannot exceed ${BLUEPRINT_CONSTRAINTS.PASSWORD_MAX_LENGTH} characters.`;
  }
  return null;
}

export function validateConfirmPassword(password: string, confirmPassword: string): string | null {
  if (!confirmPassword) {
    return 'Please confirm your password.';
  }
  if (password !== confirmPassword) {
    return 'Passwords do not match.';
  }
  return null;
}

export function mapFirebaseAuthError(error: unknown): string {
  if (typeof error === 'object' && error !== null && 'code' in error) {
    const code = String((error as { code: unknown }).code);
    switch (code) {
      case 'auth/invalid-credential':
      case 'auth/wrong-password':
      case 'auth/user-not-found':
        return 'Invalid email or password. Please check your credentials and try again.';
      case 'auth/email-already-in-use':
        return 'An account with this email already exists. Try signing in instead.';
      case 'auth/weak-password':
        return 'Password is too weak. Use at least 8 characters with letters and numbers.';
      case 'auth/invalid-email':
        return 'Please enter a valid email address.';
      case 'auth/too-many-requests':
        return 'Too many failed attempts. Please wait a few minutes before trying again.';
      case 'auth/network-request-failed':
        return 'Network error while contacting authentication services. Check your connection.';
      case 'auth/operation-not-allowed':
        return 'This sign-in method is not enabled in the Firebase Console for this project. Enable it under Authentication → Sign-in method.';
      case 'auth/unauthorized-domain': {
        const host =
          typeof window !== 'undefined' && window.location?.hostname
            ? window.location.hostname
            : 'this domain';
        return `Google Sign-In is blocked on "${host}" because it is not authorized in Firebase. Add "${host}" in Firebase Console → Authentication → Settings → Authorized domains.`;
      }
      case 'auth/cancelled-popup-request':
        return 'Sign-in was interrupted by another popup request. Please try again.';
      case 'auth/popup-closed-by-user':
        return 'Sign-in popup was closed before completing authentication.';
      case 'auth/popup-blocked':
        return 'Sign-in popup was blocked by your browser. Please allow popups for this site.';
      case 'auth/account-exists-with-different-credential':
        return 'An account already exists with this email using a different sign-in method. Sign in with your original method first.';
      case 'auth/user-disabled':
        return 'This user account has been disabled. Contact your workspace administrator.';
      case 'auth/requires-recent-login':
        return 'For your security, please sign out and sign back in before completing this action.';
      default:
        break;
    }
  }
  if (error instanceof Error && error.message) {
    return error.message;
  }
  return 'An unexpected authentication error occurred. Please try again.';
}
