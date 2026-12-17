import { NextResponse } from 'next/server';
import { getFirebaseAdminCredentialStatus } from '@/lib/firebase/admin';
import { firebaseConfig } from '@/lib/firebase/config';
import { isFirebaseServerConfigured } from '@/lib/firebase/server';
import { isGeminiConfigured } from '@/lib/services/GeminiAnalysisService';

export async function GET() {
  const adminCreds = getFirebaseAdminCredentialStatus();
  return NextResponse.json({
    status: 'ok',
    service: 'TechSpire AI Sales Hunter',
    integrations: {
      firebase: isFirebaseServerConfigured(),
      firebase_admin: adminCreds.valid,
      firebase_project_id: firebaseConfig.projectId,
      firestore_database_id: firebaseConfig.firestoreDatabaseId,
      gemini: isGeminiConfigured(),
      overpass: true,
      csv_import: true,
    },
    timestamp: new Date().toISOString(),
  });
}
