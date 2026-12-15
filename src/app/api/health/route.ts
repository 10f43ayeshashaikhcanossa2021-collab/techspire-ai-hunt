import { NextResponse } from 'next/server';
import { isSupabaseServerConfigured } from '@/lib/supabase/server';
import { isGeminiConfigured } from '@/lib/services/GeminiAnalysisService';

export async function GET() {
  return NextResponse.json({
    status: 'ok',
    service: 'TechSpire AI Sales Hunter',
    integrations: {
      supabase: isSupabaseServerConfigured(),
      gemini: isGeminiConfigured(),
      overpass: true,
      csv_import: true,
    },
    timestamp: new Date().toISOString(),
  });
}
