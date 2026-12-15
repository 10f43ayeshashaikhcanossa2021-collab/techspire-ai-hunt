import { NextResponse } from 'next/server';
import { handleApiError, requireApiAuth } from '@/lib/server/apiHelpers';
import { DashboardService } from '@/lib/services/DashboardService';

export async function GET(request: Request) {
  const authRes = await requireApiAuth(request);
  if (!authRes.ok) return authRes.response;

  try {
    const service = new DashboardService(authRes.auth.db);
    const metrics = await service.getMetrics(authRes.auth.organisationId);
    return NextResponse.json({ metrics });
  } catch (err) {
    return handleApiError('GET /api/dashboard/stats', err, 'Failed to load dashboard metrics.');
  }
}
