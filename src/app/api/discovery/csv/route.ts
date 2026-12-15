import { NextResponse } from 'next/server';
import { inferColumnMapping, parseAndValidateCsv } from '@/lib/providers/CsvImportProvider';
import { apiError, parseJsonBody, requireApiAuth } from '@/lib/server/apiHelpers';
import { DiscoveryService } from '@/lib/services/DiscoveryService';
import { csvImportCommitSchema } from '@/lib/validation/schemas';
import type { Campaign } from '@/types/domain';

export async function POST(request: Request) {
  const authRes = await requireApiAuth(request);
  if (!authRes.ok) return authRes.response;

  const bodyRes = await parseJsonBody(request, csvImportCommitSchema);
  if (!bodyRes.ok) return bodyRes.response;

  if (bodyRes.data.preview_only) {
    try {
      const campaign = await authRes.auth.db.getDoc<Campaign>(
        'campaigns',
        bodyRes.data.campaign_id
      );
      if (!campaign || campaign.organisation_id !== authRes.auth.organisationId) {
        return apiError('Target campaign was not found in your organisation.', 404);
      }

      const parsed = parseAndValidateCsv(bodyRes.data.csv_text, {
        columnMapping: bodyRes.data.column_mapping,
        fallbackCategory: campaign.category,
        fallbackCountry: campaign.country,
      });
      return NextResponse.json({
        preview: {
          headers: parsed.headers,
          suggestedMapping: inferColumnMapping(parsed.headers),
          totalRows: parsed.totalRows,
          validCount: parsed.validRecords.length,
          invalidCount: parsed.invalidRows.length,
          sampleValid: parsed.validRecords.slice(0, 10),
          invalidRows: parsed.invalidRows.slice(0, 25),
        },
      });
    } catch (err) {
      return apiError(
        err instanceof Error ? err.message : 'CSV preview failed.',
        400
      );
    }
  }

  try {
    const service = new DiscoveryService(authRes.auth.db);
    const summary = await service.runCsvImport({
      organisationId: authRes.auth.organisationId,
      campaignId: bodyRes.data.campaign_id,
      actorId: authRes.auth.user.id,
      csvText: bodyRes.data.csv_text,
      columnMapping: bodyRes.data.column_mapping,
    });

    return NextResponse.json({ summary });
  } catch (err) {
    return apiError(
      err instanceof Error ? err.message : 'CSV import failed.',
      400
    );
  }
}
