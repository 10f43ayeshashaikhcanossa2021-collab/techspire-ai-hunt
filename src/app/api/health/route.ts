import { NextResponse } from 'next/server';
import { isFirebaseServerConfigured } from '@/lib/firebase/server';
import { isGeminiConfigured } from '@/lib/services/GeminiAnalysisService';

export async function GET() {
  return NextResponse.json({
    status: 'ok',
    service: 'TechSpire AI Sales Hunter',
    integrations: {
      firebase: isFirebaseServerConfigured(),
      gemini: isGeminiConfigured(),
      overpass: true,
      csv_import: true,
    },
    timestamp: new Date().toISOString(),
  });
}
