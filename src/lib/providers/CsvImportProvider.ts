import { csvRowInputSchema } from '@/lib/validation/schemas';
import { normalizeWebsiteUrl } from '@/lib/utils/normalization';
import type { DiscoveredBusinessRecord } from '@/types/domain';

export interface CsvRowError {
  rowNumber: number;
  rawRow: Record<string, string>;
  errors: string[];
}

export interface CsvParseResult {
  headers: string[];
  totalRows: number;
  validRecords: DiscoveredBusinessRecord[];
  invalidRows: CsvRowError[];
}

const DEFAULT_ALIASES: Record<string, string[]> = {
  business_name: ['business_name', 'name', 'company', 'company_name', 'business'],
  category: ['category', 'industry', 'type', 'niche'],
  address: ['address', 'street_address', 'full_address', 'location'],
  locality: ['locality', 'suburb', 'neighbourhood', 'neighborhood', 'area'],
  city: ['city', 'town'],
  state: ['state', 'province', 'region'],
  country: ['country'],
  website_url: ['website_url', 'website', 'url', 'domain'],
  public_phone: ['public_phone', 'phone', 'telephone', 'mobile', 'mobile_phone'],
  public_email: ['public_email', 'email', 'contact_email'],
  source_identifier: ['source_identifier', 'external_id', 'id'],
};

/**
 * RFC-4180 compliant CSV matrix parser supporting quoted fields and escaped quotes.
 */
export function parseCsvMatrix(csvText: string): string[][] {
  const rows: string[][] = [];
  let currentRow: string[] = [];
  let currentField = '';
  let inQuotes = false;

  const clean = csvText.replace(/^\uFEFF/, '');

  for (let i = 0; i < clean.length; i++) {
    const ch = clean[i];
    const next = clean[i + 1];

    if (inQuotes) {
      if (ch === '"' && next === '"') {
        currentField += '"';
        i++;
      } else if (ch === '"') {
        inQuotes = false;
      } else {
        currentField += ch;
      }
      continue;
    }

    if (ch === '"') {
      inQuotes = true;
    } else if (ch === ',') {
      currentRow.push(currentField.trim());
      currentField = '';
    } else if (ch === '\r' && next === '\n') {
      currentRow.push(currentField.trim());
      if (currentRow.some((cell) => cell !== '')) rows.push(currentRow);
      currentRow = [];
      currentField = '';
      i++;
    } else if (ch === '\n' || ch === '\r') {
      currentRow.push(currentField.trim());
      if (currentRow.some((cell) => cell !== '')) rows.push(currentRow);
      currentRow = [];
      currentField = '';
    } else {
      currentField += ch;
    }
  }

  currentRow.push(currentField.trim());
  if (currentRow.some((cell) => cell !== '')) rows.push(currentRow);

  return rows;
}

export function inferColumnMapping(headers: string[]): Record<string, string> {
  const mapping: Record<string, string> = {};
  const normalizedHeaders = headers.map((h) => ({
    raw: h,
    norm: h.toLowerCase().replace(/[^a-z0-9]+/g, '_').replace(/^_|_$/g, ''),
  }));

  for (const [targetField, aliases] of Object.entries(DEFAULT_ALIASES)) {
    const match = normalizedHeaders.find((h) => aliases.includes(h.norm));
    if (match) {
      mapping[targetField] = match.raw;
    }
  }
  return mapping;
}

export function parseAndValidateCsv(
  csvText: string,
  options?: {
    columnMapping?: Record<string, string>;
    fallbackCategory?: string;
    fallbackCountry?: string;
  }
): CsvParseResult {
  const matrix = parseCsvMatrix(csvText);
  if (matrix.length < 2) {
    return {
      headers: matrix[0] || [],
      totalRows: 0,
      validRecords: [],
      invalidRows:
        matrix.length === 0
          ? [{ rowNumber: 1, rawRow: {}, errors: ['CSV file is empty.'] }]
          : [{ rowNumber: 1, rawRow: {}, errors: ['CSV must include a header row and at least one data row.'] }],
    };
  }

  const headers = matrix[0];
  const mapping = {
    ...inferColumnMapping(headers),
    ...(options?.columnMapping || {}),
  };

  const validRecords: DiscoveredBusinessRecord[] = [];
  const invalidRows: CsvRowError[] = [];

  for (let rowIdx = 1; rowIdx < matrix.length; rowIdx++) {
    const cells = matrix[rowIdx];
    const rawRow: Record<string, string> = {};
    headers.forEach((h, idx) => {
      rawRow[h] = cells[idx] ?? '';
    });

    const pick = (field: string) => {
      const col = mapping[field];
      return col ? rawRow[col] ?? '' : '';
    };

    const candidate = {
      business_name: pick('business_name'),
      category: pick('category') || options?.fallbackCategory || '',
      address: pick('address'),
      locality: pick('locality'),
      city: pick('city'),
      state: pick('state'),
      country: pick('country') || options?.fallbackCountry || '',
      website_url: pick('website_url') || null,
      public_phone: pick('public_phone') || null,
      public_email: pick('public_email') || null,
      source_identifier: pick('source_identifier') || null,
    };

    const parsed = csvRowInputSchema.safeParse(candidate);
    if (!parsed.success) {
      invalidRows.push({
        rowNumber: rowIdx + 1,
        rawRow,
        errors: parsed.error.issues.map((issue) => `${issue.path.join('.') || 'row'}: ${issue.message}`),
      });
      continue;
    }

    const v = parsed.data;
    if (v.website_url && !normalizeWebsiteUrl(v.website_url)) {
      invalidRows.push({
        rowNumber: rowIdx + 1,
        rawRow,
        errors: ['website_url: Must be a valid HTTP/HTTPS domain or URL.'],
      });
      continue;
    }

    validRecords.push({
      business_name: v.business_name,
      category: v.category,
      address: v.address,
      locality: v.locality,
      city: v.city,
      state: v.state,
      country: v.country,
      website_url: normalizeWebsiteUrl(v.website_url),
      public_phone: v.public_phone ? v.public_phone.trim() : null,
      public_email: v.public_email ? v.public_email.trim() : null,
      source_name: 'CSV Upload',
      source_provider: 'csv_import',
      source_url: null,
      source_identifier: v.source_identifier || null,
      source_verified_at: new Date().toISOString(),
      latitude: null,
      longitude: null,
      verification_status:
        v.website_url || v.public_phone || v.public_email || v.address
          ? 'source_listed'
          : 'insufficient_evidence',
      evidence_type: 'csv_import',
    });
  }

  return {
    headers,
    totalRows: matrix.length - 1,
    validRecords,
    invalidRows,
  };
}
