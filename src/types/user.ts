import { Timestamp } from 'firebase/firestore';

export interface UserProfile {
  uid: string;
  fullName: string;
  email: string;
  createdAt: Timestamp | Date | null;
  updatedAt: Timestamp | Date | null;
}

export interface UserProfileCreateInput {
  uid: string;
  fullName: string;
  email: string;
}
