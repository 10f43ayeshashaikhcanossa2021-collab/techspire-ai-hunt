import type { DiscoveredBusinessRecord } from '@/types/domain';

export interface DiscoverySearchQuery {
  location: string;
  category: string;
  keywords?: string;
  maxRecords: number;
  localityFilter?: string;
}

export interface DiscoveryProviderResult {
  providerName: string;
  records: DiscoveredBusinessRecord[];
  metadata: {
    resolvedArea?: string;
    boundingBox?: [number, number, number, number];
    queryDurationMs: number;
    usedMirror?: string;
  };
}

export interface DiscoveryProvider {
  readonly id: 'overpass' | 'csv_import';
  readonly displayName: string;
  discover(query: DiscoverySearchQuery): Promise<DiscoveryProviderResult>;
}
