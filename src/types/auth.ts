import { User } from 'firebase/auth';
import { UserProfile } from './user';

export interface LoginCredentials {
  email: string;
  password: string;
  rememberMe: boolean;
}

export interface RegisterPayload {
  fullName: string;
  email: string;
  password: string;
}

export interface AuthContextValue {
  user: User | null;
  userProfile: UserProfile | null;
  authReady: boolean;
  profileLoading: boolean;
  displayName: string;
  refreshUserSession: () => Promise<void>;
  reloadProfile: () => Promise<void>;
}
